package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectCodexFailureRedaction(t *testing.T) {
	command := exec.CommandContext(t.Context(), "codex")
	workerCommandOutput(command, workerAgentCLI{id: "codex"})
	fmt.Fprintln(command.Stderr, "ERROR: unexpected status 401 Unauthorized, private fixture content")
	cause := errors.New("exit status 1")
	err := workerCommandFailure(command, cause)
	if !errors.Is(err, cause) || !errors.Is(err, errWorkerAccount) || strings.Contains(err.Error(), "private") {
		t.Fatal("CLI diagnostic must not expose raw stderr")
	}
}

func TestProjectCodexSubscriptionProtocol(t *testing.T) {
	if os.Getenv("REDEVEN_PROJECT_CODEX_TEST") != "subscription" {
		t.Skip("requires explicit subscription qualification")
	}
	directory := t.TempDir()
	cli, binary, err := resolveWorkerAgent("codex", directory, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	args, err := workerAgentInvocation(cli)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	cmd := workerCommandProcess(ctx, binary, args, directory, workerAgentEnvironment(cli.id, os.Environ(), directory, directory))
	cmd.Stdin = strings.NewReader(workerCommandInstructions + "\nThis is a protocol check only. Return a final JSON result containing just the word ready. Do not request any command.")
	output := workerCommandOutput(cmd, cli)
	err = cmd.Run()
	if err != nil {
		diagnostics := cmd.Stderr.(*boundedProbeOutput)
		text := strings.ToLower(diagnostics.buffer.String())
		for _, marker := range []string{"reconnecting", "websocket", "falling back", "error sending request", "stream disconnected", "connection reset", "connection refused", "timed out", "timeout", "not permitted", "access denied", "unsupported model", "model is not supported", "rate limit", "quota", "401", "403", "429", "502", "503", "504", "token expired", "failed to refresh", "invalid configuration", "network", "database is locked"} {
			if strings.Contains(text, marker) {
				t.Log("diagnostic:", marker)
			}
		}
		t.Fatal("CLI protocol check failed", workerCommandFailure(cmd, err), ctx.Err())
	}
	answer, err := parseWorkerCommand(output.buffer.String())
	if err != nil || answer.Result != "ready" || answer.Command != "" || answer.Verify != "" || answer.VerifyOnSuccess != "" {
		t.Fatal("unexpected response to the no-command protocol check")
	}
	t.Log("installed CLI returned the requested JSON result without a command")
}

func TestUnattendedParallelDevelopment(t *testing.T) {
	mode := os.Getenv("REDEVEN_PROJECT_CODEX_TEST")
	if mode != "fixture" && mode != "subscription" {
		t.Skip("opt in to the installed Codex CLI with a fixture or subscription")
	}
	limit := 4 * time.Minute
	if mode == "subscription" {
		limit = workerAgentMaxRuntime
	}
	ctx, cancel := context.WithTimeout(t.Context(), limit)
	defer cancel()
	names := []string{"amber", "indigo"}
	task := func(name string) string {
		return fmt.Sprintf("Bounded fixture assignment %s: change only %s.sh to print the word ready instead of pending. Do not edit any tests. In one guarded command read and require the current content to be exactly 'echo pending', then edit it, and run /bin/sh check.sh %s. Use that exact test command as verify_on_success. Keep responses to the JSON protocol.", name, name, name)
	}
	var requests atomic.Int32
	waiting := make(chan struct{}, 1)
	if mode == "fixture" {
		configureInstalledWorker(t, "codex", "reviewed_manager", func(writer http.ResponseWriter, req *http.Request, body map[string]any) {
			raw, _ := json.Marshal(body)
			text := string(raw)
			if strings.Contains(text, "assignment violet") {
				select {
				case waiting <- struct{}{}:
				default:
				}
				select {
				case <-req.Context().Done():
				case <-time.After(12 * time.Second):
					t.Error("revoked CLI still active")
				}
				return
			}
			name := "amber"
			requests.Add(1)
			if strings.Contains(text, "assignment indigo") {
				name = "indigo"
			}
			if strings.Contains(text, "assignment amber") == strings.Contains(text, "assignment indigo") {
				t.Error("worker assignments mixed")
			}
			answer := workerCommandAnswer{Command: fmt.Sprintf("cat %s.sh; echo 'echo ready' > %s.sh; /bin/sh check.sh %s", name, name, name)}
			answer.VerifyOnSuccess = "/bin/sh check.sh " + name
			if name == "indigo" && !strings.Contains(text, "PRECONDITION") {
				answer.Command = "echo PRECONDITION; exit 1"
			} else if name == "indigo" && !strings.Contains(text, `\"exit_code\":1`) {
				t.Error("failed condition did not reach the next model round")
			}
			reply, _ := json.Marshal(answer)
			writeWorkerModelReply(writer, req.URL.Path, string(reply))
		})
	} else {
		status, err := exec.CommandContext(ctx, "codex", "login", "status").CombinedOutput()
		if err != nil || !strings.Contains(string(status), "Logged in using ChatGPT") {
			t.Fatal("a signed-in ChatGPT CLI is required")
		}
		t.Log("Codex reports ChatGPT login; role provider is a controlled loopback fixture")
	}
	var mu sync.Mutex
	var repo, private string
	stages := map[string]int{}
	itemPattern := regexp.MustCompile(`work_item_id[^0-9a-z-]+([0-9a-f-]{36})`)
	workPattern := regexp.MustCompile(`worker_[0-9a-f-]{36}`)
	provider := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		writer.Header().Set("Content-Type", "text/event-stream")
		done := func() {
			writeAskUserIntegrationTextResponse(writer, writer.(http.Flusher), "done", "Fixture response.")
		}
		defs, _ := body["tools"].([]any)
		if len(defs) == 0 {
			done()
			return
		}
		for _, raw := range defs {
			tool := raw.(map[string]any)
			if !slices.Contains(deliveryTools(), tool["name"].(string)) {
				t.Error("unapproved tool")
			}
		}
		raw, _ := json.Marshal(body)
		text := string(raw)
		mu.Lock()
		defer mu.Unlock()
		name := ""
		for _, candidate := range []string{"amber", "indigo", "violet"} {
			if strings.Contains(text, "assignment "+candidate) {
				if name != "" {
					t.Error("mixed role work contexts")
				}
				name = candidate
			}
		}
		if name == "" {
			done()
			return
		}
		if private != "" && strings.Contains(text, private) {
			t.Error("unrelated repository ID exposed to development role")
		}
		item := itemPattern.FindStringSubmatch(text)
		if len(item) != 2 {
			t.Error("missing work item context")
			done()
			return
		}
		stage := stages[name]
		call := func(tool string, arguments map[string]string) {
			stages[name]++
			payload, _ := json.Marshal(arguments)
			writeEncodingIntegrationCall(writer, tool, fmt.Sprintf("call-%s-%d", name, stage), string(payload))
		}
		if stage == 0 {
			call("worker_agent_delegate", map[string]string{"work_item_id": item[1], "repository_id": repo, "task": task(name)})
			return
		}
		run := workPattern.FindString(text)
		if run == "" || !strings.Contains(text, "status=completed") {
			done()
			return
		}
		switch stage {
		case 1:
			call("worker_agent_report", map[string]string{"action": "read_output", "work_id": run})
		case 2:
			if !strings.Contains(text, "independent_check") || !strings.Contains(text, "PASS_"+name) || !strings.Contains(text, "patch_sha256") {
				t.Error("incomplete review evidence")
				done()
				return
			}
			call("worker_agent_report", map[string]string{"action": "acknowledge", "work_id": run})
		case 3:
			call("worker_agent_manage", map[string]string{"action": "accept", "work_id": run, "evidence": "PASS_" + name + " from the independent check for " + run})
		default:
			done()
		}
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	opts.AgentHomeDir = t.TempDir()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := testSendTurnMeta()
	meta.EndpointID = session.LocalEnvironmentEndpoint
	meta.NamespacePublicID = session.LocalEnvironmentNamespace
	owner := meta.PersonalOwner()
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{Name: "Parallel deliveries", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	paths := []string{}
	for index, name := range []string{"app", "control"} {
		path := filepath.Join(opts.AgentHomeDir, name)
		paths = append(paths, path)
		if err := os.Mkdir(path, 0700); err != nil {
			t.Fatal(err)
		}
		workerTestGit(t, path, "init", "--quiet")
		for file, contents := range map[string]string{"amber.sh": "echo pending\n", "indigo.sh": "echo pending\n", "check.sh": `set -eu
[ "$(/bin/sh "$1.sh")" = ready ]
echo "PASS_$1"
`} {
			if err := os.WriteFile(filepath.Join(path, file), []byte(contents), 0600); err != nil {
				t.Fatal(err)
			}
		}
		workerTestGit(t, path, "add", ".")
		workerTestGit(t, path, "commit", "--quiet", "-m", "test baseline")
		if _, err := store.Apply(ctx, owner, project, "repositories", "", projects.Change{Name: name, RequestID: uuid.NewString(), Revision: int64(index + 1), Path: path}); err != nil {
			t.Fatal(err)
		}
	}
	defer func() {
		for _, path := range paths {
			if workerTestGit(t, path, "status", "--porcelain") != "" {
				t.Errorf("source checkout changed: %s", filepath.Base(path))
			}
		}
	}()
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := workspace.Roles[0].ID
	mu.Lock()
	repo, private = workspace.Repositories[0].ID, workspace.Repositories[1].ID
	mu.Unlock()
	opts.ProjectThreads = projectThreadDirectoryTestAdapter{store: store}
	opts.ProjectWorkers = store
	service, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	link := projects.ChannelLink{ChannelPlan: projects.ChannelPlan{Platform: "github", Target: "team/app", Role: role, Mention: "redeven", Senders: []string{"member"}}, ID: uuid.NewString(), Owner: owner, Project: project, Label: "member", Source: "17", Users: []string{"42"}}
	allowed := func() bool { return true }
	if err := store.ConnectChannel(ctx, link, []byte("fixture"), allowed); err != nil {
		t.Fatal(err)
	}
	links, err := store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link = links[0]
	if _, _, err := resolveWorkerAgent("codex", paths[0], opts.StateDir); err != nil {
		t.Fatal(err)
	}
	scope, err := service.PreviewDevelopment(ctx, meta, link, repo, "codex")
	if err != nil {
		t.Fatal(err)
	}
	if err := store.GrantDevelopment(ctx, link, scope, allowed); err != nil {
		t.Fatal(err)
	}
	for _, name := range names {
		input := projects.ChannelRequest{Message: name, Sender: "42", Address: "team/app/issues/1", Body: "/develop " + task(name), Created: time.Now().UnixMilli() + 1000}
		for range 2 {
			if err := store.ReceiveManagedChannel(ctx, link, input); err != nil {
				t.Fatal(err)
			}
		}
		job, err := store.BeginDevelopment(ctx, link)
		if err != nil {
			t.Fatal(err)
		}
		if err = service.BeginDevelopment(ctx, job); err != nil {
			t.Fatal(err)
		}
		if err = service.BeginDevelopment(ctx, job); err == nil {
			t.Fatal("replayed a claimed turn")
		}
	}
	if _, err := store.BeginDevelopment(ctx, link); !errors.Is(err, projects.ErrMissing) {
		t.Fatal("duplicate claim", err)
	}
	verified := make(map[string]string)
	checkAcceptance := func(item projects.WorkItem) {
		t.Helper()
		name, other := names[0], names[1]
		if strings.Contains(item.Goal, "assignment indigo") {
			name, other = other, name
		}
		if item.LastRun != "" && verified[name] == item.LastRun {
			return
		}
		if !strings.Contains(item.Goal, "assignment "+name) || verified[name] != "" {
			t.Fatal("unexpected or duplicate accepted assignment")
		}
		record, err := store.ThreadWorker(ctx, owner, project, role, item.ThreadID, item.LastRun)
		if err != nil || !record.Acknowledged || record.Predecessor != "" || record.WorkItemID != item.ID || item.AcceptedThread != item.ThreadID || item.Scope == nil || item.Scope.Reason != "unattended" {
			t.Fatal("incorrect acceptance", err)
		}
		proof, err := store.DeliveryEvidence(ctx, owner, project, item.ID)
		if err != nil || proof.RunID != item.LastRun || proof.ExitCode != 0 || proof.Command != "/bin/sh check.sh "+name || strings.TrimSpace(proof.Output) != "PASS_"+name || proof.Application != "" {
			t.Fatal("missing independent test for the accepted attempt", err)
		}
		if proof.Digest != fmt.Sprintf("%x", sha256.Sum256([]byte(proof.Patch))) || strings.Count(proof.Patch, "diff --git ") != 1 || !strings.Contains(proof.Patch, "b/"+name+".sh") || strings.Contains(proof.Patch, other+".sh") || strings.Contains(proof.Patch, "check.sh") {
			t.Fatal("failed verification or mixed changes")
		}
		verified[name] = item.LastRun
		t.Logf("%s: item=%s run=%s verified patch=%s", name, item.ID, item.LastRun, proof.Digest)
	}
	started := time.Now()
	nextSample := started
	output := service.threadRuntime.(flruntime.ThreadOutputService)
	parallel := false
	var items []projects.WorkItem
	last := ""
	for ctx.Err() == nil {
		items, err = store.WorkItems(ctx, owner, project)
		if ctx.Err() != nil {
			t.Fatalf("parallel delivery deadline after %s; last status: %s", limit, last)
		}
		if err != nil || len(items) != 2 {
			t.Fatal("missing work items", err)
		}
		status := items[0].Status + "/" + items[1].Status
		if status != last {
			t.Log(status)
			last = status
		}
		if status == "running/running" {
			parallel = true
		}
		if mode == "subscription" && time.Now().After(nextSample) {
			nextSample = time.Now().Add(20 * time.Second)
			for _, item := range items {
				if item.Status != "running" {
					continue
				}
				page, err := output.ReadHostWorkOutputChunks(ctx, flruntime.HostWorkOutputChunksInput{ThreadID: identity.ThreadID(item.ThreadID), WorkID: item.LastRun, MaxBytes: 8192})
				if err == nil {
					t.Logf("elapsed=%s run=%s output_sequence=%d", time.Since(started).Round(time.Second), item.LastRun, page.LatestSeq)
				}
			}
		}
		for _, item := range items {
			if item.Status == "verified" {
				checkAcceptance(item)
			}
		}
		if status == "verified/verified" {
			break
		}
		if strings.Contains(status, "failed") || strings.Contains(status, "unknown") || strings.Contains(status, "interrupted") {
			for _, item := range items {
				record, _ := store.ProjectWorker(ctx, owner, project, item.LastRun)
				for _, marker := range []string{"authentication failure", "usage limit", "exit status 1", "invalid Worker command response", "Independent patch verification did not pass", "Worker command limit reached", "interrupted by Environment shutdown"} {
					if strings.Contains(record.Notice, marker) {
						t.Log("Worker diagnostic:", marker)
					}
				}
			}
			t.Fatal("worker did not finish", status)
		}
		if time.Since(started) > 30*time.Second && strings.Contains(status, "open") {
			mu.Lock()
			t.Errorf("role failed to delegate; stages=%v", stages)
			mu.Unlock()
			t.FailNow()
		}
		time.Sleep(100 * time.Millisecond)
	}
	if !parallel || ctx.Err() != nil || len(verified) != len(names) || items[0].LastRun == items[1].LastRun || items[0].ThreadID == items[1].ThreadID {
		t.Fatal("no confirmed parallel delivery", ctx.Err())
	}

	if mode == "fixture" {
		if requests.Load() != 3 {
			t.Fatalf("expected two submissions and one failed precondition, got %d calls", requests.Load())
		}
		input := projects.ChannelRequest{Message: "violet", Sender: "42", Address: "team/app/issues/2", Body: "/develop " + task("violet"), Created: time.Now().UnixMilli() + 1000}
		if err := store.ReceiveManagedChannel(ctx, link, input); err != nil {
			t.Fatal(err)
		}
		job, err := store.BeginDevelopment(ctx, link)
		if err != nil {
			t.Fatal(err)
		}
		if err := service.BeginDevelopment(ctx, job); err != nil {
			t.Fatal(err)
		}
		select {
		case <-waiting:
		case <-time.After(20 * time.Second):
			t.Fatal("third CLI did not start")
		}
		active, err := store.ActiveWorkers(ctx, owner, project)
		if err != nil || len(active) != 1 || active[0].Progress == nil || active[0].Progress.Phase != "model" || active[0].Progress.Round != 1 {
			t.Fatal("missing live model phase", err)
		}
		if err := store.RevokeDevelopment(ctx, link, job.Grant.ID); err != nil {
			t.Fatal(err)
		}
		deadline := time.Now().Add(10 * time.Second)
		for {
			items, err = store.WorkItems(ctx, owner, project)
			if err != nil || len(items) != 3 {
				t.Fatal(err)
			}
			if items[0].Status == "interrupted" {
				record, err := store.ProjectWorker(ctx, owner, project, items[0].LastRun)
				if err != nil || record.Acknowledged || !strings.Contains(record.Notice, "authorization") {
					t.Fatal("revoked work was not reported", err)
				}
				t.Log("running third CLI interrupted after revocation; no automatic acknowledgement")
				break
			}
			if time.Now().After(deadline) {
				t.Fatal("authorization cancellation failed", items[0].Status)
			}
			time.Sleep(30 * time.Millisecond)
		}
	}
}
