//go:build !windows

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
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/projects"
	"github.com/google/uuid"
)

func TestRediWorkerRepository(t *testing.T)     { exerciseRediRepository(t, false, false, false) }
func TestProjectWorkerReturnModel(t *testing.T) { exerciseRediRepository(t, false, true, false) }

func TestHostWorkMissingSelection(t *testing.T) {
	service := newSendTurnTestService(t)
	ctx, meta := t.Context(), testSendTurnMeta()
	created, err := service.CreateThread(ctx, meta, "Legacy work", "openai/gpt-5-mini", "readonly", "")
	if err != nil {
		t.Fatal(err)
	}
	thread := created.ThreadID
	if err := service.persistExecutionAuthority(ctx, meta, thread, "dispatch", "dispatch-turn", "readonly"); err != nil {
		t.Fatal(err)
	}
	request := flruntime.AgentRequest{ThreadID: identity.ThreadID(thread), RequestKey: "return", TurnID: "return-turn", TurnKind: flruntime.TurnKindHostWorkContinuation, HostWorkSourceTurnID: "dispatch-turn"}
	if _, err := service.floretEffects.Agent(ctx, request); !errors.Is(err, errReturnModelUnavailable) {
		t.Fatalf("unexpected fallback: %v", err)
	}
	receipt, err := service.snapshotThreadStore().GetExecutionAuthorityByTurn(ctx, thread, request.TurnID.String())
	if err != nil || receipt == nil || receipt.RequestKey != request.RequestKey {
		t.Fatalf("missing authority for explicit recovery: %v", err)
	}
}

func TestRediWorkerSandboxCommand(t *testing.T) {
	if os.Getenv("REDEVEN_TEST_REDI_SANDBOX") != "1" {
		t.Skip("requires native command sandbox")
	}
	exerciseRediRepository(t, true, false, false)
}
func TestProjectWorkerNeedsInput(t *testing.T) { exerciseRediRepository(t, false, false, true) }
func exerciseRediRepository(t *testing.T, command, switchModel, needsInput bool) {
	var item, repoID string
	startNew := !command && !switchModel
	extra := ""
	if command {
		extra = `,"verification_command":"grep -q first result.txt && echo VERIFIED"`
	}
	var calls, workerCalls atomic.Int32
	var last atomic.Value
	var previous atomic.Value
	previous.Store("")
	live := make(chan struct{})
	release := make(chan struct{})
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		raw, _ := json.Marshal(body)
		text := string(raw)
		if strings.Contains(text, "You are the dedicated Redi Worker") {
			if !command && !strings.Contains(text, "SELECTED_GUIDE") {
				t.Error("missing selected material alongside repository")
			}
			if strings.Contains(text, "PRIVATE_ROLE_MESSAGE") || strings.Contains(text, "worker_agent_delegate") || strings.Contains(text, "worker_start") || strings.Contains(text, "worker_continue") || !strings.Contains(text, "NATIVE_REPOSITORY_GUIDANCE") || body["model"] != "gpt-5.1" {
				t.Errorf("wrong worker context: %s", boundedWorkerTestBody(text))
			}
			n := workerCalls.Add(1)
			if needsInput && n > 1 {
				writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "blocked", "Missing a destination.")
				return
			}
			switch n {
			case 1:
				close(live)
				select {
				case <-release:
				case <-req.Context().Done():
					return
				}
				if needsInput {
					if !strings.Contains(text, workerInputTool) || strings.Contains(text, "project_ask") {
						t.Error("unexpected Worker question capability")
					}
					writeEncodingIntegrationCall(w, workerInputTool, "blocked", `{"reason":"Choose a new directory","missing":["destination"],"effect_state":"no_change"}`)
					return
				}
				writeEncodingIntegrationCall(w, "file_write", "write-one", `{"file_path":"result.txt","content":"first result"}`)
				return
			case 2:
				if command {
					writeEncodingIntegrationCall(w, "terminal_exec", "test-one", `{"command":"cat result.txt && sleep 2 && printf sandbox-ok"}`)
				} else {
					writeEncodingIntegrationCall(w, "file_search", "search-one", `{"paths":["result.txt"],"query":"first result"}`)
				}
				return
			case 3:
				results := collectOpenAIFunctionOutputs(body["input"])
				want := "first result"
				if command {
					want += "sandbox-ok"
				}
				if len(results) < 2 || !strings.Contains(results[len(results)-1].Output, want) {
					t.Errorf("missing tool output %v", results)
				}
				if !command {
					writeEncodingIntegrationCall(w, "file_read", "outside", `{"path":"../outside.txt"}`)
					return
				}
			case 4:
				if strings.Contains(text, "OUTSIDE_CONTENT") {
					t.Error("read beyond assigned tree")
				}
				results := collectOpenAIFunctionOutputs(body["input"])
				if len(results) < 3 || !strings.Contains(results[len(results)-1].Output, "ERROR") {
					t.Errorf("missing rejection: %v", results)
				}
			}
			if previous.Load() != "" && !strings.Contains(text, "PRIVATE_WORKER_HISTORY") {
				t.Error("missing prior worker turn")
			}
			writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "worker-done", "PRIVATE_WORKER_HISTORY")
			return
		}
		if tools, ok := body["tools"].([]any); ok && len(tools) > 0 {
			last.Store(text)
			if switchModel && previous.Load() != "" && body["model"] != "gpt-5.1" {
				t.Errorf("next user turn ignored role model %v", body["model"])
			}
			if switchModel && previous.Load() == "" && body["model"] != "gpt-5-mini" {
				t.Errorf("unexpected coordinator model %v", body["model"])
			}
			if switchModel && previous.Load() == "" {
				reasoning, _ := body["reasoning"].(map[string]any)
				if reasoning["effort"] != "high" {
					t.Errorf("dispatch reasoning not preserved: %v", reasoning)
				}
			}
			if calls.Add(1) == 1 {
				if startNew && previous.Load() == "" {
					writeEncodingIntegrationCall(w, "worker_start", "start-"+uuid.NewString(), fmt.Sprintf(`{"goal":"Review fixture","acceptance_criteria":"Verify test output","repository_id":%q,"worker_agent_id":"redi","task":"Bounded fixture assignment"%s}`, repoID, extra))
					return
				}
				writeEncodingIntegrationCall(w, "worker_continue", "dispatch-"+uuid.NewString(), fmt.Sprintf(`{"work_item_id":%q,"repository_id":%q,"worker_agent_id":"redi","previous_run_id":%q,"task":"Bounded fixture assignment"%s}`, item, repoID, previous.Load(), extra))
				return
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Fixture response.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	if switchModel {
		opts.Config.Providers[0].Models[0].ReasoningCapability = config.AIReasoningCapability{Kind: "effort", WireShape: "openai_responses_reasoning_effort", SupportedLevels: []string{"low", "high"}}
	}
	model := opts.Config.Providers[0].Models[0]
	model.ModelName = "gpt-5.1"
	opts.Config.Providers[0].Models = append(opts.Config.Providers[0].Models, model)
	opts.AgentHomeDir = t.TempDir()
	repo := filepath.Join(opts.AgentHomeDir, "repo")
	if err := os.Mkdir(repo, 0700); err != nil {
		t.Fatal(err)
	}
	initializeWorkerTestRepository(t, repo, "before")
	if err := os.WriteFile(filepath.Join(opts.AgentHomeDir, "outside.txt"), []byte("OUTSIDE_CONTENT"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, "AGENTS.md"), []byte("NATIVE_REPOSITORY_GUIDANCE"), 0600); err != nil {
		t.Fatal(err)
	}
	if command {
		workerTestGit(t, repo, "add", "AGENTS.md")
		workerTestGit(t, repo, "commit", "-qm", "guidance")
	}
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{Name: "Worker test", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(WithProjectScope(t.Context(), project, owner), 20*time.Second)
	defer cancel()
	apply := func(action string, change projects.Change) {
		t.Helper()
		change.RequestID = uuid.NewString()
		if _, err = store.Apply(ctx, owner, project, action, "", change); err != nil {
			t.Fatal(err)
		}
	}
	apply("roles", projects.Change{Revision: 1, Name: "Developer", Soul: "Act as developer", WorkerAgents: []string{"redi"}, Models: &projects.RoleModels{Worker: "openai/gpt-5.1"}})
	apply("repositories", projects.Change{Revision: 2, Name: "Repo", Path: repo})
	policy := projects.ExecutionPolicy{Default: projects.WorkerPreference{Mode: "auto"}, Concurrent: 1}
	apply("execution", projects.Change{Revision: 3, Execution: &policy})
	if !command {
		apply("materials", projects.Change{Revision: 4, Name: "Guide", Material: &projects.MaterialInput{Kind: "document", Text: "SELECTED_GUIDE"}})
	}
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	if !command {
		extra = fmt.Sprintf(`,"materials":[{"id":%q,"sha256":%q}]`, ws.Materials[0].ID, ws.Materials[0].Digest)
	}
	role := ws.Roles[1].ID
	repoID = ws.Repositories[0].ID
	opts.ProjectThreads = store
	opts.ProjectWorkers = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { svc.Close() }()
	ids, err := svc.ProjectRediModels(ctx, meta)
	if err != nil || !slices.Contains(ids, "openai/gpt-5.1") {
		t.Fatalf("model directory %v %v", ids, err)
	}
	request := uuid.NewString()
	digest := sha256.Sum256([]byte(request))
	permission := config.AIPermissionFullAccess
	thread, err := svc.CreateThreadWithOptions(WithProjectThreadCreation(ctx, project, role, 1, request, digest[:]), meta, CreateThreadRequest{ClientRequestID: request, Title: "Fixture", ModelID: "openai/gpt-5-mini", PermissionType: permission})
	if err != nil {
		t.Fatal(err)
	}
	source := thread.ThreadID
	if switchModel {
		if err := svc.SetThreadReasoningSelection(ctx, meta, source, config.AIReasoningSelection{Level: config.AIReasoningLevelHigh}); err != nil {
			t.Fatal(err)
		}
	}
	if command {
		key := uuid.NewString()
		hash := sha256.Sum256([]byte(key))
		delivery := projects.Delivery{Workers: []string{"redi"}, WorkerModel: "openai/gpt-5.1", RoleModel: "openai/gpt-5-mini", Repository: repoID, Goal: "Verify test output", Criteria: "VERIFIED", Scope: &projects.DeliveryScope{Worker: "redi", Version: "native", SourceThread: source, Baseline: workerTestGit(t, repo, "rev-parse", "HEAD"), Reason: "fixed", Expires: time.Now().Add(time.Minute).UnixMilli()}}
		thread, err = svc.CreateThreadWithOptions(projects.WithDelivery(WithProjectThreadCreation(ctx, project, role, 1, key, hash[:]), delivery), meta, CreateThreadRequest{ClientRequestID: key, Title: "Reviewed", ModelID: "openai/gpt-5-mini", PermissionType: permission, WorkingDir: &repo})
		if err != nil {
			t.Fatal(err)
		}
		bound, err := store.ThreadWorkItem(ctx, owner, project, role, thread.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		item = bound.ID
	} else if !startNew {
		item, err = store.OpenWorkItem(ctx, owner, project, role, thread.ThreadID, repoID, "Review fixture", "Verify test output")
		if err != nil {
			t.Fatal(err)
		}
	}
	send := func() {
		t.Helper()
		_, err = svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: uuid.NewString(), Input: RunInput{Text: "PRIVATE_ROLE_MESSAGE"}, Options: RunOptions{ToolAllowlist: []string{"project_resources", "worker_agent_delegate", "worker_agent_manage", "worker_agent_report"}, PermissionType: permission, MaxOutputTokens: 8192}})
		if err != nil {
			t.Fatal(err)
		}
	}
	isolated := func(private string) {
		t.Helper()
		if _, err = svc.threadRuntime.View(ctx, identity.ThreadID(private)); err == nil {
			t.Fatal("global runtime owns Worker")
		}
		for _, scope := range []context.Context{t.Context(), ctx, WithProjectScope(t.Context(), uuid.NewString(), owner)} {
			if detail, _ := svc.GetFlowerThreadDetail(scope, meta, private); detail != nil {
				t.Fatal("Worker detail visible")
			}
			if summary, _ := svc.GetThreadSummary(scope, meta, private); summary != nil {
				t.Fatal("Worker summary visible")
			}
			if view, _ := svc.GetThread(scope, meta, private); view != nil {
				t.Fatal("direct access to Worker")
			}
			if _, err = svc.ForkThread(scope, meta, private, "fork"); err == nil {
				t.Fatal("forked Worker")
			}
			if _, err = svc.SendUserTurn(scope, meta, SendUserTurnRequest{ThreadID: private, ClientRequestID: uuid.NewString(), Input: RunInput{Text: "inject"}}); err == nil {
				t.Fatal("wrote to Worker")
			}
		}
		all, err := svc.ListThreads(t.Context(), meta, 100, "")
		if err != nil || len(all.Threads) != 0 {
			t.Fatalf("global threads %+v %v", all, err)
		}

		if _, found, err := store.Thread(ctx, owner, private); err != nil || found {
			t.Fatal("worker registered as a project conversation", err)
		}
	}
	send()
	if switchModel {
		waitForFloretThreadIdle(t, svc.threadRuntime, identity.ThreadID(source))
		view, err := svc.threadRuntime.View(ctx, identity.ThreadID(source))
		if err != nil || view.Failure != nil {
			close(release)
			t.Fatalf("dispatch: %v %+v", err, view.Failure)
		}
	}
	select {
	case <-live:
	case <-ctx.Done():
		t.Fatalf("worker not started %s", boundedWorkerTestBody(last.Load()))
	}
	if startNew {
		items, err := store.ConversationWork(ctx, owner, project, role, source)
		if err != nil || len(items) != 1 || items[0].Goal != "Review fixture" || items[0].Criteria != "Verify test output" || items[0].RepositoryID != repoID || items[0].LastRun == "" {
			close(release)
			t.Fatalf("worker_start must link one exact item before execution: %+v, %v", items, err)
		}
		item = items[0].ID
	}
	entries, err := os.ReadDir(filepath.Join(opts.StateDir, "task-files"))
	if err != nil {
		t.Fatal(err)
	}
	liveID := ""
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), "thread-") && entry.Name() != thread.ThreadID && entry.Name() != source {
			liveID = entry.Name()
		}
	}
	if liveID == "" {
		t.Fatal("missing private task workspace")
	}
	isolated(liveID)
	if switchModel {
		latest, err := store.Workspace(ctx, owner, project)
		if err != nil {
			close(release)
			t.Fatal(err)
		}
		settings := latest.Roles[1].Models
		settings.Chat = "openai/gpt-5.1"
		settings.Worker = "openai/gpt-5-mini"
		if _, err := store.Apply(ctx, owner, project, "roles", role, projects.Change{Revision: latest.Project.Revision, RequestID: uuid.NewString(), Models: &settings}); err != nil {
			close(release)
			t.Fatal(err)
		}
		if err := svc.SetThreadReasoningSelection(ctx, meta, source, config.AIReasoningSelection{Level: config.AIReasoningLevelLow}); err != nil {
			close(release)
			t.Fatal(err)
		}
	}
	beforeReturn := calls.Load()
	close(release)
	var attempt projects.WorkerRun
	liveCommand := false
	for {
		rows, err := store.WorkerAttempts(ctx, owner, project, item)
		if err != nil || ctx.Err() != nil {
			t.Fatalf("attempts: %+v %v %s", rows, err, boundedWorkerTestBody(last.Load()))
		}
		if command && !liveCommand && len(rows) > 0 && rows[0].Ended == 0 {
			page, err := svc.ProjectWorkerOutput(ctx, meta, project, item, rows[0].ID, 0)
			if err == nil && page.Activity != nil && len(page.Activity.Steps) == 2 {
				step := page.Activity.Steps[1]
				liveCommand = step.State == "running" && strings.Contains(step.Output, "first result") && len(page.Chunks) == 0
			}
		}
		if len(rows) > 0 && rows[0].Ended != 0 {
			attempt = rows[0]
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	if needsInput {
		record, err := store.ProjectWorkItem(ctx, owner, project, item)
		if err != nil || !record.NeedsCoordination || attempt.Status != "interrupted" || attempt.Notice != "Choose a new directory" {
			t.Fatalf("missing blocker: %+v %v", attempt, err)
		}
		if questions, err := store.Questions(ctx, owner, project); err != nil || len(questions) > 0 {
			t.Fatal("Worker created a question", questions, err)
		}
		return
	}
	if attempt.Status != "completed" || attempt.WorkerModel != "openai/gpt-5.1" || !slices.Contains(attempt.Tools, "file_write") {
		t.Fatalf("receipt %+v calls %d %s", attempt, workerCalls.Load(), boundedWorkerTestBody(last.Load()))
	}
	page, err := svc.ProjectWorkerOutput(ctx, meta, project, item, attempt.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if page.Activity == nil || len(page.Activity.Steps) < 2 || page.Activity.Steps[0].Tool != "file_write" || page.Activity.Steps[0].Detail != "result.txt" || page.Activity.Steps[0].State != "completed" {
		t.Fatalf("missing ordered Worker activity: %+v", page.Activity)
	}
	if command {
		steps := page.Activity.Steps
		if !liveCommand || len(steps) != 3 || steps[1].Tool != "terminal_exec" || !strings.Contains(steps[1].Output, "sandbox-ok") || steps[2].Tool != "verification" || steps[2].ExitCode == nil || *steps[2].ExitCode != 0 {
			t.Fatalf("unexpected command activity: %+v", steps)
		}
	}
	restricted := *meta
	restricted.CanExecute = false
	if limited, err := svc.ProjectWorkerOutput(ctx, &restricted, project, item, attempt.ID, 0); err != nil || limited.Activity != nil || len(limited.Chunks) == 0 {
		t.Fatal("unexpected read-only output", err)
	}
	if switchModel {
		returned := waitProjectReturn(t, ctx, svc, source, "")
		if returned.Failure != nil || calls.Load() != beforeReturn+1 {
			t.Fatalf("return calls=%d failure=%+v", calls.Load()-beforeReturn, returned.Failure)
		}
	}
	if command {
		if _, err := os.Stat(filepath.Join(repo, "result.txt")); !os.IsNotExist(err) {
			t.Fatal("original changed", err)
		}
		proof, err := store.DeliveryEvidence(ctx, owner, project, item)
		if err != nil || proof.ExitCode != 0 || !strings.Contains(proof.Output, "VERIFIED") || !strings.Contains(proof.Patch, "first result") {
			t.Fatal("missing independent evidence", err, proof)
		}
	} else if data, err := os.ReadFile(filepath.Join(repo, "result.txt")); err != nil || string(data) != "first result" {
		t.Fatalf("write: %q %v", data, err)
	}
	path, err := rediWorkerStore(opts.StateDir, project, item)
	if err != nil {
		t.Fatal(err)
	}
	host, err := openFloretHost(ctx, path, nil, opts.Logger, flruntime.Open)
	if err != nil {
		t.Fatal(err)
	}
	defer host.Shutdown(context.Background())
	threads, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) {
		return nil, ErrProjectThreadScope
	}))
	if err != nil {
		t.Fatal(err)
	}
	list, err := threads.List(ctx, flruntime.ThreadScope{})
	if err != nil || len(list) != 1 {
		t.Fatalf("private threads %+v %v", list, err)
	}
	private := list[0].ID.String()
	if private != liveID {
		t.Fatal("wrong private thread ID")
	}
	isolated(private)
	if command {
		return
	}
	host.Shutdown(context.Background())
	if err = store.AcknowledgeWorker(ctx, owner, project, role, thread.ThreadID, attempt.ID); err != nil {
		t.Fatal(err)
	}
	svc.Close()

	current, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	changed := current.Roles[1].Models
	changed.Worker = "openai/gpt-5-mini"
	if _, err = store.Apply(ctx, owner, project, "roles", role, projects.Change{RequestID: uuid.NewString(), Revision: current.Project.Revision, Models: &changed}); err != nil {
		t.Fatal(err)
	}
	restarted, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	svc = restarted
	isolated(private)
	previous.Store(attempt.ID)
	if switchModel {
		_, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: uuid.NewString(), Model: "openai/gpt-5-mini", Input: RunInput{Text: "stale"}, Options: RunOptions{PermissionType: permission}})
		if !errors.Is(err, ErrThreadModelConflict) {
			t.Fatalf("stale role model assertion: %v", err)
		}
	}
	calls.Store(0)
	send()
	if switchModel {
		waitForFloretThreadIdle(t, svc.threadRuntime, identity.ThreadID(source))
		v, err := svc.threadRuntime.View(ctx, identity.ThreadID(source))
		if err != nil || v.Failure != nil {
			t.Fatalf("follow-up admission: %v %+v", err, v.Failure)
		}
	}
	for {
		rows, err := store.WorkerAttempts(ctx, owner, project, item)
		if err != nil || ctx.Err() != nil {
			t.Fatalf("follow-up: %+v %v %s", rows, err, boundedWorkerTestBody(last.Load()))
		}
		if len(rows) == 2 && rows[0].Ended != 0 {
			if rows[0].Status != "completed" || rows[0].WorkerModel != attempt.WorkerModel || workerCalls.Load() != 5 {
				t.Fatalf("continuation: %+v", rows)
			}
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	isolated(private)
}

func waitProjectReturn(t *testing.T, ctx context.Context, svc *Service, thread string, prior identity.TurnID) flruntime.ThreadView {
	t.Helper()
	for ctx.Err() == nil {
		view, err := svc.threadRuntime.View(ctx, identity.ThreadID(thread))
		if err != nil {
			t.Fatal(err)
		}
		if view.TurnKind == flruntime.TurnKindHostWorkContinuation && view.TurnID != prior && view.LastOutcome != nil && view.Activity == flruntime.ThreadActivityIdle {
			return view
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal(ctx.Err())
	return flruntime.ThreadView{}
}
