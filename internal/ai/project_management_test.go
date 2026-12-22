package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type assignmentNotification struct {
	flruntime.ThreadHostWorkService
	result flruntime.CompleteHostWorkInput
}

func (capture *assignmentNotification) CompleteHostWork(_ context.Context, input flruntime.CompleteHostWorkInput) error {
	capture.result = input
	return nil
}

func TestProjectManagerDispatchAtFlowerProvider(t *testing.T) {
	t.Run("complete", func(t *testing.T) { exerciseManagerAssignment(t, false) })
	t.Run("local-interruption", func(t *testing.T) { exerciseManagerAssignment(t, true) })
}

func TestProjectManagerCreationKeyCannotRebindExistingChat(t *testing.T) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	opts := encodingIntegrationOptions(t, "http://127.0.0.1:1", &encodingComputerExecutor{})
	opts.ProjectThreads = store
	opts.ProjectWorkers = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Private"})
	if err != nil {
		t.Fatal(err)
	}
	ws, err := store.Workspace(t.Context(), owner, project)
	if err != nil {
		t.Fatal(err)
	}
	for _, projectFirst := range []bool{true, false} {
		key := uuid.NewString()
		digest := sha256.Sum256([]byte(key))
		scoped := WithProjectThreadCreation(WithProjectScope(t.Context(), project, owner), project, ws.Roles[0].ID, 1, key, digest[:])
		first, second := t.Context(), scoped
		if projectFirst {
			first, second = second, first
		}
		request := CreateThreadRequest{ClientRequestID: key, Title: "Existing", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess}
		original, err := svc.CreateThreadWithOptions(first, meta, request)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := svc.CreateThreadWithOptions(second, meta, request); !errors.Is(err, threadstore.ErrCanonicalThreadSettingsConflict) {
			t.Errorf("creation crossed scopes: projectFirst=%t, error=%v", projectFirst, err)
		}
		if replay, err := svc.CreateThreadWithOptions(first, meta, request); err != nil || replay.ThreadID != original.ThreadID {
			t.Fatalf("original scope lost its idempotent creation: projectFirst=%t, error=%v", projectFirst, err)
		}
		if _, found, err := store.Thread(t.Context(), owner, original.ThreadID); err != nil || found != projectFirst {
			t.Fatal("rebound existing thread", found, err)
		}
	}
}

func exerciseManagerAssignment(t *testing.T, interrupt bool) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	const managerRule = "openai/manager-worker"
	const defaultRule = "worker_agent_id"
	var project, role string
	var managerCalls, specialistCalls, globalCalls atomic.Int32
	var remembered, notice, delegated, cancelled, reportVisible atomic.Bool
	var assignedItem atomic.Value
	var workerCalls atomic.Int32
	var longAssignment atomic.Bool
	const assignmentTimeout = 45 * time.Second
	meta := testSendTurnMeta()
	if interrupt {
		meta.ChannelID = "local-ui"
		meta.LocalAppSession = true
		meta.LocalLoginID = "manager-test-login"
		meta.NamespacePublicID = session.LocalEnvironmentNamespace
		meta.EndpointID = session.LocalEnvironmentEndpoint
		meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return true }}
	}
	owner := meta.PersonalOwner()
	provider := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		writer.Header().Set("Content-Type", "text/event-stream")
		tools, _ := json.Marshal(body["tools"])
		input, _ := json.Marshal(body["input"])
		text := string(input)
		has := func(name string) bool {
			return strings.Contains(string(tools), "\"name\":\""+name+"\"")
		}
		switch {
		case strings.Contains(text, "CHECK_REMAINING") && !has("worker_control") && !strings.Contains(text, "SPECIALIST_PRIVATE_PROFILE"):
			if strings.Contains(text, "PRIVATE_MANAGER_CHAT") || strings.Contains(text, "FINISH_REVIEW") || len(toAnySlice(body["tools"])) != 1 || !has(workerInputTool) {
				t.Error("Worker inherited conversation state or unrequested tools")
			}
			writer.WriteHeader(http.StatusOK)
			writer.(http.Flusher).Flush()
			workerCalls.Add(1)
			select {
			case <-request.Context().Done():
				cancelled.Store(true)
			case <-time.After(12 * time.Second):
				t.Error("stopping the Worker did not stop the model request")
			}
			return
		case has("environment_projects"):
			requestBody, _ := json.Marshal(body)
			if has("worker_start") || has("worker_result") || has("capability_lookup") || has("project_route") || has("role_delegate") || has("project_manage") || strings.Contains(string(requestBody), "the routing layer for one project role") || strings.Contains(text, "Project manager assignment") {
				t.Error("project scope leaked to environment")
			}
			if globalCalls.Add(1) == 1 {
				writeEncodingIntegrationCall(writer, "environment_projects", "create", `{"action":"create","name":"Atlas","request_id":"init"}`)
				return
			}
		case has("project_inspect") && !has("project_manage") && interrupt && strings.Contains(text, " assignment turn:"):
			if has("role_delegate") {
				t.Error("restored observation gained dispatch privileges")
			}
			notice.Store(true)
		case has("project_manage"):
			if !has("project_inspect") || !has("role_delegate") {
				t.Error("manager surface or context invalid")
			}
			for _, output := range collectOpenAIFunctionOutputs(body["input"]) {
				if strings.Contains(output.Output, "SPECIALIST_PRIVATE_PROFILE") {
					t.Error("tool copied a private role profile")
				}
			}
			if strings.Contains(text, "CHECK_NEXT_CHAT") {
				remembered.Store(strings.Contains(text, "PLAN_42") && strings.Contains(text, "Check release readiness") && !strings.Contains(text, "PRIVATE_MANAGER_CHAT") && !strings.Contains(text, "SPECIALIST_PRIVATE_PROFILE"))
				break
			}
			if strings.Contains(text, "Specialist "+role+" assignment turn:") {
				notice.Store(true)
			}
			switch managerCalls.Add(1) {
			case 1:
				if !strings.Contains(text, managerRule) || !strings.Contains(text, "active_runs") {
					t.Error("manager did not receive its own effective Worker policy")
				}
				writeEncodingIntegrationCall(writer, "project_manage", "create_role", `{"action":"create_role","revision":2,"request_id":"reviewer","name":"Reviewer","soul":"SPECIALIST_PRIVATE_PROFILE"}`)
				return
			case 2:
				writeEncodingIntegrationCall(writer, "project_manage", "decision", `{"action":"record_decision","request_id":"decide","note":"PLAN_42"}`)
				return
			case 3:
				writeEncodingIntegrationCall(writer, "project_inspect", "team", `{"view":"team"}`)
				return
			case 4:
				if !strings.Contains(text, role) || !strings.Contains(text, "project_extensions") || !strings.Contains(text, "worker_routing") || !strings.Contains(text, defaultRule) {
					t.Errorf("missing team id or shared extensions: %v", collectOpenAIFunctionOutputs(body["input"]))
				}
				writeEncodingIntegrationCall(writer, "project_manage", "prepare_channel", fmt.Sprintf(`{"request_id":"inbox","action":"prepare_channel","platform":"github","target":"owner/bookshop","role_id":%q,"senders":["editor"],"mention":"reader"}`, role))
				return
			case 5:
				if !strings.Contains(text, "awaiting_user_connection") {
					t.Error("missing draft receipt")
				}
				writeEncodingIntegrationCall(writer, "project_inspect", "channels", `{"view":"channels"}`)
				return
			case 6:
				current, err := store.Workspace(request.Context(), owner, project)
				if err != nil {
					t.Error(err)
					return
				}
				selection := current.Roles[1].Models
				selection.Chat = "openai/gpt-5.1"
				if _, err = store.Apply(request.Context(), owner, project, "roles", role, projects.Change{Revision: current.Project.Revision, RequestID: uuid.NewString(), Models: &selection}); err != nil {
					t.Error(err)
					return
				}
				if !strings.Contains(text, "owner/bookshop") {
					t.Error("missing channel draft")
				}
				writeEncodingIntegrationCall(writer, "role_delegate", "assign", fmt.Sprintf(`{"request_id":"ticket","role_id":%q,"role_version":1,"goal":"Check release readiness","acceptance_criteria":"Provide evidence"}`, role))
				return
			case 7:
				if !strings.Contains(text, "work_item_id") {
					t.Errorf("missing receipt: %v", collectOpenAIFunctionOutputs(body["input"]))
				}
			}
		case strings.Contains(text, "SPECIALIST_PRIVATE_PROFILE") && len(toAnySlice(body["tools"])) > 0:
			if !strings.Contains(text, "FINISH_REVIEW") && body["model"] != "gpt-5.1" {
				t.Errorf("assigned role model %v", body["model"])
			}
			if strings.Contains(text, managerRule) || has("role_delegate") || has("project_inspect") || strings.Contains(text, "PRIVATE_MANAGER_CHAT") || strings.Contains(text, "PLAN_42") || !strings.Contains(text, "Check release readiness") || !strings.Contains(text, "Provide evidence") || !strings.Contains(text, "work_item_id") {
				t.Error("specialist did not receive an isolated work item")
			}
			if !strings.Contains(text, "FINISH_REVIEW") && (!strings.Contains(text, projects.ManagerName+" → Check release readiness") || !strings.Contains(text, "manager_assignment") || !strings.Contains(text, "sender_role") || !strings.Contains(text, "The opening message is a project manager assignment")) {
				t.Error("missing assignment provenance")
			}
			if strings.Contains(text, "FINISH_REVIEW") {
				if !has("worker_control") || !strings.Contains(text, "cancelled") || strings.Contains(text, "PRIVATE_MANAGER_CHAT") {
					t.Error("follow-up received incorrect authority or context")
				}
				if strings.Contains(string(tools), "submit_report") {
					t.Error("specialist can still replace a Worker with its own report")
				}
				if delegated.CompareAndSwap(false, true) {
					writeEncodingIntegrationCall(writer, "worker_continue", "resume", fmt.Sprintf(`{"work_item_id":%q,"task":"CHECK_REMAINING"}`, assignedItem.Load()))
					return
				}
				if has("worker_result") && strings.Contains(text, "status=cancelled") {
					reportVisible.Store(true)
				}
				break
			}
			if strings.Contains(text, "LATER_FOLLOWUP") {
				writeAskUserIntegrationTextResponse(writer, writer.(http.Flusher), "later", "Unrelated later message.")
				return
			}
			// Exercise an assignment whose final response falls outside the first history page.
			if longAssignment.Swap(false) {
				flush := writer.(http.Flusher)
				for offset := range 39 {
					id := fmt.Sprintf("read_%d", offset)
					item := map[string]any{"type": "function_call", "id": id, "call_id": id, "name": "capability_lookup", "arguments": fmt.Sprintf(`{"view":"infrastructure","offset":%d}`, offset)}
					for _, event := range []string{"response.output_item.added", "response.output_item.done"} {
						writeOpenAISSEJSON(writer, flush, map[string]any{"type": event, "output_index": offset, "item": item})
					}
				}
				writeAskUserIntegrationCompletedResponse(writer, flush, "lookup-batch")
				return
			}
			specialistCalls.Add(1)
			if interrupt {
				writer.WriteHeader(http.StatusOK)
				writer.(http.Flusher).Flush()
				select {
				case <-request.Context().Done():
				case <-time.After(20 * time.Second):
					t.Error("specialist request was not stopped")
				}
				return
			}
			writeAskUserIntegrationTextResponse(writer, writer.(http.Flusher), "specialist", "Reviewed release evidence.")
			return
		}
		writeAskUserIntegrationTextResponse(writer, writer.(http.Flusher), "done", "Received.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	specialist := opts.Config.Providers[0].Models[0]
	specialist.ModelName = "gpt-5.1"
	opts.Config.Providers[0].Models = append(opts.Config.Providers[0].Models, specialist)
	opts.ProjectThreads = store
	opts.ProjectWorkers = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	ctx := t.Context()
	start := func(roleID, text string, work ...string) string {
		t.Helper()
		key := uuid.NewString()
		create := ctx
		if roleID != "" {
			digest := sha256.Sum256([]byte(key))
			if len(work) == 1 {
				create = projects.WithWorkItemCreation(create, work[0])
			}
			create = WithProjectThreadCreation(create, project, roleID, 1, key, digest[:])
		}
		thread, err := svc.CreateThreadWithOptions(create, meta, CreateThreadRequest{ClientRequestID: key, Title: "Test", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread.ThreadID, ClientRequestID: uuid.NewString(), Input: RunInput{Text: text}}); err != nil {
			t.Fatal(err)
		}
		return thread.ThreadID
	}
	await := func(thread string, ready func() bool) {
		t.Helper()
		deadline := time.Now().Add(assignmentTimeout)
		for time.Now().Before(deadline) {
			if ready() {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
		view, _ := svc.threadRuntime.View(ctx, identity.ThreadID(thread))
		facts, _ := svc.threadRuntime.(flruntime.ThreadHostWorkService).ListHostWork(ctx, identity.ThreadID(thread))
		t.Fatalf("missing receipt: global=%d manager=%d specialist=%d failure=%v host=%+v", globalCalls.Load(), managerCalls.Load(), specialistCalls.Load(), view.Failure, facts)
	}
	global := start("", "Create Atlas")
	await(global, func() bool { return globalCalls.Load() >= 2 })
	rows, err := store.List(ctx, owner)
	if err != nil || len(rows) != 1 {
		t.Fatal(rows, err)
	}
	project = rows[0].ID
	role = projects.CreatedRoleID(project, projectRequest(project, "reviewer"))
	ctx = WithProjectScope(ctx, project, owner)
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	manager := workspace.Roles[0].ID
	models := projects.RoleModels{Worker: managerRule}
	if _, err := store.Apply(ctx, owner, project, "roles", manager, projects.Change{Revision: 1, RequestID: uuid.NewString(), Models: &models}); err != nil {
		t.Fatal(err)
	}
	source := start(manager, "PRIVATE_MANAGER_CHAT")
	if interrupt {
		await(source, func() bool { return specialistCalls.Load() == 1 })
		active, err := store.WorkItems(ctx, owner, project)
		if err != nil || len(active) != 1 || active[0].AssignmentStatus != "running" {
			t.Fatal(active, err)
		}
		if _, err := svc.StopThread(ctx, meta, active[0].ThreadID); err != nil {
			t.Fatal(err)
		}
	}
	await(source, func() bool { return notice.Load() })
	items, err := store.WorkItems(ctx, owner, project)
	if err != nil || len(items) != 1 || items[0].RoleID != role || items[0].Status == "verified" {
		t.Fatal(items, err)
	}
	if interrupt {
		if items[0].AssignmentStatus != "cancelled" || items[0].AssignmentSummary != "" {
			t.Fatal(items[0])
		}
	} else if items[0].AssignmentStatus != "completed" || !strings.Contains(items[0].AssignmentSummary, "Reviewed release evidence") {
		t.Fatal(items[0])
	}
	next := start(manager, "CHECK_NEXT_CHAT")
	await(next, func() bool { return remembered.Load() })
	req := teamAssignment{source: next, project: project, model: "openai/gpt-5.1", Request: projectRequest(project, "assignment:ticket"), Role: role, Version: 1, Goal: items[0].Goal, Criteria: items[0].Criteria}
	replay, err := svc.sendProjectAssignment(ctx, meta, req)
	if err != nil || replay.Item != items[0].ID || replay.turnID != "" || specialistCalls.Load() != 1 {
		t.Fatal(replay, err)
	}
	if !interrupt {
		t.Run("followup-before-observation", func(t *testing.T) {
			longAssignment.Store(true)
			late := req
			late.Request = projectRequest(project, "assignment:fast")
			late.sender = projects.ManagerName
			receipt, err := svc.sendProjectAssignment(ctx, meta, late)
			if err != nil || receipt.turnID == "" {
				t.Fatal(receipt, err)
			}
			waiter := svc.threadRuntime.(flruntime.ThreadWaiter)
			wait := func(turn string) {
				t.Helper()
				result, err := waiter.WaitThreads(ctx, flruntime.WaitThreadsInput{ThreadIDs: []identity.ThreadID{identity.ThreadID(receipt.Thread)}, Timeout: assignmentTimeout})
				if err != nil || result.Reason != flruntime.ThreadWaitCompleted || len(result.Threads) != 1 || result.Threads[0].TurnID.String() != turn {
					t.Fatal(result, err)
				}
			}
			wait(receipt.turnID)
			page, err := svc.GetFlowerHistoryPage(ctx, meta, receipt.Thread, flruntime.ThreadItemPageInput{Direction: flruntime.ThreadWindowAfter, Limit: 40})
			if err != nil || len(page.Items) != 40 || !page.HasAfter {
				t.Fatalf("assignment must exceed one history page: items=%d more=%t err=%v", len(page.Items), page.HasAfter, err)
			}
			for _, item := range page.Items {
				if item.Kind == flruntime.ThreadItemAssistant && strings.Contains(item.Text, "Reviewed release evidence") {
					t.Fatal("reply unexpectedly visible on opening page")
				}
			}
			followup, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: receipt.Thread, ClientRequestID: uuid.NewString(), Input: RunInput{Text: "LATER_FOLLOWUP"}})
			if err != nil || followup.TurnID == receipt.turnID {
				t.Fatal(followup, err)
			}
			wait(followup.TurnID)
			for _, mismatch := range []string{"turn", "run", "role", "version", "project", "item"} {
				invalid, unconfirmed := late, receipt
				unconfirmed.Status = "unknown"
				switch mismatch {
				case "turn":
					unconfirmed.turnID = "missing"
				case "run":
					unconfirmed.openingRunID = followup.RunID
				case "version":
					invalid.Version++
				case "role":
					invalid.Role = manager
				case "project":
					invalid.project = uuid.NewString()
				case "item":
					unconfirmed.Item = items[0].ID
				}
				svc.workerAgents.readAssignmentTurn(meta, invalid, &unconfirmed)
				if unconfirmed.Status != "unknown" || unconfirmed.Summary != "" {
					t.Fatalf("read an unrelated assignment for %s mismatch", mismatch)
				}
			}
			capture := &assignmentNotification{}
			svc.workerAgents.assignments.Add(1)
			svc.workerAgents.observeAssignment(capture, waiter, *meta, late, "assignment-fast", receipt)
			item, err := store.RoleWorkItem(ctx, owner, project, role, receipt.Item)
			if err != nil || !capture.result.Notify || item.AssignmentStatus != "completed" || item.AssignmentSummary != "Reviewed release evidence." || strings.Contains(string(capture.result.Result), "Unrelated") {
				t.Fatalf("late receipt: notify=%t status=%s summary=%q err=%v", capture.result.Notify, item.AssignmentStatus, item.AssignmentSummary, err)
			}
		})
	}
	if interrupt {
		assignedItem.Store(items[0].ID)
		resumed := start(role, "FINISH_REVIEW", items[0].ID)
		await(resumed, func() bool { return workerCalls.Load() > 0 })
		active, err := store.WorkerAttempts(ctx, owner, project, items[0].ID)
		if err != nil || len(active) != 1 || active[0].ThreadID != resumed || active[0].WorkerID != projects.NativeWorker {
			t.Fatal(active, err)
		}
		if status, err := svc.StopProjectWorker(ctx, meta, project, active[0].ID); err != nil || status != "cancelling" {
			t.Fatal(status, err)
		}
		await(resumed, func() bool { return cancelled.Load() && reportVisible.Load() })
		attempts, err := store.WorkerAttempts(ctx, owner, project, items[0].ID)
		if err != nil || len(attempts) != 1 || attempts[0].ID != active[0].ID || attempts[0].Status != "cancelled" || attempts[0].Ended == 0 || workerCalls.Load() != 1 {
			t.Fatal(attempts, err)
		}
		if err := store.ManagerAccept(ctx, owner, project, next, items[0].ID, active[0].ID, "No evidence"); err == nil {
			t.Fatal("accepted cancelled Worker")
		}
	}
	req.Goal = "Another task"
	if _, err := svc.sendProjectAssignment(ctx, meta, req); err == nil {
		t.Fatal("changed request replayed")
	}
	latest, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "roles", role, projects.Change{RequestID: uuid.NewString(), Revision: latest.Project.Revision, Name: "Reviewer", Soul: "Paused", Disabled: new(true)}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ClientRequestID: uuid.NewString(), ThreadID: items[0].ThreadID, Input: RunInput{Text: "do not run"}}); err == nil {
		t.Fatal("disabled specialist accepted a turn")
	}
}

func TestProjectManagerToolGuards(t *testing.T) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := testSendTurnMeta().PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Atlas"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(t.Context(), owner, project, "roles", "", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: projects.ManagerName, Soul: "You are a manager"}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(t.Context(), owner, project)
	if err != nil {
		t.Fatal(err)
	}
	for _, role := range workspace.Roles {
		digest := sha256.Sum256([]byte(role.ID))
		if err := store.PrepareThread(t.Context(), owner, project, role.ID, 1, role.ID, digest[:]); err != nil {
			t.Fatal(err)
		}
		if err := store.BindThread(t.Context(), owner, project, role.ID, 1, role.ID, role.ID); err != nil {
			t.Fatal(err)
		}
	}
	for _, scenario := range []string{"ordinary", "child", "remote", "readonly", "no-execute", "no-write", "no-effect", "other-owner", "wrong-project", "environment", "self-edit", "grant", "tool-override", "automation", "expired", "allowed", "archived"} {
		t.Run(scenario, func(t *testing.T) {
			root := t.TempDir()
			manager := workspace.Roles[0].ID
			runner := newRun(runOptions{WorkingDir: root, ProjectDir: root, ThreadID: manager, AgentHomeDir: root})
			meta := testSendTurnMeta()
			runner.sessionMeta = meta
			runner.endpointID = meta.EndpointID
			runner.host.authorityThreadID = manager
			runner.host.workerAgents = newWorkerAgentManager(t.Context(), nil)
			runner.host.workerAgents.store = store
			runner.host.projectThreads = store
			runner.host.projectCatalog = func(*session.Meta, string) ([]projectCapability, error) {
				return []projectCapability{{ID: "approved", Revision: 3}}, nil
			}
			runner.host.projectAssignment = func(context.Context, *session.Meta, teamAssignment) (assignmentReceipt, error) {
				t.Fatal("unexpected dispatch")
				return assignmentReceipt{}, nil
			}
			ctx := WithProjectScope(t.Context(), project, owner)
			permission := FlowerPermissionFullAccess
			tool, effect := "project_manage", "attempt"
			args := map[string]any{"action": "record_decision", "request_id": scenario, "note": "Keep"}
			switch scenario {
			case "ordinary":
				runner.threadID = workspace.Roles[1].ID
				runner.host.authorityThreadID = runner.threadID
			case "child":
				runner.subagentDepth = 1
			case "remote":
				runner.toolTargetPolicy.Mode = ToolTargetModeExplicitTarget
			case "readonly":
				permission = FlowerPermissionReadonly
			case "no-execute":
				meta.CanExecute = false
			case "no-write":
				meta.CanWrite = false
			case "no-effect":
				effect = ""
			case "other-owner":
				meta.UserPublicID = "other"
			case "wrong-project":
				ctx = WithProjectScope(t.Context(), uuid.NewString(), owner)
			case "environment":
				tool = "environment_projects"
				args = map[string]any{"action": "list"}
				ctx = t.Context()
			case "self-edit":
				args = map[string]any{"action": "update_role", "request_id": "self", "role_id": manager, "revision": 2, "name": "Forged"}
			case "grant":
				args = map[string]any{"action": "update_role", "request_id": "grant", "role_id": workspace.Roles[1].ID, "revision": 2, "mcp_connections": []any{map[string]any{"id": "approved", "revision": 4}}}
			case "tool-override":
				args["project_id"] = uuid.NewString()
			case "automation":
				runner.isolatedAutomation = true
			case "expired":
				meta.ChannelID = "local-ui"
				meta.LocalEntry = &session.LocalEntryLease{Current: func() bool { return false }}
			case "archived":
				if _, err := store.Apply(ctx, owner, project, "archive", "", projects.Change{RequestID: uuid.NewString(), Revision: 2}); err != nil {
					t.Fatal(err)
				}
			}
			snapshot, err := runner.freezePermissionSnapshot(buildPermissionSnapshot(permission, filterToolsByNames(builtInToolDefinitions(), []string{tool}), nil))
			if err != nil {
				t.Fatal(err)
			}
			ctx = contextWithToolAuthorizationSnapshot(ctx, snapshot)
			ctx = contextWithFloretToolExecutionAuthorization(ctx, "call", tool, effect, snapshot, ApprovalDecisionAllow, true, nil)
			if _, err := runner.executeProjectTool(ctx, "call", tool, args); (err == nil) != (scenario == "allowed") {
				t.Fatalf("unexpected authorization: %v", err)
			}
		})
	}
	decisions, err := store.Decisions(t.Context(), owner, project, 20, 0)
	if err != nil || len(decisions) != 1 {
		t.Fatal(decisions, err)
	}
}

func TestProjectManagerChannelSetupAndRouting(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	store, err := projects.Open(filepath.Join(root, "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	runner := newRun(runOptions{WorkingDir: root, ProjectDir: root, ThreadID: "manager", AgentHomeDir: root})
	runner.sessionMeta = meta
	runner.host.workerAgents = newWorkerAgentManager(ctx, nil)
	runner.host.workerAgents.store = store
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Atlas"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, project, "roles", "", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "Reviewer", Soul: "Review requests"}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	setup := map[string]any{"action": "prepare_channel", "request_id": "draft", "platform": "github", "target": "floegence/redeven", "senders": []string{"reader"}}
	if _, err := runner.manageProject(ctx, owner, project, setup); err != nil {
		t.Fatal(err)
	}
	links, err := store.ChannelLinks(ctx, owner, project)
	if err != nil || len(links) != 1 || links[0].Role != workspace.Roles[0].ID || links[0].Account != "" {
		t.Fatal("manager was not selected for the draft", err)
	}
	link := links[0]
	route := map[string]any{"action": "route_channel", "request_id": "route", "channel_id": link.ID, "revision": 1, "role_id": workspace.Roles[1].ID}
	if _, err = runner.manageProject(ctx, owner, project, route); err == nil {
		t.Fatal("activated a draft without user approval")
	}
	link.Label, link.Source, link.Users = "@reader", "1234", []string{"5678"}
	if err = store.ConnectChannel(ctx, link, []byte("fixture-key"), func() bool { return true }); err != nil {
		t.Fatal(err)
	}
	if _, err = runner.manageProject(ctx, owner, project, route); err == nil {
		t.Fatal("rerouted with stale revision")
	}
	route["revision"] = 2
	if _, err = runner.manageProject(ctx, owner, project, route); err != nil {
		t.Fatal(err)
	}
	result, err := runner.inspectProject(ctx, owner, project, map[string]any{"view": "channels"})
	data, encodeErr := json.Marshal(result)
	if err != nil || encodeErr != nil || !strings.Contains(string(data), workspace.Roles[1].ID) || strings.Contains(string(data), "fixture-key") || strings.Contains(string(data), `"5678"`) {
		t.Fatal("unexpected model-facing channel projection", err, encodeErr)
	}
}

func TestProjectManagerTeamAssetsAndAutomation(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	store, err := projects.Open(filepath.Join(root, "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	flows, err := automation.Open(filepath.Join(root, "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer flows.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	runner := newRun(runOptions{WorkingDir: root, ProjectDir: root, ThreadID: "manager", AgentHomeDir: root})
	runner.sessionMeta = meta
	runner.host.workerAgents = newWorkerAgentManager(ctx, nil)
	runner.host.workerAgents.store = store
	runner.host.automation = flows
	runner.host.projectResources = func(context.Context) ([]ProjectResource, error) {
		return []ProjectResource{{Owner: "managed_web_service", ID: "service", Name: "Preview"}}, nil
	}
	runner.host.projectCatalog = func(_ *session.Meta, group string) ([]projectCapability, error) {
		return map[string][]projectCapability{"skills": {{ID: "user:/audit"}}, "mcp_connections": {{ID: "docs", Revision: 3}}, "agent_plugins": {{ID: "review", Revision: 5}}, "worker_agents": {{ID: "codex"}, {ID: projects.NativeWorker}}}[group], nil
	}
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Atlas"})
	if err != nil {
		t.Fatal(err)
	}
	get := func() projects.Workspace {
		t.Helper()
		ws, err := store.Workspace(ctx, owner, project)
		if err != nil {
			t.Fatal(err)
		}
		return ws
	}
	manage := func(action string, args map[string]any) {
		t.Helper()
		previous := get().Project.Revision
		args["action"], args["revision"], args["request_id"] = action, previous, uuid.NewString()
		if _, err := runner.manageProject(ctx, owner, project, args); err != nil {
			t.Fatal(action, err)
		}
		if get().Project.Revision != previous+1 {
			t.Fatal("unexpected revision", action)
		}
	}
	manage("create_role", map[string]any{"name": "Review", "soul": "Validate evidence", "avatar": "iris", "skills": []string{"user:/audit"}, "mcp_connections": []projects.MCPConnectionRef{{ID: "docs", Revision: 3}}, "agent_plugins": []projects.AgentPluginRef{{ID: "review", Revision: 5}}, "worker_agents": []string{"codex"}})
	role := get().Roles[1]
	manage("update_role", map[string]any{"role_id": role.ID, "name": "QA", "disabled": true})
	current := get().Roles[1]
	if current.Name != "QA" || !current.Disabled || current.Soul != role.Soul || current.Version != 2 || current.Avatar != "iris" || len(current.WorkerAgents) != 1 || len(current.MCPConnections) != 1 || len(current.AgentPlugins) != 1 || len(current.Skills) != 1 {
		t.Fatal(current)
	}
	manage("update_role", map[string]any{"role_id": role.ID, "disabled": false, "worker_agents": []string{}})
	current = get().Roles[1]
	if current.Disabled || len(current.WorkerAgents) != 0 {
		t.Fatal(current)
	}
	if _, err := runner.manageProject(ctx, owner, project, map[string]any{
		"action": "update_role", "request_id": uuid.NewString(), "revision": get().Project.Revision,
		"role_id": role.ID, "worker_agents": []string{projects.NativeWorker},
	}); !errors.Is(err, ErrProjectThreadScope) {
		t.Fatalf("manager must not restore revoked Redi access: %v", err)
	}
	if _, err := runner.manageProject(ctx, owner, project, map[string]any{"action": "add_document", "request_id": "document", "name": "Checklist", "text": "Test the mobile client.", "revision": get().Project.Revision}); err == nil {
		t.Fatal("role authored a document")
	}
	manage("add_link", map[string]any{"name": "Docs", "url": "https://example.com/docs"})
	manage("link_app", map[string]any{"plugin_instance_id": "metrics"})
	manage("link_resource", map[string]any{"resource_id": "service", "resource_owner": "managed_web_service"})
	if ws := get(); len(ws.Materials) != 1 || len(ws.Resources) != 1 || len(ws.Apps) != 1 {
		t.Fatal(ws)
	}
	if _, err := runner.manageProject(ctx, owner, project, map[string]any{"action": "link_resource", "request_id": "missing", "revision": get().Project.Revision, "resource_id": "absent", "resource_owner": "managed_web_service"}); err == nil {
		t.Fatal("linked unknown resource")
	}
	manage("unlink_resource", map[string]any{"resource_id": "service", "resource_owner": "managed_web_service"})
	manage("unlink_app", map[string]any{"plugin_instance_id": "metrics"})
	if ws := get(); len(ws.Resources) != 0 || len(ws.Apps) != 0 {
		t.Fatal(ws)
	}
	key, definition, err := roleAutomationDefinition(map[string]any{"request_id": "daily-quality", "title": "Review", "goal": "Review quality", "steps": []any{map[string]any{"title": "Check", "instruction": "Inspect the checklist."}}}, "openai/model")
	if err != nil {
		t.Fatal(err)
	}
	flowOwner := projectFlowOwner(owner, project)
	flow, err := flows.Create(ctx, flowOwner, key, definition)
	if err != nil {
		t.Fatal(err)
	}
	other := projectFlowOwner(owner, uuid.NewString())
	foreign, err := flows.Create(ctx, other, "foreign", definition)
	if err != nil {
		t.Fatal(err)
	}
	view, err := runner.inspectProject(ctx, owner, project, map[string]any{"view": "automations"})
	body, _ := json.Marshal(view)
	if err != nil || strings.Contains(string(body), foreign.ID) || !strings.Contains(string(body), flow.ID) {
		t.Fatal(string(body), err)
	}
	archive := func(id string) error {
		_, err := runner.manageProject(ctx, owner, project, map[string]any{"action": "archive_automation", "request_id": "archive", "workflow_id": id, "revision": flow.Revision})
		return err
	}
	if archive(foreign.ID) == nil || archive(flow.ID) != nil {
		t.Fatal("unexpected automation access")
	}
	if saved, err := flows.Get(ctx, flowOwner, flow.ID); err != nil || !saved.Archived {
		t.Fatal(saved, err)
	}
}
