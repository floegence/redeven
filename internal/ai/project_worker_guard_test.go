//go:build darwin || linux

package ai

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

type workerGuardDirectory struct {
	ProjectThreadDirectory
	binding ProjectThreadBinding
}

func (d workerGuardDirectory) Thread(context.Context, session.PersonalDataOwner, string) (ProjectThreadBinding, bool, error) {
	return d.binding, true, nil
}
func (d workerGuardDirectory) ProjectRepository(context.Context, session.PersonalDataOwner, string, string) (bool, error) {
	return false, nil
}

type workerGuardRuntime struct{ flruntime.ThreadService }

func TestProjectWorkerDelegationFailsClosedBeforeStarting(t *testing.T) {
	for _, kind := range []string{"readonly", "child", "noninteractive", "remote-target", "no-execute", "unselected", "no-effect", "no-repository", "unregistered", "archived"} {
		t.Run(kind, func(t *testing.T) {
			root := t.TempDir()
			r := newRun(runOptions{WorkingDir: root, ProjectDir: root, ThreadID: "source", AgentHomeDir: root})
			meta := testSendTurnMeta()
			r.sessionMeta = meta
			r.endpointID = meta.EndpointID
			r.host.authorityThreadID = r.threadID
			r.threadRuntime = workerGuardRuntime{}
			r.host.workerAgents = newWorkerAgentManager(t.Context(), nil)
			binding := ProjectThreadBinding{ProjectID: "project", ThreadID: "source", RoleID: "role", RoleVersion: 1, RoleWorkers: []string{"claude_code"}}
			permission := FlowerPermissionFullAccess
			effect := "effect"
			worker := "claude_code"
			repoID := "unregistered"
			want := "registered repository"
			switch kind {
			case "readonly":
				permission = FlowerPermissionReadonly
				want = "full-access"
			case "child":
				r.subagentDepth = 1
				want = "only to a configured"
			case "noninteractive":
				r.noUserInteraction = true
				want = "only to a configured"
			case "remote-target":
				r.toolTargetPolicy.Mode = ToolTargetModeExplicitTarget
				want = "only to a configured"
			case "no-execute":
				meta.CanExecute = false
				want = "execute permissions"
			case "unselected":
				worker = "pi"
				want = "not selected"
			case "no-effect":
				effect = ""
				want = "authorized Flower effect"
			case "no-repository":
				repoID = ""
				want = "select a registered"
			case "archived":
				binding.Archived = true
				want = "unavailable or has changed"
			}
			r.host.projectThreads = workerGuardDirectory{binding: binding}
			if err := r.observeFloretCanonicalIdentity("run", "source", "turn"); err != nil {
				t.Fatal(err)
			}
			snapshot, err := r.freezePermissionSnapshot(buildPermissionSnapshot(permission, filterToolsByNames(builtInToolDefinitions(), []string{"worker_agent_delegate"}), nil))
			if err != nil {
				t.Fatal(err)
			}
			ctx := contextWithToolAuthorizationSnapshot(t.Context(), snapshot)
			ctx = contextWithFloretToolExecutionAuthorization(ctx, "call", "worker_agent_delegate", effect, snapshot, ApprovalDecisionAllow, true, nil)
			if _, err := r.delegateProjectWorker(ctx, "call", map[string]any{"repository_id": repoID, "worker_agent_id": worker, "task": "review"}); err == nil || !strings.Contains(err.Error(), want) {
				t.Fatalf("want rejection %q, got %v", want, err)
			}
		})
	}
}

func TestProjectWorkerLaunchRejectsReplacedRepositoryAndLocalExecutable(t *testing.T) {
	root := t.TempDir()
	repo := filepath.Join(root, "repo")
	if err := os.Mkdir(repo, 0700); err != nil {
		t.Fatal(err)
	}
	id, err := workerDirectoryIdentity(repo)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(repo, repo+"-old"); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(repo, 0700); err != nil {
		t.Fatal(err)
	}
	launcher, argv := workerProcessInvocation(repo, id, repo, "/usr/bin/touch", []string{"should-not-exist"})
	cmd := exec.CommandContext(t.Context(), launcher, argv...)
	cmd.Dir = repo
	if err := cmd.Run(); err == nil {
		t.Fatal("launched in replacement directory")
	}
	if _, err := os.Stat(filepath.Join(repo, "should-not-exist")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, "claude"), []byte("#!/bin/sh\nexit 0\n"), 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", repo+string(os.PathListSeparator)+os.Getenv("PATH"))
	if _, _, err := resolveWorkerAgent("claude_code", repo, root); err == nil || err.Error() != "untrusted_executable" {
		t.Fatal(err)
	}
	if slices.Contains(filepath.SplitList(trustedWorkerPath(repo)), repo) {
		t.Fatal("repository on process PATH")
	}
	if (&Service{}).WorkerAgentCatalog().Items[0].Available {
		t.Fatal("catalog enabled without a worker owner")
	}
	if _, err := (&Service{}).StopProjectWorker(t.Context(), nil, "project", "work"); err != projects.ErrMissing {
		t.Fatal(err)
	}
}

func TestProjectWorkerReportCannotControlProcesses(t *testing.T) {
	root := t.TempDir()
	r := newRun(runOptions{WorkingDir: root, ThreadID: "source", AgentHomeDir: root})
	meta := testSendTurnMeta()
	r.sessionMeta, r.endpointID, r.host.authorityThreadID = meta, meta.EndpointID, r.threadID
	r.host.workerAgents = newWorkerAgentManager(t.Context(), nil)
	r.host.projectThreads = workerGuardDirectory{binding: ProjectThreadBinding{ProjectID: "project", ThreadID: "source", RoleID: "role", RoleVersion: 1}}
	for _, tc := range []struct{ tool, action, authorized, want string }{
		{"worker_agent_report", "cancel", "worker_agent_report", "unsupported Worker report action"},
		{"worker_agent_manage", "cancel", "worker_agent_report", "authorized role invocation"},
		{"worker_agent_manage", "cancel", "worker_agent_manage", "full-access role"},
	} {
		snapshot, err := r.freezePermissionSnapshot(buildPermissionSnapshot(FlowerPermissionReadonly, filterToolsByNames(builtInToolDefinitions(), []string{tc.authorized}), nil))
		if err != nil {
			t.Fatal(err)
		}
		ctx := contextWithToolAuthorizationSnapshot(t.Context(), snapshot)
		ctx = contextWithFloretToolExecutionAuthorization(ctx, "call", tc.authorized, "effect", snapshot, ApprovalDecisionAllow, true, nil)
		if _, err := r.manageProjectWorker(ctx, meta, "call", tc.tool, map[string]any{"action": tc.action, "work_id": "work"}); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("%s/%s with %s authorization: %v", tc.tool, tc.action, tc.authorized, err)
		}
	}
}

func TestProjectWorkerSettlementRetriesOnlyTheReceipt(t *testing.T) {
	for _, tc := range []struct {
		failure   error
		wantCalls int
	}{{errors.New("write unavailable"), 2}, {projects.ErrConflict, 1}} {
		calls := 0
		err := persistWorkerSettlement(func(context.Context) error {
			calls++
			if calls == 1 {
				return tc.failure
			}
			return nil
		})
		if calls != tc.wantCalls || (err == nil) != (tc.wantCalls == 2) {
			t.Fatalf("settlement: attempts=%d err=%v", calls, err)
		}
	}
}

func TestWorkerDeliverySubmissionProtocol(t *testing.T) {
	valid := `{"command":"make update && make test","verify_on_success":"make test"}`
	if _, err := parseWorkerCommand(valid); err != nil {
		t.Fatalf("guarded submission was rejected: %v", err)
	}
	for _, invalid := range []string{
		`{"command":"update","verify_on_success":" "}`,
		`{"result":"done","verify_on_success":"test"}`,
		`{"command":"update","verify":"test"}`,
		`{"command":"update","verify_on_success":"test","verify":"test"}`,
		`{"command":"update","verify_on_success":"a\u0000b"}`,
	} {
		if _, err := parseWorkerCommand(invalid); err == nil {
			t.Errorf("unexpectedly accepted %s", invalid)
		}
	}
}

func TestWorkerCancellationWinsOverCleanExit(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	process := &workerAgentProcess{cancel: cancel}
	process.requestStop("authority")
	process.requestStop("cancelled")
	status, _, _ := workerAgentExitStatus(ctx, process, nil)
	if status != "interrupted" {
		t.Fatalf("revoked Worker misreported as %q", status)
	}
}

func TestProjectWorkerRejectsLateStop(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	process := &workerAgentProcess{projectID: "project", threadID: "thread", workID: "work", cancel: cancel, settling: true}
	manager := &workerAgentManager{processes: map[string]*workerAgentProcess{"work": process}}
	if ok, err := manager.Cancel("work", "thread", "project"); err == nil || ok || ctx.Err() != nil {
		t.Fatal("reported a cancellation after settlement began")
	}
}

func TestDevelopmentWorkerProtocolAndRepositoryAdmission(t *testing.T) {
	for _, invalid := range []string{`{"result":" ","command":"make"}`, `{"command":" ","result":"done"}`, `{"command":"make","cwd":"/"}`, `{"command":"make"}{"result":"done"}`, `{"result":""}`, "markdown", strings.Repeat(" ", 65536)} {
		if _, err := parseWorkerCommand(invalid); err == nil {
			t.Errorf("invalid command accepted: %.100q", invalid)
		}
	}
	for _, valid := range []string{`{"command":"make test"}`, `{"result":"tests passed"}`} {
		if _, err := parseWorkerCommand(valid); err != nil {
			t.Fatal(err)
		}
	}
	repo := t.TempDir()
	if validateWorkerRepositoryTree(t.Context(), repo) == nil {
		t.Fatal("non-Git directory admitted")
	}
	if err := os.Mkdir(filepath.Join(repo, ".git"), 0700); err != nil {
		t.Fatal(err)
	}
	external := filepath.Join(t.TempDir(), "source")
	if err := os.WriteFile(external, []byte("external"), 0600); err != nil {
		t.Fatal(err)
	}
	shared := filepath.Join(repo, "shared")
	if err := os.Link(external, shared); err != nil {
		t.Fatal(err)
	}
	if validateWorkerRepositoryTree(t.Context(), repo) == nil {
		t.Fatal("shared inode admitted")
	}
	if err := os.Remove(shared); err != nil {
		t.Fatal(err)
	}
	if err := validateWorkerRepositoryTree(t.Context(), repo); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(repo, "nested", ".git"), 0700); err != nil {
		t.Fatal(err)
	}
	if validateWorkerRepositoryTree(t.Context(), repo) == nil {
		t.Fatal("nested Git repository admitted")
	}
}

func TestProjectWorkerCodexModelTransport(t *testing.T) {
	for _, version := range []string{"codex-cli 0.172.0", "codex-cli 0.177.4"} {
		args, err := workerAgentInvocation(workerAgentCLI{id: "codex", version: version})
		if err != nil {
			t.Fatal(err)
		}
		proxy := runtime.GOOS == "darwin" && version == "codex-cli 0.177.4"
		options := " " + strings.Join(args, " ") + " "
		if strings.Contains(options, " --enable respect_system_proxy ") != proxy || slices.Contains(args, "--enable") != proxy {
			t.Fatalf("unexpected model transport features for %s on %s", version, runtime.GOOS)
		}
		for _, option := range []string{"--ignore-user-config", "--ephemeral", "--sandbox read-only", "--disable shell_tool", "--disable unified_exec", "--disable code_mode_host"} {
			if !strings.Contains(options, " "+option+" ") {
				t.Errorf("%s missing %s", version, option)
			}
		}
	}
}

func TestProjectWorkerCodexHomeIsAdapterScoped(t *testing.T) {
	configured := "CODEX_HOME=" + t.TempDir()
	privateDir := t.TempDir()
	repository := t.TempDir()
	for _, adapter := range []string{"codex", "opencode", "pi", "claude_code"} {
		environment := workerAgentEnvironment(adapter, []string{configured, "UNRELATED=fixture"}, privateDir, repository)
		if slices.Contains(environment, configured) != (adapter == "codex") || slices.Contains(environment, "UNRELATED=fixture") {
			t.Fatalf("unexpected CLI configuration scope for %s", adapter)
		}
	}
}

func TestProjectWorkerCatalogRequiresExactCLIProtocol(t *testing.T) {
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	if _, _, err := resolveWorkerAgent("claude_code", "", bin); err == nil || err.Error() != "not_installed" {
		t.Fatal(err)
	}
	script := "#!/bin/sh\ncase \"$1\" in --version) echo '2.1.332 (Claude Code)';; --help) printf '%s\\n' --restricted-preview 'Not available: --restricted' --safe-mode --strict-mcp-config --mcp-config --tools --permission-mode --permission-prompts --no-session-persistence --disable-slash-commands --print --input-format --output-format;; *) exit 20;; esac\n"
	if err := os.WriteFile(filepath.Join(bin, "claude"), []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	if _, _, err := resolveWorkerAgent("claude_code", "", bin); err == nil || err.Error() != "unsupported_version" {
		t.Fatal("an unrelated option satisfied the required launch contract", err)
	}
	for _, name := range []string{"codex", "pi", "antigravity", "opencode"} {
		if _, _, err := resolveWorkerAgent(name, "", bin); err == nil || err.Error() != "not_installed" {
			t.Fatal(name, err)
		}
	}
}

func TestProjectWorkerInstalledClaudeMetadata(t *testing.T) {
	path := os.Getenv("REDEVEN_WORKER_TEST_CLAUDE_BINARY")
	if path == "" {
		t.Skip("set REDEVEN_WORKER_TEST_CLAUDE_BINARY to qualify an installed CLI without starting a task")
	}
	if !filepath.IsAbs(path) {
		t.Fatal("expected an explicit absolute CLI path")
	}
	binary, err := filepath.EvalSymlinks(path)
	if err != nil {
		t.Fatal(err)
	}
	bin := t.TempDir()
	if err := os.Symlink(binary, filepath.Join(bin, "claude")); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	cli, resolved, err := resolveWorkerAgent("claude_code", t.TempDir(), t.TempDir())
	if err != nil || resolved != binary || cli.version == "" {
		t.Fatalf("installed CLI metadata: %+v, %v", cli, err)
	}
	t.Logf("verified option declarations for %s; no model invocation", cli.version)
}

func TestProjectWorkerRejectsUnqualifiedProtocols(t *testing.T) {
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	for _, tc := range []struct{ id, version string }{{"pi", "1.6.0"}, {"opencode", "opencode v2.4.5"}, {"codex", "codex-cli 0.172.0"}, {"codex", "codex-cli 0.177.4"}} {
		for _, version := range []string{tc.version, "unknown-version"} {
			if err := os.WriteFile(filepath.Join(bin, tc.id), []byte("#!/bin/sh\ncase $1 in --version) echo '"+version+"';; *) echo '  --print-preview';; esac\n"), 0700); err != nil {
				t.Fatal(err)
			}
			if _, _, err := resolveWorkerAgent(tc.id, "", t.TempDir()); err == nil || err.Error() != "unsupported_version" {
				t.Fatalf("%s: %v", tc.id, err)
			}
		}
	}
	if err := os.WriteFile(filepath.Join(bin, "agy"), []byte("#!/bin/sh\nexit 0\n"), 0700); err != nil {
		t.Fatal(err)
	}
	if _, _, err := resolveWorkerAgent("antigravity", "", t.TempDir()); err == nil || err.Error() != "unsupported_adapter" {
		t.Fatalf("Antigravity appearance must not grant execution: %v", err)
	}
}

func TestProjectWorkerOpenCodeRequiresFinalAnswer(t *testing.T) {
	text := `{"type":"text","part":{"text":"verified"}}` + "\n"
	stop := `{"type":"step_finish","part":{"reason":"stop"}}` + "\n"
	for _, tc := range []struct {
		data      string
		completed bool
	}{{text + stop, true}, {text, false}, {stop, false}, {text + stop + `{"type":"error"}` + "\n", false}, {text + strings.TrimSpace(stop), false}, {text + `{"type":"step_finish","part":{"reason":"length"}}` + "\n", false}, {`{"type":"step_start"}` + "\n", false}, {"unexpected\n", false}} {
		var answer strings.Builder
		stream := &openCodeWorkerOutput{answer: &answer}
		for _, value := range []byte(tc.data) {
			_, _ = stream.Write([]byte{value})
		}
		if stream.completed() != tc.completed || (answer.String() != "" && answer.String() != "verified") {
			t.Fatalf("input=%q answer=%q completed=%v", tc.data, answer.String(), stream.completed())
		}
	}
}
