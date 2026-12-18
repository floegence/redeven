package appserver

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/automation/schedule"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestAutomationBlankWorkflowWireContract(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	server := &Server{automation: store, resolveSessionMeta: func(id string) (*session.Meta, bool) {
		return &session.Meta{ChannelID: id, EndpointID: "env", UserPublicID: "user", CanRead: true, CanWrite: true, CanExecute: true}, true
	}}
	call := func(method, path, body string) json.RawMessage {
		t.Helper()
		request := httptest.NewRequest(method, automationAPI+path, strings.NewReader(body))
		request.Header.Set("Origin", envOriginWithChannel("automation-channel"))
		response := httptest.NewRecorder()
		if !server.handleAutomationAPI(response, request) || response.Code != 200 {
			t.Fatal(response.Code, response.Body.String())
		}
		var envelope struct{ Data json.RawMessage }
		if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}
		return envelope.Data
	}
	type wireWorkflow struct {
		ID         string
		Definition struct{ Nodes json.RawMessage }
	}
	check := func(raw json.RawMessage) wireWorkflow {
		t.Helper()
		var value wireWorkflow
		if err := json.Unmarshal(raw, &value); err != nil || string(value.Definition.Nodes) != "[]" {
			t.Fatalf("blank workflow must expose nodes: []: %s (%v)", raw, err)
		}
		return value
	}
	created := check(call("POST", "/workflows", `{"request_id":"blank","definition":{"format":2,"title":"Blank","goal":"Design with Redi","nodes":null,"max_concurrent":1,"timeout_seconds":60}}`))
	check(call("GET", "/workflows/"+created.ID, ""))
	check(call("POST", "/workflows/"+created.ID+"/save", `{"revision":1,"definition":{"format":2,"title":"Edited blank","goal":"Retain the canvas","max_concurrent":1,"timeout_seconds":60}}`))
	var list []json.RawMessage
	if err := json.Unmarshal(call("GET", "/workflows", ""), &list); err != nil || len(list) != 1 {
		t.Fatal(list, err)
	}
	check(list[0])
}

func automationPublishingSession(t *testing.T) (string, session.Meta) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config.json")
	if err := config.Save(path, &config.Config{LocalEnvironmentPublicID: "runtime_fixture"}); err != nil {
		t.Fatal(err)
	}
	meta := *LocalEnvSessionMeta(path)
	meta.LocalHostAccess = "verified"
	meta.CanRead, meta.CanWrite, meta.CanExecute = true, true, true
	return path, meta
}

func TestAutomationRoutesBindOwnerAndExplicitGrant(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	configPath, meta := automationPublishingSession(t)
	owner, err := automation.OwnerFromSession(&meta)
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{configPath: configPath, automation: store, resolveSessionMeta: func(id string) (*session.Meta, bool) {
		copy := meta
		copy.ChannelID = id
		return &copy, id == "automation-channel"
	}}
	server.automationSchedules = &automation.Schedules{Store: store, Authorize: func(ctx context.Context, o automation.Owner, r automation.Run) error {
		g, err := store.GrantVersion(ctx, o, r.WorkflowID, r.DefinitionVersion)
		if err != nil || !g.Enabled {
			return automation.ErrUnauthorized
		}
		return nil
	}}
	call := func(method, path string, body any) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		request := httptest.NewRequest(method, automationAPI+path, strings.NewReader(string(raw)))
		request.Header.Set("Origin", envOriginWithChannel("automation-channel"))
		response := httptest.NewRecorder()
		if !server.handleAutomationAPI(response, request) {
			t.Fatal("route missing")
		}
		return response
	}
	definition := automation.Definition{Format: automation.FlowFormat, Title: "Control flow", Goal: "Create a scheduled run", Nodes: []automation.Node{{ID: "start", Title: "Schedule", Kind: "trigger", Trigger: &automation.Trigger{Mode: "schedule", Cadence: &schedule.Cadence{Kind: "interval", IntervalMS: 3600000}, Overlap: "skip", Capacity: 1, QueueLimit: 1}}}, MaxConcurrent: 1, TimeoutSeconds: 30}
	response := call("POST", "/workflows", map[string]any{"request_id": "create", "definition": definition})
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	var env struct {
		Data automation.Workflow `json:"data"`
	}
	if err = json.Unmarshal(response.Body.Bytes(), &env); err != nil {
		t.Fatal(err)
	}
	flow := env.Data
	if _, err := store.Grant(t.Context(), owner, flow.ID); err == nil {
		t.Fatal("draft granted execution")
	}
	meta.CanWrite = false
	if got := call("POST", "/workflows/"+flow.ID+"/publish", map[string]any{}); got.Code != 403 {
		t.Fatal(got.Code)
	}
	meta.CanWrite = true
	req := map[string]any{"revision": flow.Revision, "tools": []string{}, "expires_at": time.Now().Add(time.Hour)}
	response = call("POST", "/workflows/"+flow.ID+"/publish", req)
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	if got := call("POST", "/workflows/"+flow.ID+"/publish", req); got.Code != 409 {
		t.Fatal("stale publish accepted", got.Code)
	}
	meta.CanWrite = false
	for _, path := range []string{"/versions", "/versions/1", "/versions?before=1"} {
		if got := call("GET", "/workflows/"+flow.ID+path, nil); got.Code != 200 {
			t.Fatal(path, got.Code, got.Body.String())
		}
	}
	for _, query := range []string{"?before=0", "?before=-1", "?before=abc", "?before=1&before=2", "?owner=foreign"} {
		if got := call("GET", "/workflows/"+flow.ID+"/versions"+query, nil); got.Code != 400 {
			t.Fatal(query, got.Code)
		}
	}
	if got := call("POST", "/workflows/"+flow.ID+"/restore-version", map[string]any{"request_id": "restore", "version": 1, "expected_revision": 2}); got.Code != 403 {
		t.Fatal("readonly restore", got.Code)
	}
	if got := call("POST", "/workflows/"+flow.ID+"/diff", map[string]any{"before": definition, "after": definition}); got.Code != 200 {
		t.Fatal("readonly comparison", got.Code)
	}
	meta.CanWrite = true
	grant, err := store.Grant(t.Context(), owner, flow.ID)
	if err != nil || grant.Authority.Namespace != meta.NamespacePublicID || grant.Authority.App != meta.FloeApp || grant.Authority.Publisher == nil {
		t.Fatal(grant, err)
	}
	for _, field := range []*string{&meta.UserPublicID, &meta.EndpointID} {
		old := *field
		*field = "foreign"
		if got := call("GET", "/workflows/"+flow.ID+"/versions/1", nil); got.Code != 404 {
			t.Fatal("foreign read", got.Code)
		}
		*field = old
	}
	runRequest := map[string]any{"request_id": "once", "version": 1, "purpose": "test", "scheduled_at": time.Now()}
	response = call("POST", "/workflows/"+flow.ID+"/run", runRequest)
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	originalReceipt := response.Body.String()
	var history struct {
		Data automation.RunHistory `json:"data"`
	}
	response = call("GET", "/workflows/"+flow.ID+"/runs", nil)
	if err := json.Unmarshal(response.Body.Bytes(), &history); err != nil || response.Code != 200 || len(history.Data.Items) != 1 {
		t.Fatal("run history envelope", response.Code, response.Body.String(), err)
	}
	if strings.Contains(response.Body.String(), "attempts") || strings.Contains(response.Body.String(), "contributions") {
		t.Fatal("history includes full instance payload")
	}
	for _, query := range []string{"?owner=foreign", "?before=", "?before=one&before=two", "?before=%xx"} {
		if got := call("GET", "/workflows/"+flow.ID+"/runs"+query, nil); got.Code != 400 {
			t.Fatal("unsupported history query accepted", query, got.Code)
		}
	}
	cursor := history.Data.Items[0].ID
	response = call("GET", "/workflows/"+flow.ID+"/runs?before="+cursor, nil)
	if err := json.Unmarshal(response.Body.Bytes(), &history); err != nil || response.Code != 200 || len(history.Data.Items) != 0 || history.Data.Items == nil {
		t.Fatal("cursor ignored", response.Body.String(), err)
	}
	if got := call("GET", "/workflows/"+flow.ID+"/runs?before=missing", nil); got.Code != 400 {
		t.Fatal("invalid cursor accepted", got.Code)
	}

	cadence := map[string]any{"kind": "interval", "interval_ms": 3600000}
	if got := call("POST", "/workflows/"+flow.ID+"/schedule-preview", map[string]any{"cadence": cadence}); got.Code != 200 {
		t.Fatal(got.Code, got.Body.String())
	}
	if current, err := server.automationSchedules.Get(t.Context(), owner, flow.ID, "start"); err != nil || current != nil {
		t.Fatal("preview created plan", current, err)
	}
	if got := call("POST", "/workflows/"+flow.ID+"/schedule", map[string]any{"trigger_id": "start", "revision": 0, "version": 1, "enabled": true, "cadence": cadence, "overlap": "skip", "missed": "latest", "queue_limit": 1}); got.Code != 200 {
		t.Fatal(got.Code, got.Body.String())
	}
	definition.Goal = "Unpublished changes"
	if got := call("POST", "/workflows/"+flow.ID+"/save", map[string]any{"revision": 2, "definition": definition}); got.Code != 200 {
		t.Fatal(got.Code, got.Body.String())
	}
	if got := call("POST", "/workflows/"+flow.ID+"/schedule-pause", map[string]any{}); got.Code != 200 {
		t.Fatal(got.Code, got.Body.String())
	}
	if paused, err := server.automationSchedules.Get(t.Context(), owner, flow.ID, "start"); err != nil || paused == nil || paused.Enabled || paused.Version != 1 {
		t.Fatal("pause did not retain pinned publication", paused, err)
	}
	if got := call("POST", "/workflows/"+flow.ID+"/revoke", map[string]any{}); got.Code != 200 {
		t.Fatal(got.Code)
	}
	response = call("POST", "/workflows/"+flow.ID+"/run", runRequest)
	if response.Code != 200 || !strings.Contains(response.Body.String(), cursor) || !strings.Contains(originalReceipt, cursor) || !strings.Contains(response.Body.String(), `"status":"canceled"`) {
		t.Fatal("lost admitted receipt after revoke", response.Code, response.Body.String())
	}
	runRequest["purpose"] = "live"
	if got := call("POST", "/workflows/"+flow.ID+"/run", runRequest); got.Code != 409 {
		t.Fatal("mutated receipt accepted", got.Code)
	}
	runRequest["request_id"] = "new-after-revoke"
	if got := call("POST", "/workflows/"+flow.ID+"/run", runRequest); got.Code != 403 {
		t.Fatal("new run after revoke", got.Code)
	}
	if got := call(http.MethodPost, "/workflows", map[string]any{"owner": "spoofed", "request_id": "other", "definition": definition}); got.Code != 400 {
		t.Fatal("spoofed identity accepted", got.Code)
	}
}

func TestAutomationTimerEnableDispatchAndResume(t *testing.T) {
	ctx := t.Context()
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })

	meta := session.Meta{EndpointID: "env", UserPublicID: "user", CanRead: true, CanWrite: true, CanExecute: true}
	owner, err := automation.OwnerFromSession(&meta)
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{automation: store, resolveSessionMeta: func(id string) (*session.Meta, bool) { copy := meta; copy.ChannelID = id; return &copy, true }}
	cadence := schedule.Cadence{Kind: "daily", Timezone: "America/Los_Angeles", Hour: 8}
	trigger := &automation.Trigger{Mode: "schedule", Cadence: &cadence, Overlap: "skip", Capacity: 1, QueueLimit: 1}
	flow, err := store.Create(ctx, owner, "timer", automation.Definition{Format: automation.FlowFormat, Title: "Timer", Goal: "Run daily", MaxConcurrent: 1, TimeoutSeconds: 60, Nodes: []automation.Node{{ID: "start", Kind: "trigger", Title: "Daily", Trigger: trigger}}})
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.Publish(ctx, owner, flow.ID, flow.Revision, automation.Grant{Enabled: true, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: "namespace", App: "app", Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	toggle := func(enabled bool, status int) {
		t.Helper()
		w, err := store.Get(ctx, owner, flow.ID)
		if err != nil {
			t.Fatal(err)
		}
		body, err := json.Marshal(map[string]any{"version": 1, "revision": w.TriggerStates["start"].Revision, "enabled": enabled})
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", automationAPI+"/workflows/"+flow.ID+"/triggers/start/enable", bytes.NewReader(body))
		req.Header.Set("Origin", envOriginWithChannel("automation-channel"))
		res := httptest.NewRecorder()
		if !server.handleAutomationAPI(res, req) || res.Code != status {
			t.Fatal(res.Code, res.Body.String())
		}
		if status == http.StatusOK {
			var response struct{ Data automation.Workflow }
			if err := json.Unmarshal(res.Body.Bytes(), &response); err != nil || response.Data.TriggerStates["start"].Enabled != enabled || response.Data.TriggerStates["start"].Version != 1 || response.Data.TriggerStates["start"].Revision == 0 {
				t.Fatal(res.Body.String(), err)
			}
		}
	}
	adapter := &automation.Schedules{Store: store, Authorize: func(context.Context, automation.Owner, automation.Run) error { return nil }}
	plan := func() *automation.ScheduleView {
		t.Helper()
		v, err := adapter.Get(ctx, owner, flow.ID, "start")
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	toggle(true, http.StatusNotFound) // A missing scheduler cannot activate a timer.
	server.automationSchedules = adapter
	authorize := adapter.Authorize
	adapter.Authorize = nil
	toggle(true, http.StatusForbidden)
	current, err := store.Get(ctx, owner, flow.ID)
	if err != nil || current.TriggerStates["start"].Enabled || plan() != nil {
		t.Fatal("unsuccessful activation changed the timer", current.TriggerStates, err)
	}
	adapter.Authorize = authorize
	for cycle := range 2 {
		toggle(true, http.StatusOK)
		v := plan()
		if v == nil || !v.Enabled || v.NextAt == nil || v.Cadence != cadence || v.Version != 1 {
			t.Fatalf("activation %d: %+v", cycle, v)
		}
		toggle(true, http.StatusOK)
		if repeat := plan(); repeat.Revision != v.Revision || !repeat.NextAt.Equal(*v.NextAt) {
			t.Fatal("repeat enable changed the due occurrence", repeat)
		}
		if err := adapter.Tick(ctx, *v.NextAt, false); err != nil {
			t.Fatal(err)
		}
		claims, err := adapter.Claims(ctx, owner, flow.ID)
		if err != nil || len(claims) != cycle+1 {
			t.Fatal(claims, err)
		}
		var receipt schedule.Claim
		for _, c := range claims {
			if c.PlanRevision == v.Revision {
				receipt = c
			}
		}
		run, err := store.Run(ctx, owner, receipt.Reference)
		if err != nil || run.Source != "schedule" || run.Entry != "start" || run.DefinitionVersion != 1 || !run.ScheduledAt.Equal(*v.NextAt) || run.Status != "ready" {
			t.Fatal(run.ID, run.Source, run.Status, err)
		}
		if _, err = store.UpdateRun(ctx, owner, run.ID, func(r *automation.Run) error { r.Status = "completed"; return nil }); err != nil {
			t.Fatal(err)
		}
		toggle(false, http.StatusOK)
		if paused := plan(); paused.Enabled || paused.NextAt != nil {
			t.Fatal("timer still active", paused)
		}
		if err = adapter.Tick(ctx, v.NextAt.Add(48*time.Hour), false); err != nil {
			t.Fatal(err)
		}
		if got, err := adapter.Claims(ctx, owner, flow.ID); err != nil || len(got) != len(claims) || got[0].Outcome != "completed" {
			t.Fatal(got, err)
		}
	}
}

func TestAutomationGenericRoutesInputsTriggersWaitAndRunFiles(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{EndpointID: "env", UserPublicID: "user", NamespacePublicID: "namespace", FloeApp: "app", CanRead: true, CanWrite: true, CanExecute: true}
	owner, _ := automation.OwnerFromSession(&meta)
	server := &Server{automation: store, resolveSessionMeta: func(id string) (*session.Meta, bool) {
		copy := meta
		copy.ChannelID = id
		return &copy, id == "generic-channel"
	}}
	call := func(method, path string, body any) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(body)
		request := httptest.NewRequest(method, automationAPI+path, strings.NewReader(string(raw)))
		request.Header.Set("Origin", envOriginWithChannel("generic-channel"))
		response := httptest.NewRecorder()
		if !server.handleAutomationAPI(response, request) {
			t.Fatal("route missing")
		}
		return response
	}
	d := automation.Definition{Format: automation.FlowFormat, Title: "Generic", Goal: "Wait for an external event", MaxConcurrent: 1, TimeoutSeconds: 60, InputSchema: json.RawMessage(`{"type":"object","required":["build"],"properties":{"build":{"type":"integer"}},"additionalProperties":false}`), Nodes: []automation.Node{{ID: "event", Kind: "trigger", Title: "Event", Trigger: &automation.Trigger{Mode: "event", Overlap: "queue", Capacity: 1, QueueLimit: 2}}, {ID: "ready", Kind: "wait", Title: "Wait", DependsOn: []string{"event"}, Wait: &automation.Wait{Mode: "approval"}}}}
	w, err := store.Create(t.Context(), owner, "generic", d)
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.Publish(t.Context(), owner, w.ID, w.Revision, automation.Grant{Enabled: true, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: "namespace", App: "app", Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	path := "/workflows/" + w.ID
	request := map[string]any{"request_id": "event-one", "version": 1, "source": "event", "occurred_at": time.Now(), "input": map[string]any{"build": 1}}
	if response := call("POST", path+"/triggers/event/invoke", request); response.Code != 403 {
		t.Fatal("disabled trigger admitted", response.Code, response.Body.String())
	}
	if response := call("POST", path+"/triggers/event/enable", map[string]any{"version": 1, "enabled": true}); response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	response := call("POST", path+"/triggers/event/invoke", request)
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	var envelope struct {
		Data automation.Run `json:"data"`
	}
	if err = json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	r := envelope.Data
	if lookup := call("GET", path+"/requests/event-one", nil); lookup.Code != 200 || lookup.Body.String() != response.Body.String() {
		t.Fatal("lost response not reconciled", lookup.Body.String())
	}
	if resolved := call("POST", path+"/requests/unreceived/resolve", map[string]any{}); resolved.Code != 200 || !strings.Contains(resolved.Body.String(), `"closed":true`) {
		t.Fatal(resolved.Body.String())
	}
	late := map[string]any{"request_id": "unreceived", "entry": "event", "scheduled_at": time.Now(), "version": 1, "purpose": "test", "input": json.RawMessage(`{"build":9007199254740993}`)}
	if got := call("POST", path+"/run", late); got.Code != 409 {
		t.Fatal("late post admitted", got.Body.String())
	}
	late["request_id"] = "precise"
	if got := call("POST", path+"/run", late); got.Code != 200 {
		t.Fatal(got.Body.String())
	}
	if precise, err := store.RunForRequest(t.Context(), owner, "precise"); err != nil || string(precise.Input) != `{"build":9007199254740993}` {
		t.Fatal(string(precise.Input), err)
	}
	if duplicate := call("POST", path+"/triggers/event/invoke", request); duplicate.Body.String() != response.Body.String() {
		t.Fatal("duplicate admission changed receipt")
	}
	request["input"] = map[string]any{"build": 2}
	if response := call("POST", path+"/triggers/event/invoke", request); response.Code != 409 {
		t.Fatal("changed payload admitted", response.Code)
	}
	request["request_id"] = "invalid"
	request["input"] = map[string]any{"build": "wrong"}
	if response := call("POST", path+"/triggers/event/invoke", request); response.Code != 400 {
		t.Fatal("invalid input admitted", response.Code)
	}
	engine := automation.Engine{Store: store, Executor: routeControlExecutor{}}
	for range 3 {
		if err = engine.Step(t.Context(), owner, r.ID); err != nil {
			t.Fatal(err)
		}
	}
	r, err = store.Run(t.Context(), owner, r.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(r.Directory, "outputs", "result.txt"), []byte("real bytes"), 0600); err != nil {
		t.Fatal(err)
	}
	meta.CanWrite = false
	meta.CanExecute = false
	if response := call("POST", "/runs/"+r.ID+"/files", map[string]any{"path": "outputs"}); response.Code != 200 || !strings.Contains(response.Body.String(), "result.txt") {
		t.Fatal(response.Code, response.Body.String())
	}
	if response := call("POST", "/runs/"+r.ID+"/file", map[string]any{"path": "outputs/result.txt"}); response.Code != 200 || response.Body.String() != "real bytes" {
		t.Fatal(response.Code, response.Body.String())
	}
	if response := call("POST", "/runs/"+r.ID+"/file-content", map[string]any{"path": "outputs/result.txt", "offset": 5}); response.Code != 200 || !strings.Contains(response.Body.String(), `"next_offset":10`) || !strings.Contains(response.Body.String(), `"bytes":"Ynl0ZXM="`) {
		t.Fatal(response.Code, response.Body.String())
	}
	for _, input := range []map[string]any{{"path": "../automation.sqlite"}, {"path": "outputs/result.txt", "offset": -1}, {"path": "outputs/result.txt", "offset": 11}} {
		if response := call("POST", "/runs/"+r.ID+"/file-content", input); response.Code == 200 {
			t.Fatal("invalid file read accepted", input)
		}
	}
	if response := call("POST", "/runs/"+r.ID+"/file", map[string]any{"path": "../automation.sqlite"}); response.Code == 200 {
		t.Fatal("path traversal accepted")
	}
	var attempt string
	for _, a := range r.Attempts {
		if a.NodeID == "ready" {
			attempt = a.ID
		}
	}
	if response := call("POST", "/runs/"+r.ID+"/resume", map[string]any{"attempt_id": attempt}); response.Code != 403 {
		t.Fatal("read-only resume admitted")
	}
	meta.CanWrite = true
	meta.CanExecute = true
	if response := call("POST", "/runs/"+r.ID+"/resume", map[string]any{"attempt_id": attempt}); response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	meta.UserPublicID = "foreign"
	if response := call("POST", "/runs/"+r.ID+"/files", map[string]any{"path": "outputs"}); response.Code != 404 {
		t.Fatal("foreign files exposed", response.Code)
	}
}

type routeControlExecutor struct{}

func (routeControlExecutor) Authorize(context.Context, automation.Owner, automation.Run) error {
	return nil
}
func (routeControlExecutor) Start(context.Context, automation.Owner, automation.Run, automation.Attempt) (string, error) {
	return "", automation.ErrInvalid
}
func (routeControlExecutor) Inspect(context.Context, automation.Owner, automation.Run, automation.Attempt) (automation.ExecutionStatus, error) {
	return automation.ExecutionStatus{}, automation.ErrInvalid
}
func (routeControlExecutor) Cancel(context.Context, automation.Owner, automation.Attempt) error {
	return nil
}
func (routeControlExecutor) Tool(context.Context, automation.Owner, automation.Run, automation.Attempt, automation.Node) (json.RawMessage, error) {
	return nil, automation.ErrInvalid
}

func TestAutomationPublishWithInheritedDeepSeekReasoning(t *testing.T) {
	state := t.TempDir()
	store, err := automation.Open(filepath.Join(state, "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	model, ok := config.AIModelCatalogEntry("deepseek", "deepseek-flash")
	if !ok {
		t.Fatal("missing DeepSeek Flash model")
	}
	svc, err := ai.NewService(ai.Options{StateDir: state, AgentHomeDir: state, Automation: store, Config: &config.AIConfig{CurrentModelID: "ds/deepseek-flash", Providers: []config.AIProvider{{ID: "ds", Type: "deepseek", Models: []config.AIProviderModel{model}}}}, ResolveProviderAPIKey: func(string) (string, bool, error) { return "fixture", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	configPath, meta := automationPublishingSession(t)
	owner, _ := automation.OwnerFromSession(&meta)
	definition := automation.Definition{Format: 2, Title: "Delivery", Goal: "Prepare manifest", Model: "ds/deepseek-flash", ReasoningLevel: "high", MaxConcurrent: 1, TimeoutSeconds: 60, Nodes: []automation.Node{{ID: "finish", Kind: "task", Title: "Finalize delivery", Instruction: "Prepare manifest", ReasoningLevel: "medium"}}}
	flow, err := store.Create(t.Context(), owner, "draft", definition)
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{configPath: configPath, automation: store, aiProvider: newStaticAIServiceProvider(svc), resolveSessionMeta: func(id string) (*session.Meta, bool) { value := meta; value.ChannelID = id; return &value, true }}
	call := func(path string, body any, status int) []byte {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		request := httptest.NewRequest(http.MethodPost, automationAPI+"/workflows/"+flow.ID+"/"+path, strings.NewReader(string(raw)))
		request.Header.Set("Origin", envOriginWithChannel("designer"))
		response := httptest.NewRecorder()
		if !server.handleAutomationAPI(response, request) || response.Code != status {
			t.Fatalf("%s: %d %s", path, response.Code, response.Body.String())
		}
		return response.Body.Bytes()
	}
	var issues struct{ Data []automation.ValidationIssue }
	if err := json.Unmarshal(call("validate", map[string]any{"definition": definition}, 200), &issues); err != nil || len(issues.Data) != 1 {
		t.Fatal(issues, err)
	}
	issue := issues.Data[0]
	if strings.Join(issue.NodePath, "/") != "finish" || issue.Code != "unsupported_override" || issue.Value != "medium" {
		t.Fatal(issue)
	}
	grant := map[string]any{"revision": flow.Revision, "tools": []string{}, "expires_at": time.Now().Add(time.Hour)}
	call("publish", grant, 400)
	call("edit", map[string]any{"request_id": "inherit", "expected_revision": flow.Revision, "operations": []any{map[string]any{"op": "remove", "target": map[string]any{"node_path": []string{"finish"}}, "path": "/reasoning_level"}}}, 200)
	definition.Nodes[0].ReasoningLevel = ""
	if err := json.Unmarshal(call("validate", map[string]any{"definition": definition}, 200), &issues); err != nil || len(issues.Data) != 0 {
		t.Fatal(issues, err)
	}
	grant["revision"] = flow.Revision + 1
	call("publish", grant, 200)
	run, err := store.CreateRun(t.Context(), owner, flow.ID, "usage", 1, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	for tail, want := range map[string]int{"runs": 200, "runs?usage=1": 200, "runs?usage=0": 400, "runs?usage=1&usage=1": 400, "versions?usage=1": 400} {
		req := httptest.NewRequest(http.MethodGet, automationAPI+"/workflows/"+flow.ID+"/"+tail, nil)
		req.Header.Set("Origin", envOriginWithChannel("designer"))
		res := httptest.NewRecorder()
		if !server.handleAutomationAPI(res, req) || res.Code != want {
			t.Fatalf("%s: %d %s", tail, res.Code, res.Body)
		}
	}
	for tail, want := range map[string]int{run.ID + "/usage?sort=miss&offset=0": 200, run.ID + "/usage?sort=other": 400, run.ID + "/usage?offset=-1": 400, run.ID + "/usage?thread_id=private": 400, run.ID + "/usage?before=invalid": 400, "other/usage": 404} {
		req := httptest.NewRequest(http.MethodGet, automationAPI+"/runs/"+tail, nil)
		req.Header.Set("Origin", envOriginWithChannel("designer"))
		res := httptest.NewRecorder()
		if !server.handleAutomationAPI(res, req) || res.Code != want || res.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: %d %s", tail, res.Code, res.Body)
		}
		if want == 200 && (!strings.Contains(res.Body.String(), `"input":"0"`) || strings.Contains(res.Body.String(), "manifest")) {
			t.Fatal(res.Body)
		}
	}
}

func TestAutomationDesignerTurnRoutePreservesOwnerAndAdmission(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	state := t.TempDir()
	svc, err := ai.NewService(ai.Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: state, AgentHomeDir: state, Automation: store, Config: &config.AIConfig{CurrentModelID: "openai/test", Providers: []config.AIProvider{{ID: "openai", Type: "openai", BaseURL: "http://127.0.0.1:1/v1", Models: []config.AIProviderModel{{ModelName: "test"}}}}}, ResolveProviderAPIKey: func(string) (string, bool, error) { return "test", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := session.Meta{EndpointID: "env", NamespacePublicID: "namespace", UserPublicID: "owner", CanRead: true, CanWrite: true, CanExecute: true}
	owner, _ := automation.OwnerFromSession(&meta)
	definition := automation.Definition{Format: automation.FlowFormat, Title: "Design", Goal: "Plan work", Model: "openai/test", WorkingDirectory: state, MaxConcurrent: 1, TimeoutSeconds: 60}
	flow, err := store.Create(t.Context(), owner, "designer-route", definition)
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{automation: store, aiProvider: newStaticAIServiceProvider(svc), resolveSessionMeta: func(id string) (*session.Meta, bool) {
		value := meta
		value.ChannelID = id
		if id == "other" {
			value.UserPublicID = "other"
		}
		if id == "readonly" {
			value.CanWrite = false
		}
		return &value, true
	}}
	call := func(channel, body string, headers map[string]string, workflowIDs ...string) *httptest.ResponseRecorder {
		t.Helper()
		workflowID := flow.ID
		if len(workflowIDs) > 0 {
			workflowID = workflowIDs[0]
		}
		request := httptest.NewRequest(http.MethodPost, automationAPI+"/workflows/"+workflowID+"/designer-turns", strings.NewReader(body))
		request.Header.Set("Origin", envOriginWithChannel(channel))
		for key, value := range headers {
			request.Header.Set(key, value)
		}
		response := httptest.NewRecorder()
		if !server.handleAutomationAPI(response, request) {
			t.Fatal("missing designer route")
		}
		return response
	}
	for _, item := range []struct {
		channel, body string
		code          int
	}{
		{"other", `{"create":{"client_request_id":"first"},"input":{"text":"Plan"}}`, 404},
		{"readonly", `{"create":{"client_request_id":"first"},"input":{"text":"Plan"}}`, 403},
		{"owner", `{"thread_id":"other-thread","client_request_id":"first","input":{"text":"Plan"}}`, 400},
		{"owner", `{"create":{"client_request_id":"first"},"staging_scope_id":"untrusted","input":{"text":"Plan"}}`, 400},
		{"owner", `{"unknown":true}`, 400},
	} {
		response := call(item.channel, item.body, nil)
		if response.Code != item.code {
			t.Fatalf("%s: %d %s", item.channel, response.Code, response.Body.String())
		}
	}
	body := `{"create":{"client_request_id":"first","model_id":"openai/test"},"input":{"text":"Plan"}}`
	response := call("owner", body, nil)
	if response.Code != http.StatusAccepted {
		t.Fatalf("admission: %d %s", response.Code, response.Body.String())
	}
	var first struct{ Data ai.SendUserTurnResponse }
	if err := json.Unmarshal(response.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	response = call("owner", body, nil)
	var again struct{ Data ai.SendUserTurnResponse }
	if err := json.Unmarshal(response.Body.Bytes(), &again); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusAccepted || first.Data.ThreadID == "" || first.Data.TurnID != again.Data.TurnID {
		t.Fatalf("retry admission: %d %s", response.Code, response.Body.String())
	}
	projectStore, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer projectStore.Close()
	personal := meta.PersonalOwner()
	projectID, err := projectStore.Apply(t.Context(), personal, "", "create", "", projects.Change{Name: "Designer Project", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	otherProjectID, err := projectStore.Apply(t.Context(), personal, "", "create", "", projects.Change{Name: "Other Project", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	projectOwner := owner
	projectOwner.ProjectID, projectOwner.Namespace = projectID, personal.Namespace
	projectFlow, err := store.Create(t.Context(), projectOwner, "project-designer-route", definition)
	if err != nil {
		t.Fatal(err)
	}
	server.projects = projectStore
	projectBody := `{"create":{"client_request_id":"project-first","model_id":"openai/test"},"input":{"text":"Plan project work"}}`
	if got := call("owner", projectBody, map[string]string{projectScopeHeader: otherProjectID}, projectFlow.ID); got.Code != http.StatusNotFound {
		t.Fatalf("cross-project designer access: %d %s", got.Code, got.Body.String())
	}
	projectResponse := call("owner", projectBody, map[string]string{projectScopeHeader: projectID}, projectFlow.ID)
	if projectResponse.Code != http.StatusAccepted {
		t.Fatalf("project designer admission: %d %s", projectResponse.Code, projectResponse.Body.String())
	}
	var projectAdmission struct {
		Data ai.SendUserTurnResponse `json:"data"`
	}
	if err := json.Unmarshal(projectResponse.Body.Bytes(), &projectAdmission); err != nil {
		t.Fatal(err)
	}
	boundOwner, binding, err := store.AnyThread(t.Context(), projectAdmission.Data.ThreadID)
	if err != nil || boundOwner != projectOwner || binding.WorkflowID != projectFlow.ID {
		t.Fatalf("project designer thread scope: owner=%+v binding=%+v error=%v", boundOwner, binding, err)
	}
}

func TestAutomationGlobalRunsReadOnlyQueryContract(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	server := &Server{automation: store, resolveSessionMeta: func(id string) (*session.Meta, bool) {
		return &session.Meta{ChannelID: id, EndpointID: "env", UserPublicID: "user", CanRead: true}, true
	}}
	for _, tc := range []struct {
		path   string
		status int
	}{
		{"/runs", 200}, {"/runs?status=active&search=report", 200},
		{"/runs?status=completed", 200}, {"/runs?status=invented", 400},
		{"/runs?before=foreign", 400}, {"/runs?status=", 400},
		{"/runs?status=active&status=failed", 400}, {"/runs?owner_user=other", 400},
		{"/runs?before=x&unexpected=y", 400}, {"/runs?search=%zz", 400},
		{"/runs?search=" + strings.Repeat("x", 513), 400},
	} {
		t.Run(tc.path, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, automationAPI+tc.path, nil)
			r.Header.Set("Origin", envOriginWithChannel("automation-channel"))
			w := httptest.NewRecorder()
			if !server.handleAutomationAPI(w, r) || w.Code != tc.status {
				t.Fatal(w.Code, w.Body.String())
			}
			if tc.status == 200 && !strings.Contains(w.Body.String(), `"items":[]`) {
				t.Fatal(w.Body.String())
			}
		})
	}
}

func TestAutomationIncrementalHTTPReceiptReviewAndUndo(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := &session.Meta{EndpointID: "env", UserPublicID: "user", CanRead: true, CanWrite: true, CanExecute: true}
	server := &Server{automation: store, resolveSessionMeta: func(id string) (*session.Meta, bool) { copy := *meta; copy.ChannelID = id; return &copy, true }}
	owner, _ := automation.OwnerFromSession(meta)
	definition := automation.Definition{Format: 2, Title: "Original", Goal: "Retain evidence", MaxConcurrent: 1, TimeoutSeconds: 60, Nodes: []automation.Node{{ID: "task", Kind: "task", Title: "Task", Instruction: "Observe"}}}
	flow, err := store.Create(t.Context(), owner, "http-edit", definition)
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, body string, status int) json.RawMessage {
		t.Helper()
		req := httptest.NewRequest(method, automationAPI+"/workflows/"+flow.ID+path, strings.NewReader(body))
		req.Header.Set("Origin", envOriginWithChannel("automation-channel"))
		res := httptest.NewRecorder()
		if !server.handleAutomationAPI(res, req) || res.Code != status {
			t.Fatal(res.Code, res.Body.String())
		}
		var value struct{ Data json.RawMessage }
		_ = json.Unmarshal(res.Body.Bytes(), &value)
		return value.Data
	}
	payload := `{"request_id":"edit","expected_revision":1,"summary":"Rename","operations":[{"op":"set","target":{"node_path":[]},"path":"/title","value":"Edited"}]}`
	first := call("POST", "/edit", payload, 200)
	second := call("POST", "/edit", payload, 200)
	if string(first) != string(second) {
		t.Fatal("HTTP retry changed receipt")
	}
	if string(call("GET", "/latest-edit", "", 200)) != string(first) || string(call("GET", "/edits/edit", "", 200)) != string(first) {
		t.Fatal("receipt read differs")
	}
	call("POST", "/edit", strings.Replace(payload, `"edit"`, `"stale"`, 1), 409)
	call("POST", "/edit", `{"request_id":"bad","expected_revision":2,"summary":"Invalid field","operations":[{"op":"set","target":{"node_path":["task"]},"path":"/id","value":"other"}]}`, 400)
	call("POST", "/undo-edit", `{"request_id":"undo","expected_revision":2,"edit_request_id":"edit"}`, 200)
	current, err := store.Get(t.Context(), owner, flow.ID)
	if err != nil || current.Definition.Title != "Original" || current.Revision != 3 {
		t.Fatal(current, err)
	}
	meta.CanWrite = false
	call("POST", "/edit", payload, 403)
	meta.CanWrite = true
	meta.UserPublicID = "other"
	call("GET", "/edits/edit", "", 404)
}

func TestAutomationVersionComparisonWithCapturedReference(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	owner := automation.Owner{User: "user", Environment: "env"}
	definition := automation.Definition{Format: automation.FlowFormat, Title: "Version", Goal: "Before", Nodes: []automation.Node{}, MaxConcurrent: 1, TimeoutSeconds: 60}
	flow, err := store.Create(t.Context(), owner, "version-comparison", definition)
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{automation: store, resolveSessionMeta: func(id string) (*session.Meta, bool) {
		return &session.Meta{ChannelID: id, EndpointID: owner.Environment, UserPublicID: owner.User, CanRead: true}, true
	}}
	before := definition
	before.References = []automation.Reference{{ID: "file", Kind: "file", Mode: "fixed", Label: "Captured evidence", Value: "/work/evidence", Content: []byte(strings.Repeat("x", 1<<20))}}
	after := before
	after.Goal = "After"
	raw, _ := json.Marshal(map[string]any{"before": before, "after": after})
	req := httptest.NewRequest("POST", automationAPI+"/workflows/"+flow.ID+"/diff", strings.NewReader(string(raw)))
	req.Header.Set("Origin", envOriginWithChannel("automation-channel"))
	response := httptest.NewRecorder()
	server.handleAutomationAPI(response, req)
	if response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	var result struct{ Data []automation.DefinitionChange }
	if err = json.Unmarshal(response.Body.Bytes(), &result); err != nil || len(result.Data) != 1 || result.Data[0].Path != "/goal" {
		t.Fatal(response.Body.String(), err)
	}
}

func TestAutomationRecoveryHTTPPinsRevisionAndGuidance(t *testing.T) {
	store, err := automation.Open(filepath.Join(t.TempDir(), "automation.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{EndpointID: "env", UserPublicID: "user", NamespacePublicID: "namespace", FloeApp: "app", CanRead: true, CanWrite: true, CanExecute: true}
	owner, _ := automation.OwnerFromSession(&meta)
	server := &Server{automation: store, resolveSessionMeta: func(id string) (*session.Meta, bool) {
		copy := meta
		copy.ChannelID = id
		return &copy, id == "recovery-channel"
	}}
	d := automation.Definition{Title: "Recovery", Goal: "Finish work", Model: "test/model", WorkingDirectory: t.TempDir(), MaxConcurrent: 1, TimeoutSeconds: 60, Nodes: []automation.Node{{ID: "task", Title: "Verify", Kind: "agent", Instruction: "Verify evidence"}}}
	w, err := store.Create(t.Context(), owner, "create", d)
	if err != nil {
		t.Fatal(err)
	}
	pub, err := store.Publish(t.Context(), owner, w.ID, w.Revision, automation.Grant{Enabled: true, Model: d.Model, WorkingDirectory: d.WorkingDirectory, ExpiresAt: time.Now().Add(time.Hour), Authority: automation.GrantAuthority{Namespace: "namespace", App: "app", Read: true, Write: true, Execute: true}})
	if err != nil {
		t.Fatal(err)
	}
	run, err := store.CreateRun(t.Context(), owner, w.ID, "run", pub.Version, "test", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	run, err = store.UpdateRun(t.Context(), owner, run.ID, func(r *automation.Run) error {
		r.Status = "failed"
		r.Attempts = []automation.Attempt{{ID: "old", NodeID: "task", Number: 1, State: "failed", ContextRevision: 1}}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	call := func(body any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest("POST", automationAPI+"/runs/"+run.ID+"/retry", strings.NewReader(string(raw)))
		req.Header.Set("Origin", envOriginWithChannel("recovery-channel"))
		res := httptest.NewRecorder()
		server.handleAutomationAPI(res, req)
		return res
	}
	intent := automation.RetryRequest{ID: "recovery", Revision: run.Revision, Instruction: "Use retained source files."}
	meta.CanWrite = false
	if got := call(intent); got.Code != 403 {
		t.Fatal("read-only recovery", got.Code)
	}
	meta.CanWrite = true
	meta.UserPublicID = "foreign"
	if got := call(intent); got.Code != 404 {
		t.Fatal("foreign recovery", got.Code)
	}
	meta.UserPublicID = "user"
	if got := call(map[string]any{}); got.Code != 400 {
		t.Fatal("unfenced recovery", got.Code)
	}
	for i := 0; i < 2; i++ {
		if got := call(intent); got.Code != 200 {
			t.Fatal(got.Code, got.Body.String())
		}
	}
	after, _ := store.Run(t.Context(), owner, run.ID)
	if len(after.Retries) != 1 || len(after.Attempts) != 2 || after.Contributions[0].Text != intent.Instruction {
		t.Fatal("recovery wire contract", after)
	}
	intent.Instruction = "changed"
	if got := call(intent); got.Code != 409 {
		t.Fatal("changed payload", got.Code)
	}
	intent.ID = "another"
	if got := call(intent); got.Code != 409 {
		t.Fatal("stale revision", got.Code)
	}
}
