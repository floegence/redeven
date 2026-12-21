package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/projects"
	"github.com/google/uuid"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestProjectRoleCreatesAutomationAtFlowerProvider(t *testing.T) {
	for _, cadence := range []string{"daily", "weekly"} {
		t.Run(cadence, func(t *testing.T) { exerciseProjectRoleAutomation(t, cadence) })
	}
}

func exerciseProjectRoleAutomation(t *testing.T, cadence string) {
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		tools, _ := json.Marshal(body["tools"])
		if strings.Contains(string(tools), `"name":"project_automation_create"`) {
			if calls.Add(1) == 1 {
				timing := `"daily":{"hour":9,"minute":15,"timezone":"America/Los_Angeles"}`
				if cadence == "weekly" {
					timing = `"weekly":{"weekday":1,"hour":9,"minute":15,"timezone":"America/Los_Angeles"}`
				}
				if !strings.Contains(string(tools), `"weekday"`) {
					t.Error("missing weekday contract")
				}
				writeEncodingIntegrationCall(w, "project_automation_create", "draft", `{"request_id":"quality-check","title":"Quality gate","goal":"Check release readiness","steps":[{"title":"Review","instruction":"Summarize release evidence."},{"title":"Decide","instruction":"List blockers."}],`+timing+`}`)
				return
			}
			outputs := collectOpenAIFunctionOutputs(body["input"])
			if len(outputs) != 1 || !strings.Contains(outputs[0].Output, "workflow_id") {
				t.Errorf("missing role draft receipt: %+v", outputs)
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Fixture complete.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	opts.ProjectThreads = projectThreadDirectoryTestAdapter{store: store}
	opts.Automation, err = automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer opts.Automation.Close()
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Fixture"})
	if err != nil {
		t.Fatal(err)
	}
	ctx := WithProjectScope(t.Context(), project, owner)
	if _, err := store.Apply(ctx, owner, project, "roles", "", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "Reviewer", Soul: "Review release quality."}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil || len(workspace.Roles) != 2 {
		t.Fatal(workspace, err)
	}
	role := workspace.Roles[1].ID
	request := uuid.NewString()
	digest := sha256.Sum256([]byte(request))
	thread, err := svc.CreateThreadWithOptions(WithProjectThreadCreation(ctx, project, role, 1, request, digest[:]), meta, CreateThreadRequest{ClientRequestID: request, Title: "Fixture", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess})
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.OpenWorkItem(ctx, owner, project, role, thread.ThreadID, "", "Release quality", "Review the draft")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := runTypedTurnForTest(t, ctx, svc, meta, uuid.NewString(), RunStartRequest{ThreadID: thread.ThreadID, Input: RunInput{Text: "Create a " + cadence + " quality check draft."}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess}}); err != nil {
		t.Fatal(err)
	}
	flows, err := opts.Automation.ListOverview(ctx, automation.Owner{User: owner.User, Environment: owner.Environment, Namespace: owner.Namespace, ProjectID: project})
	if err != nil || len(flows) != 1 || calls.Load() != 2 {
		t.Fatal(calls.Load(), flows, err)
	}
	flow := flows[0]
	if actual := flow.Definition.Nodes[0].Trigger.Cadence; actual.Kind != cadence || cadence == "weekly" && actual.Weekday != 1 {
		t.Fatal(actual)
	}
	if flow.RoleOrigin == nil || flow.RoleOrigin.WorkItemID != "" || flow.RoleOrigin.ThreadID != thread.ThreadID || flow.RoleOrigin.RoleID != role || flow.RoleOrigin.RoleVersion != 1 || flow.PublishedVersion != 0 || len(flow.TriggerStates) != 0 || len(flow.Definition.Nodes) != 3 || flow.Definition.Nodes[0].Trigger.Cadence.Minute != 15 || flow.Definition.Nodes[2].DependsOn[0] != "step_1" {
		t.Fatalf("unexpected role draft: %+v", flow)
	}
}

func TestProjectRoleAutomationRejectsInvalidOrPrivilegedInput(t *testing.T) {
	args := map[string]any{"request_id": "check", "title": "Gate", "goal": "Review release", "steps": []any{map[string]any{"title": "Review", "instruction": "Check evidence"}}}
	if _, draft, err := roleAutomationDefinition(args, "openai/model"); err != nil || draft.Nodes[0].Trigger.Mode != "manual" {
		t.Fatal(draft, err)
	}
	args["weekly"] = map[string]any{"weekday": 1, "hour": 9, "minute": 0, "timezone": "Asia/Shanghai"}
	if _, draft, err := roleAutomationDefinition(args, "openai/model"); err != nil || draft.Nodes[0].Trigger.Cadence.Kind != "weekly" || draft.Nodes[0].Trigger.Cadence.Weekday != 1 {
		t.Fatal(draft, err)
	}
	args["daily"] = map[string]any{"hour": 9, "minute": 0, "timezone": "UTC"}
	if _, _, err := roleAutomationDefinition(args, "openai/model"); err == nil {
		t.Fatal("two schedules accepted")
	}
	delete(args, "weekly")
	delete(args, "daily")
	for field, value := range map[string]any{"role_id": "other", "project_id": "other", "grant": true, "daily": map[string]any{"hour": 30, "minute": 1, "timezone": "UTC"}, "enable": true} {
		args[field] = value
		if _, _, err := roleAutomationDefinition(args, "openai/model"); err == nil {
			t.Fatal("accepted", field)
		}
		delete(args, field)
	}
}

func TestWorkerRejectsImplicitExtensionGrants(t *testing.T) {
	for _, args := range []map[string]any{
		{"use_extensions": true}, {"extensions": []string{""}}, {"extensions": []string{"same", "same"}},
	} {
		if _, err := workerInputs(args); err == nil {
			t.Fatalf("accepted %v", args)
		}
	}
}

func TestProjectRoleExtensionsAtFlowerProvider(t *testing.T) {
	t.Run("role", func(t *testing.T) { exerciseProjectExtensions(t, false) })
	t.Run("project", func(t *testing.T) { exerciseProjectExtensions(t, true) })
}

func exerciseProjectExtensions(t *testing.T, shared bool) {
	var mcpCalls, selectedCalls, emptyCalls atomic.Int32
	var source, resource, itemID atomic.Value
	var dispatched, read, acked atomic.Bool
	reviewed := make(chan struct{}, 1)
	cleared := make(chan struct{}, 1)
	pattern := regexp.MustCompile("worker_[0-9a-f-]{36}")
	upstream := mcp.NewServer(&mcp.Implementation{Name: "role-fixture", Version: "1"}, nil)
	mcp.AddTool(upstream, &mcp.Tool{Name: "lookup", Description: "Look up fixture data"}, func(context.Context, *mcp.CallToolRequest, struct{}) (*mcp.CallToolResult, any, error) {
		mcpCalls.Add(1)
		return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: "ROLE_MCP_RESULT"}}}, nil, nil
	})
	mcpHTTP := httptest.NewServer(mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return upstream }, &mcp.StreamableHTTPOptions{Stateless: true}))
	defer mcpHTTP.Close()
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		input, _ := json.Marshal(body["input"])
		text := string(input) + anyToString(body["instructions"])
		var mcpTools []string
		var selectedMCP string
		for _, raw := range toAnySlice(body["tools"]) {
			tool, _ := raw.(map[string]any)
			if name := anyToString(tool["name"]); strings.HasPrefix(name, "mcp_") {
				mcpTools = append(mcpTools, name)
				if strings.Contains(anyToString(tool["description"]), "Selected / lookup") {
					selectedMCP = name
				}
			}
		}
		if len(toAnySlice(body["tools"])) != 0 {
			switch {
			case strings.Contains(text, "WORKER_ONLY_TASK") && !strings.Contains(text, "ROLE_SELECTED_PROFILE"):
				if strings.Contains(text, "UNRELATED_RESOURCE") || strings.Contains(text, "PRIVATE_CHAT") || shared && (!strings.Contains(text, "READ_THE_QUEUE") || !strings.Contains(text, "PRIVATE_EDITION") || !strings.Contains(text, source.Load().(projects.Material).Digest)) {
					t.Error("wrong Worker inputs")
				}
				if !strings.Contains(text, "ROLE_SELECTED_SKILL") || !strings.Contains(text, "review-tools@") || len(mcpTools) != 1 || selectedMCP == "" {
					t.Errorf("unexpected skill %v plugin %v MCP %v selected %v", strings.Contains(text, "ROLE_SELECTED_SKILL"), strings.Contains(text, "review-tools@"), mcpTools, selectedMCP)
					break
				}
				switch selectedCalls.Add(1) {
				case 1:
					writeEncodingIntegrationCall(w, selectedMCP, "lookup", `{}`)
					return
				case 2:
					writeEncodingIntegrationCall(w, "skill_use", "read", `{"name":"complete-context"}`)
					return
				case 3:
					outputs := collectOpenAIFunctionOutputs(body["input"])
					if len(outputs) != 2 || !strings.Contains(outputs[0].Output, "ROLE_MCP_RESULT") || !strings.Contains(outputs[1].Output, "ROLE_SKILL_BODY") {
						t.Errorf("selected MCP and skill results did not reach Worker: %+v", outputs)
					}
					writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "worker", "WORKER_RECEIPT")
					return
				}
			case strings.Contains(text, "ROLE_SELECTED_PROFILE"):
				tools, _ := json.Marshal(body["tools"])
				if len(mcpTools) != 0 || strings.Contains(text, "PRIVATE_EDITION") || strings.Contains(text, "ROLE_SELECTED_SKILL") || strings.Contains(text, "READ_THE_QUEUE") || strings.Contains(text, "ROLE_MCP_RESULT") {
					t.Error("source or extension leaked into coordinator")
				}
				for _, forbidden := range []string{"project_manage", "skill_use", "file_read", "terminal_exec", "web_fetch", "web_search", "subagent_manage", "goal_manage"} {
					if strings.Contains(string(tools), `"name":"`+forbidden+`"`) {
						t.Errorf("unexpected coordinator tool %s", forbidden)
					}
				}
				outputs := collectOpenAIFunctionOutputs(body["input"])
				if shared && len(outputs) == 0 {
					writeEncodingIntegrationCall(w, "capability_lookup", "guides", `{"offset":0,"view":"infrastructure"}`)
					return
				}
				if shared && len(outputs) == 1 {
					if !strings.Contains(outputs[0].Output, resource.Load().(string)) {
						t.Error("missing infrastructure metadata")
					}
					writeEncodingIntegrationCall(w, "capability_lookup", "list", `{"offset":0,"view":"materials"}`)
					return
				}
				if !dispatched.Load() && !strings.Contains(text, "mcp:") {
					if strings.Contains(text, "skill:") || strings.Contains(text, "Unrelated") {
						t.Error("catalog expanded before lookup")
					}
					if len(outputs) > 2 {
						t.Errorf("extension lookup unavailable: %v", outputs)
						writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "failed", "Lookup unavailable.")
						return
					}
					writeEncodingIntegrationCall(w, "capability_lookup", "extensions", `{"view":"extensions"}`)
					return
				}
				if dispatched.CompareAndSwap(false, true) {
					keys := regexp.MustCompile("(?:skill|mcp):[a-f0-9]{64}").FindAllString(text, -1)
					unselected := regexp.MustCompile(`(mcp:[a-f0-9]{64})[^}]*Unrelated`).FindStringSubmatch(text)
					if len(unselected) != 2 || !slices.Contains(keys, unselected[1]) {
						t.Error("missing unselected grant")
					} else {
						keys = slices.DeleteFunc(keys, func(key string) bool { return key == unselected[1] })
					}
					if len(keys) < 3 {
						t.Errorf("missing Worker manifest %v", keys)
					}
					args := map[string]any{"work_item_id": itemID.Load(), "task": "WORKER_ONLY_TASK", "extensions": keys}
					if shared {
						item := source.Load().(projects.Material)
						if !strings.Contains(text, item.ID) || !strings.Contains(text, item.Digest) {
							t.Error("missing metadata")
						}
						args["materials"] = []any{map[string]any{"id": item.ID, "sha256": item.Digest}}
						args["resource_ids"] = []string{resource.Load().(string)}
					}
					encoded, _ := json.Marshal(args)
					writeEncodingIntegrationCall(w, "worker_continue", "dispatch", string(encoded))
					return
				}
				if id := pattern.FindString(text); id != "" && strings.Contains(string(tools), `"name":"worker_result"`) {
					if read.CompareAndSwap(false, true) {
						writeEncodingIntegrationCall(w, "worker_result", "fetch", fmt.Sprintf(`{"work_id":%q}`, id))
						return
					}
					if acked.CompareAndSwap(false, true) {
						if !strings.Contains(text, "WORKER_RECEIPT") {
							t.Errorf("missing Worker receipt: %v", outputs)
						}
						if !strings.Contains(text, "acknowledged") {
							t.Error("missing automatic receipt")
						}
					}
					select {
					case reviewed <- struct{}{}:
					default:
					}
				} else if len(outputs) > 0 && !strings.Contains(text, "worker_") {
					t.Errorf("missing admission: %v", outputs)
				}
			case strings.Contains(text, "ROLE_EMPTY_PROFILE"):
				if emptyCalls.Add(1) == 1 {
					cleared <- struct{}{}
				}
				if strings.Contains(text, "ROLE_SELECTED_SKILL") || strings.Contains(text, "review-tools@") || len(mcpTools) != 0 {
					t.Errorf("cleared role inherited Environment extensions: %v", mcpTools)
				}
			}
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Fixture complete.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	skillPath := writeSkillReadFixture(t, opts.StateDir, "ROLE_SELECTED_SKILL", "ROLE_SKILL_BODY")
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	opts.ProjectThreads = projectThreadDirectoryTestAdapter{store: store}
	opts.ProjectWorkers = store
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Fixture"})
	if err != nil {
		t.Fatal(err)
	}
	ctx := WithProjectScope(t.Context(), project, owner)
	selected, err := svc.SaveMCPServer(ctx, MCPServerInput{ID: "selected", Name: "Selected", Transport: "http", URL: mcpHTTP.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	otherServers, err := svc.SaveMCPServer(ctx, MCPServerInput{ID: "unrelated", Name: "Unrelated", Transport: "http", URL: mcpHTTP.URL, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	plugin := pluginFixture(t, svc.agentPlugins, map[string]any{})
	selection := projects.Change{Skills: []string{skillID("user", skillPath)}, MCPConnections: []projects.MCPConnectionRef{{ID: "selected", Revision: selected.Servers[0].Revision}}, AgentPlugins: []projects.AgentPluginRef{{ID: plugin.ID, Revision: plugin.Revision}}}
	for _, server := range otherServers.Servers {
		if server.ID == "unrelated" {
			selection.MCPConnections = append(selection.MCPConnections, projects.MCPConnectionRef{ID: server.ID, Revision: server.Revision})
		}
	}
	member := selection
	if shared {
		member = projects.Change{}
	}
	member.WorkerAgents = []string{projects.NativeWorker}
	member.RequestID, member.Revision, member.Name, member.Soul = uuid.NewString(), 1, "Reviewer", "ROLE_SELECTED_PROFILE"
	if _, err := store.Apply(ctx, owner, project, "roles", "", member); err != nil {
		t.Fatal(err)
	}
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil || len(ws.Roles) != 2 {
		t.Fatal(ws, err)
	}
	role := ws.Roles[1].ID
	create := func(version int64) string {
		t.Helper()
		request := uuid.NewString()
		digest := sha256.Sum256([]byte(request))
		thread, err := svc.CreateThreadWithOptions(WithProjectThreadCreation(ctx, project, role, version, request, digest[:]), meta, CreateThreadRequest{ClientRequestID: request, Title: "Fixture", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess})
		if err != nil {
			t.Fatal(err)
		}
		return thread.ThreadID
	}
	pinned := create(1)
	var revision int64 = 2
	expectedCalls := int32(3)
	if shared {

		if _, err := store.Apply(ctx, owner, project, "materials", "", projects.Change{RequestID: uuid.NewString(), Revision: revision, Name: "Entries", Material: &projects.MaterialInput{Kind: "document", Text: "PRIVATE_EDITION"}}); err != nil {
			t.Fatal(err)
		}
		revision++
		workspace, err := store.Workspace(ctx, owner, project)
		if err != nil || len(workspace.Materials) != 1 {
			t.Fatal(err)
		}
		source.Store(workspace.Materials[0])
		other, err := store.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Other"})
		if err != nil {
			t.Fatal(err)
		}
		if _, err = store.Apply(ctx, owner, other, "cloud", "", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "Hidden", Cloud: &projects.CloudInput{Kind: "other", Guide: "UNRELATED_RESOURCE"}}); err != nil {
			t.Fatal(err)
		}
		if _, err = store.Apply(ctx, owner, project, "cloud", "", projects.Change{RequestID: uuid.NewString(), Revision: revision, Name: "Queue", Cloud: &projects.CloudInput{Kind: "other", Guide: "READ_THE_QUEUE"}}); err != nil {
			t.Fatal(err)
		}
		revision++
		guides, err := store.ResourceGuides(ctx, owner, project, 0)
		if err != nil || len(guides) != 1 {
			t.Fatal(guides, err)
		}
		resource.Store(guides[0].ID)
		selection.Revision, selection.RequestID = revision, uuid.NewString()
		if _, err = store.Apply(ctx, owner, project, "extensions", "", selection); err != nil {
			t.Fatal(err)
		}
		revision++
	}
	item, err := store.OpenWorkItem(ctx, owner, project, role, pinned, "", "Check sources", "Show evidence")
	if err != nil {
		t.Fatal(err)
	}
	itemID.Store(item)
	for step := range 2 {
		thread := pinned
		if step == 1 {
			latest, err := store.Workspace(ctx, owner, project)
			if err != nil {
				t.Fatal(err)
			}
			revision = latest.Project.Revision
			if _, err := store.Apply(ctx, owner, project, "roles", role, projects.Change{RequestID: uuid.NewString(), Revision: revision, Name: "Reviewer", Soul: "ROLE_EMPTY_PROFILE", Skills: []string{}, MCPConnections: []projects.MCPConnectionRef{}, AgentPlugins: []projects.AgentPluginRef{}}); err != nil {
				t.Fatal(err)
			}
			thread = create(2)
		}
		if shared && thread != pinned {
			if _, err := store.Apply(ctx, owner, project, "extensions", "", projects.Change{RequestID: uuid.NewString(), Revision: revision + 1, Skills: []string{}, MCPConnections: []projects.MCPConnectionRef{}, AgentPlugins: []projects.AgentPluginRef{}}); err != nil {
				t.Fatal(err)
			}
		}
		if step == 1 {
			binding, found, err := store.Thread(ctx, owner, pinned)
			if err != nil || !found || len(binding.RoleMCP)+len(binding.RoleSkills)+len(binding.RolePlugins) != 0 {
				t.Fatal("revoked grant in old conversation", err)
			}
		}
		if _, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: thread, ClientRequestID: uuid.NewString(), Input: RunInput{Text: "Inspect the fixture. PRIVATE_CHAT"}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess}}); err != nil {
			t.Fatal(err)
		}
		event := reviewed
		if thread != pinned {
			event = cleared
		}
		select {
		case <-event:
		case <-time.After(45 * time.Second):
			t.Fatalf("no provider receipt at step %d: calls=%d, read=%v, acknowledged=%v", step, selectedCalls.Load(), read.Load(), acked.Load())
		}
		if thread == pinned {
			record, err := store.ThreadWorkItem(ctx, owner, project, role, pinned)
			if err != nil || !record.WorkerReviewed {
				history, _ := store.WorkerAttempts(ctx, owner, project, item)
				t.Fatalf("no report: %+v %+v %v selectedCalls=%d", record, history, err, selectedCalls.Load())
			}
		}
	}
	if mcpCalls.Load() != 1 || selectedCalls.Load() != expectedCalls || emptyCalls.Load() != 1 {
		t.Fatalf("MCP calls=%d selected role requests=%d cleared role requests=%d", mcpCalls.Load(), selectedCalls.Load(), emptyCalls.Load())
	}
}
