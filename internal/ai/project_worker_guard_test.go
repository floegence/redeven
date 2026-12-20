//go:build darwin || linux

package ai

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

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
				want = "authorized Redi effect"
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
	launcher, argv := workerProcessInvocation(repo, id, "/usr/bin/touch", []string{"should-not-exist"})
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
	if _, err := resolveWorkerAgent(t.Context(), "claude_code", "/bin/sh", repo, root); err == nil || err.Error() != "untrusted_executable" {
		t.Fatal(err)
	}
	if slices.Contains(filepath.SplitList(trustedWorkerPath(repo)), repo) {
		t.Fatal("repository on process PATH")
	}
	if (&Service{}).WorkerAgentCatalog(t.Context()).Items[0].Available {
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

func TestWorkerCancelDrainsHelperBeforeClosingOutput(t *testing.T) {
	dir := t.TempDir()
	bin := t.TempDir()
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	cli := filepath.Join(bin, "agy")
	script := `#!/bin/sh
trap '' INT
sleep 20 &
echo ready > started
wait
`
	if err := os.WriteFile(cli, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	identity, err := workerDirectoryIdentity(dir)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Second)
	defer cancel()
	cmd, err := prepareWorker(ctx, workerAgentCLI{id: "antigravity", shell: "/bin/sh"}, workerAgentStartRequest{WorkingDir: dir}, identity, dir, &workerAgentOutputCapture{})
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "started")); err == nil || ctx.Err() != nil {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	waitErr := cmd.Wait()
	pending := workerProcessGroupUnconfirmed(cmd)
	if !settleWorkerGroup(ctx, cmd) || pending || errors.Is(waitErr, exec.ErrWaitDelay) || !errors.Is(ctx.Err(), context.Canceled) {
		t.Fatalf("unsettled cancellation: waiting on helper=%t, wait=%v, context=%v", pending, waitErr, ctx.Err())
	}
}

func TestWorkerNativeHelperLifecycle(t *testing.T) {
	for _, cancelled := range []bool{false, true} {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		command := "sleep 0.5; echo done > marker"
		if cancelled {
			command = "sleep 15; echo done > marker"
		}
		dir := t.TempDir()
		cmd := workerCommandProcess(ctx, "/bin/sh", []string{"-c", "(" + command + ") </dev/null >/dev/null 2>&1 &"}, dir, os.Environ())
		if err := cmd.Run(); err != nil {
			t.Fatal(err)
		}
		if cancelled {
			cancel()
		}
		if !settleWorkerGroup(ctx, cmd) || workerProcessGroupUnconfirmed(cmd) {
			t.Fatal("helper not settled")
		}
		_, err := os.Stat(filepath.Join(dir, "marker"))
		if cancelled != os.IsNotExist(err) {
			t.Fatal("wrong helper outcome", err)
		}
	}
}

func TestDevelopmentWorkerRepositoryAdmission(t *testing.T) {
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

func TestProjectWorkerNativeEnvironment(t *testing.T) {
	settings := []string{"CODEX_HOME=custom", "OPENCODE_CONFIG_CONTENT={}", "XDG_STATE_HOME=custom", "PI_CODING_AGENT_DIR=custom", "CLAUDE_CONFIG_DIR=custom", "CUSTOM_PROVIDER_KEY=fixture", "HTTPS_PROXY=custom"}
	env := workerAgentEnvironment(append(slices.Clone(settings), "REDEVEN_CONTROL_TOKEN=private", "PWD=stale"), t.TempDir())
	if len(env) != len(settings)+1 || !slices.Equal(settings, env[:len(settings)]) || !strings.HasPrefix(env[len(settings)], "PATH=") {
		t.Fatal("unexpected CLI environment")
	}
}

func TestProjectWorkerVersionIsAnIdentityNotACompatibilityList(t *testing.T) {
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	if _, err := resolveWorkerAgent(t.Context(), "claude_code", "/bin/sh", "", bin); err == nil || err.Error() != "not_installed" {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bin, "claude"), []byte("#!/bin/sh\n[ \"$1\" = --version ] || exit 1\necho future\n"), 0700); err != nil {
		t.Fatal(err)
	}
	if cli, err := resolveWorkerAgent(t.Context(), "claude_code", "/bin/sh", "", bin); err != nil || cli.version != "future" {
		t.Fatal(cli, err)
	}
	for _, name := range []string{"codex", "pi", "antigravity", "opencode"} {
		if _, err := resolveWorkerAgent(t.Context(), name, "/bin/sh", "", bin); err == nil || err.Error() != "not_installed" {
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
	cli, err := resolveWorkerAgent(t.Context(), "claude_code", "/bin/sh", t.TempDir(), t.TempDir())
	if err != nil || cli.version == "" {
		t.Fatalf("installed CLI metadata: %+v, %v", cli, err)
	}
	t.Logf("verified executable identity for %s; no model invocation", cli.version)
}

func TestProjectWorkerNativeCandidates(t *testing.T) {
	bin := t.TempDir()
	t.Setenv("PATH", bin)
	for id, command := range map[string]string{"antigravity": "agy", "claude_code": "claude"} {
		t.Run(id, func(t *testing.T) {
			binary := filepath.Join(bin, command)
			if err := os.WriteFile(binary, []byte("#!/bin/sh\ntest \"$1\" = --version || exit 1\necho fixture\n"), 0700); err != nil {
				t.Fatal(err)
			}
			cli, err := resolveWorkerAgent(t.Context(), id, "/bin/sh", "", t.TempDir())
			if err != nil || cli.taskMode() != "development" {
				t.Errorf("%+v %v", cli, err)
			}
			if _, err = workerCLI(id, "/bin/sh", bin); err == nil || err.Error() != "untrusted_executable" {
				t.Error("accepted repository executable", err)
			}
			facts := routingFacts("role", projects.WorkerRoute{Preference: projects.WorkerPreference{Mode: "instruction"}, Workers: []string{id}, WorkerModels: map[string]string{id: "fixture"}}, nil)
			candidate := facts["candidates"].([]map[string]any)[0]
			if candidate["on_path"] != nil || candidate["worker_model"] != "fixture" || candidate["task_mode"] != "development" {
				t.Errorf("incorrect candidate %v", candidate)
			}
		})
	}
}

func TestProjectWorkerOpenCodeRequiresFinalAnswer(t *testing.T) {
	text := `{"type":"text","part":{"text":"verified"}}` + "\n"
	stop := `{"type":"step_finish","part":{"reason":"stop"}}` + "\n"
	for _, tc := range []struct {
		data      string
		completed bool
	}{{`{"type":"tool_use"}` + "\n" + `{"type":"step_finish","part":{"reason":"tool-calls"}}` + "\n" + text + stop, true}, {text + stop, true}, {text, false}, {stop, false}, {text + stop + `{"type":"error"}` + "\n", false}, {text + strings.TrimSpace(stop), false}, {text + `{"type":"step_finish","part":{"reason":"length"}}` + "\n", false}, {`{"type":"step_start"}` + "\n", false}, {"unexpected\n", false}} {
		var answer strings.Builder
		stream := &workerJSONOutput{worker: "opencode", answer: &answer}
		for _, value := range []byte(tc.data) {
			_, _ = stream.Write([]byte{value})
		}
		if stream.completed() != tc.completed || (answer.String() != "" && answer.String() != "verified") {
			t.Fatalf("input=%q answer=%q completed=%v", tc.data, answer.String(), stream.completed())
		}
	}
}
