package appserver

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/terminal"
	"github.com/floegence/redeven/internal/workbenchlayout"
)

func openServerWorkbenchLayoutService(t *testing.T) *workbenchlayout.Service {
	t.Helper()

	svc, err := workbenchlayout.Open(filepath.Join(t.TempDir(), "layout.sqlite"))
	if err != nil {
		t.Fatalf("workbenchlayout.Open() error = %v", err)
	}
	t.Cleanup(func() {
		if err := svc.Close(); err != nil {
			t.Fatalf("Close() error = %v", err)
		}
	})
	return svc
}

func newWorkbenchLayoutServerForTest(t *testing.T, svc *workbenchlayout.Service, cap config.PermissionSet) *Server {
	t.Helper()
	return &Server{
		layouts:            svc,
		localPermissionCap: &cap,
	}
}

func newWorkbenchLayoutServerWithTerminalForTest(t *testing.T, svc *workbenchlayout.Service, cap config.PermissionSet) *Server {
	t.Helper()
	manager := terminal.NewManager("/bin/bash", t.TempDir(), t.TempDir(), nil)
	t.Cleanup(func() {
		manager.Cleanup()
	})
	return &Server{
		layouts:            svc,
		term:               manager,
		localPermissionCap: &cap,
	}
}

type fakeWorkbenchTerminalSessionManager struct {
	deleteSessionForWidget func(sessionID string, widgetID string) error
}

func (m fakeWorkbenchTerminalSessionManager) CreateGroupTerminal(string, string, string, bool) (*terminal.SessionInfo, error) {
	return nil, errors.New("create session not implemented")
}

func (m fakeWorkbenchTerminalSessionManager) DeleteSession(string) error {
	return nil
}

func (m fakeWorkbenchTerminalSessionManager) DeleteSessionForWidget(sessionID string, widgetID string) error {
	if m.deleteSessionForWidget == nil {
		return nil
	}
	return m.deleteSessionForWidget(sessionID, widgetID)
}

func (m fakeWorkbenchTerminalSessionManager) AddSessionLifecycleHook(terminal.SessionLifecycleHook) func() {
	return func() {}
}

func performWorkbenchLayoutRequest(t *testing.T, srv *Server, method string, path string, body string) *httptest.ResponseRecorder {
	t.Helper()

	req := WithLocalUIEnvRoute(httptest.NewRequest(method, path, bytes.NewBufferString(body)))
	if strings.TrimSpace(body) != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	rr := httptest.NewRecorder()
	srv.handleAPI(rr, req)
	return rr
}

func decodeWorkbenchLayoutResponse[T any](t *testing.T, rr *httptest.ResponseRecorder) T {
	t.Helper()

	var resp apiResp
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json.Unmarshal(apiResp) error = %v", err)
	}
	if !resp.OK {
		t.Fatalf("api response not ok: %s", rr.Body.String())
	}
	var out T
	raw, err := json.Marshal(resp.Data)
	if err != nil {
		t.Fatalf("json.Marshal(data) error = %v", err)
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("json.Unmarshal(data) error = %v", err)
	}
	return out
}

func sampleWorkbenchLayoutRequestJSON() string {
	return `{
  "base_revision": 0,
  "widgets": [
    {
      "widget_id": "widget-files-1",
      "widget_type": "redeven.files",
      "x": 120,
      "y": 80,
      "width": 760,
      "height": 560,
      "z_index": 1,
      "created_at_unix_ms": 1700000000000
    }
  ],
  "sticky_notes": [
    {
      "id": "sticky-1",
      "kind": "sticky_note",
      "body": "Remember this decision",
      "color": "amber",
      "x": 220,
      "y": 140,
      "width": 260,
      "height": 184,
      "z_index": 2,
      "created_at_unix_ms": 1700000000100,
      "updated_at_unix_ms": 1700000000100
    }
  ],
  "annotations": [
    {
      "id": "text-1",
      "kind": "text",
      "text": "Review area",
      "font_family": "ui-serif, Georgia, serif",
      "font_size": 34,
      "font_weight": 760,
      "color": "#6b7280",
      "align": "left",
      "x": 320,
      "y": 180,
      "width": 360,
      "height": 96,
      "z_index": 3,
      "created_at_unix_ms": 1700000000200,
      "updated_at_unix_ms": 1700000000200
    }
  ],
  "background_layers": [
    {
      "id": "region-1",
      "name": "Focus area",
      "fill": "#9da8a1",
      "opacity": 0.72,
      "material": "dotted",
      "x": 80,
      "y": 60,
      "width": 560,
      "height": 360,
      "z_index": 0,
      "created_at_unix_ms": 1700000000300,
      "updated_at_unix_ms": 1700000000300
    }
  ]
}`
}

func sampleWorkbenchTerminalLayoutRequestJSON() string {
	return `{
  "base_revision": 0,
  "widgets": [
    {
      "widget_id": "widget-terminal-1",
      "widget_type": "redeven.terminal",
      "x": 80,
      "y": 60,
      "width": 840,
      "height": 500,
      "z_index": 1,
      "created_at_unix_ms": 1700000000200
    }
  ]
}`
}

func readWorkbenchLayoutSSEEvent(t *testing.T, reader *bufio.Reader) workbenchlayout.Event {
	t.Helper()

	var dataLines []string
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("ReadString() error = %v", err)
		}
		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			break
		}
		if strings.HasPrefix(line, "data: ") {
			dataLines = append(dataLines, strings.TrimPrefix(line, "data: "))
		}
	}
	if len(dataLines) == 0 {
		t.Fatal("sse event missing data")
	}
	var event workbenchlayout.Event
	if err := json.Unmarshal([]byte(strings.Join(dataLines, "\n")), &event); err != nil {
		t.Fatalf("json.Unmarshal(sse data) error = %v", err)
	}
	return event
}

func TestServerWorkbenchLayoutFlow(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})

	snapshotResp := performWorkbenchLayoutRequest(t, srv, http.MethodGet, "/_redeven_proxy/api/workbench/layout/snapshot", "")
	if snapshotResp.Code != http.StatusOK {
		t.Fatalf("snapshot status = %d, body = %s", snapshotResp.Code, snapshotResp.Body.String())
	}
	initialSnapshot := decodeWorkbenchLayoutResponse[workbenchlayout.Snapshot](t, snapshotResp)
	if initialSnapshot.Revision != 0 || len(initialSnapshot.Widgets) != 0 {
		t.Fatalf("initial snapshot = %#v, want empty revision 0", initialSnapshot)
	}

	putResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", sampleWorkbenchLayoutRequestJSON())
	if putResp.Code != http.StatusOK {
		t.Fatalf("put status = %d, body = %s", putResp.Code, putResp.Body.String())
	}
	putSnapshot := decodeWorkbenchLayoutResponse[workbenchlayout.Snapshot](t, putResp)
	if putSnapshot.Revision != 1 || putSnapshot.Seq != 1 {
		t.Fatalf("put snapshot = %#v, want revision 1 seq 1", putSnapshot)
	}
	if len(putSnapshot.Widgets) != 1 || putSnapshot.Widgets[0].WidgetID != "widget-files-1" {
		t.Fatalf("put snapshot widgets = %#v, want widget-files-1", putSnapshot.Widgets)
	}
	if len(putSnapshot.StickyNotes) != 1 || putSnapshot.StickyNotes[0].ID != "sticky-1" {
		t.Fatalf("put snapshot sticky notes = %#v, want sticky-1", putSnapshot.StickyNotes)
	}
	if len(putSnapshot.Annotations) != 1 || putSnapshot.Annotations[0].ID != "text-1" {
		t.Fatalf("put snapshot annotations = %#v, want text-1", putSnapshot.Annotations)
	}
	if len(putSnapshot.BackgroundLayers) != 1 || putSnapshot.BackgroundLayers[0].ID != "region-1" {
		t.Fatalf("put snapshot background layers = %#v, want region-1", putSnapshot.BackgroundLayers)
	}

	latestSnapshotResp := performWorkbenchLayoutRequest(t, srv, http.MethodGet, "/_redeven_proxy/api/workbench/layout/snapshot", "")
	if latestSnapshotResp.Code != http.StatusOK {
		t.Fatalf("latest snapshot status = %d, body = %s", latestSnapshotResp.Code, latestSnapshotResp.Body.String())
	}
	latestSnapshot := decodeWorkbenchLayoutResponse[workbenchlayout.Snapshot](t, latestSnapshotResp)
	if latestSnapshot.Revision != putSnapshot.Revision || latestSnapshot.Seq != putSnapshot.Seq {
		t.Fatalf("latest snapshot = %#v, want %#v", latestSnapshot, putSnapshot)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req := WithLocalUIEnvRoute(httptest.NewRequest(http.MethodGet, "/_redeven_proxy/api/workbench/layout/events?after_seq=0", nil).WithContext(ctx))
	rr := httptest.NewRecorder()
	done := make(chan struct{})
	go func() {
		srv.handleAPI(rr, req)
		close(done)
	}()

	time.Sleep(40 * time.Millisecond)
	cancel()
	<-done

	if rr.Code != http.StatusOK {
		t.Fatalf("event stream status = %d, body = %s", rr.Code, rr.Body.String())
	}
	reader := bufio.NewReader(strings.NewReader(rr.Body.String()))
	event := readWorkbenchLayoutSSEEvent(t, reader)
	if event.Type != workbenchlayout.EventTypeLayoutReplaced {
		t.Fatalf("event type = %q, want %q", event.Type, workbenchlayout.EventTypeLayoutReplaced)
	}
	var payload workbenchlayout.Snapshot
	if err := json.Unmarshal(event.Payload, &payload); err != nil {
		t.Fatalf("json.Unmarshal(event payload) error = %v", err)
	}
	if len(payload.StickyNotes) != 1 || len(payload.Annotations) != 1 || len(payload.BackgroundLayers) != 1 {
		t.Fatalf("event payload layered objects = %#v/%#v/%#v, want full snapshot", payload.StickyNotes, payload.Annotations, payload.BackgroundLayers)
	}
}

func TestServerWorkbenchLayoutWriteRequiresPermission(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: false, Execute: true})

	rr := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", sampleWorkbenchLayoutRequestJSON())
	if rr.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403, body = %s", rr.Code, rr.Body.String())
	}

	openResp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/open_preview", `{
  "item": {
    "path": "/workspace/demo.txt",
    "name": "demo.txt"
  }
}`)
	if openResp.Code != http.StatusForbidden {
		t.Fatalf("open preview status = %d, want 403, body = %s", openResp.Code, openResp.Body.String())
	}
}

func TestServerWorkbenchLayoutReadRequiresPermission(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: false, Write: true, Execute: true})

	rr := performWorkbenchLayoutRequest(t, srv, http.MethodGet, "/_redeven_proxy/api/workbench/layout/snapshot", "")
	if rr.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403, body = %s", rr.Code, rr.Body.String())
	}
}

func TestServerWorkbenchLayoutConflictReturnsCurrentRevision(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})

	first := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", sampleWorkbenchLayoutRequestJSON())
	if first.Code != http.StatusOK {
		t.Fatalf("first put status = %d, body = %s", first.Code, first.Body.String())
	}

	conflictBody := `{
  "base_revision": 0,
  "widgets": [
    {
      "widget_id": "widget-terminal-1",
      "widget_type": "redeven.terminal",
      "x": 40,
      "y": 60,
      "width": 840,
      "height": 500,
      "z_index": 1,
      "created_at_unix_ms": 1700000000100
    }
  ]
}`
	conflictResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", conflictBody)
	if conflictResp.Code != http.StatusConflict {
		t.Fatalf("conflict status = %d, want 409, body = %s", conflictResp.Code, conflictResp.Body.String())
	}

	var resp apiResp
	if err := json.Unmarshal(conflictResp.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json.Unmarshal(apiResp) error = %v", err)
	}
	if resp.ErrorCode != workbenchLayoutConflictErrorCode {
		t.Fatalf("error_code = %q, want %q", resp.ErrorCode, workbenchLayoutConflictErrorCode)
	}
	data, ok := resp.Data.(map[string]any)
	if !ok {
		t.Fatalf("data = %#v, want map", resp.Data)
	}
	if currentRevision := int(data["current_revision"].(float64)); currentRevision != 1 {
		t.Fatalf("current_revision = %v, want 1", data["current_revision"])
	}
}

func TestServerWorkbenchWidgetStateFlow(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})

	putLayoutResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", sampleWorkbenchLayoutRequestJSON())
	if putLayoutResp.Code != http.StatusOK {
		t.Fatalf("layout put status = %d, body = %s", putLayoutResp.Code, putLayoutResp.Body.String())
	}

	stateResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/widgets/widget-files-1/state", `{
  "base_revision": 0,
  "widget_type": "redeven.files",
  "state": {
    "kind": "files",
    "current_path": "/workspace/src",
    "root_id": "workspace"
  }
}`)
	if stateResp.Code != http.StatusOK {
		t.Fatalf("state put status = %d, body = %s", stateResp.Code, stateResp.Body.String())
	}
	state := decodeWorkbenchLayoutResponse[workbenchlayout.WidgetState](t, stateResp)
	if state.WidgetID != "widget-files-1" || state.Revision != 1 || state.State.CurrentPath != "/workspace/src" || state.State.RootID != "workspace" {
		t.Fatalf("state = %#v, want files revision 1", state)
	}

	snapshotResp := performWorkbenchLayoutRequest(t, srv, http.MethodGet, "/_redeven_proxy/api/workbench/layout/snapshot", "")
	if snapshotResp.Code != http.StatusOK {
		t.Fatalf("snapshot status = %d, body = %s", snapshotResp.Code, snapshotResp.Body.String())
	}
	snapshot := decodeWorkbenchLayoutResponse[workbenchlayout.Snapshot](t, snapshotResp)
	if len(snapshot.WidgetStates) != 1 || snapshot.WidgetStates[0].State.CurrentPath != "/workspace/src" || snapshot.WidgetStates[0].State.RootID != "workspace" {
		t.Fatalf("snapshot widget states = %#v, want files path", snapshot.WidgetStates)
	}

	rootConflictResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/widgets/widget-files-1/state", `{
  "base_revision": 0,
  "widget_type": "redeven.files",
  "state": {
    "kind": "files",
    "current_path": "/workspace/src",
    "root_id": "other-root"
  }
}`)
	if rootConflictResp.Code != http.StatusConflict {
		t.Fatalf("root conflict status = %d, want 409, body = %s", rootConflictResp.Code, rootConflictResp.Body.String())
	}

	conflictResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/widgets/widget-files-1/state", `{
  "base_revision": 0,
  "widget_type": "redeven.files",
  "state": {
    "kind": "files",
    "current_path": "/workspace/other"
  }
}`)
	if conflictResp.Code != http.StatusConflict {
		t.Fatalf("conflict status = %d, want 409, body = %s", conflictResp.Code, conflictResp.Body.String())
	}
	var resp apiResp
	if err := json.Unmarshal(conflictResp.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json.Unmarshal(apiResp) error = %v", err)
	}
	if resp.ErrorCode != workbenchWidgetStateConflictErrorCode {
		t.Fatalf("error_code = %q, want %q", resp.ErrorCode, workbenchWidgetStateConflictErrorCode)
	}

	unknownFieldResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/widgets/widget-files-1/state", `{
  "base_revision": 1,
  "widget_type": "redeven.files",
  "state": {
    "kind": "files",
    "current_path": "/workspace/src",
    "root_id": "workspace",
    "unexpected": true
  }
}`)
	if unknownFieldResp.Code != http.StatusBadRequest {
		t.Fatalf("unknown field status = %d, want 400, body = %s", unknownFieldResp.Code, unknownFieldResp.Body.String())
	}
}

func TestServerWorkbenchOpenPreviewAction(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})

	createResp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/open_preview", `{
  "request_id": "request-preview-create",
  "item": {
    "path": "/workspace/demo.txt",
    "name": "demo.txt",
    "size": 42
  },
  "viewport": {
    "center_x": 640,
    "center_y": 420,
    "default_width": 900,
    "default_height": 620
  }
}`)
	if createResp.Code != http.StatusOK {
		t.Fatalf("create status = %d, body = %s", createResp.Code, createResp.Body.String())
	}
	created := decodeWorkbenchLayoutResponse[workbenchlayout.OpenPreviewResponse](t, createResp)
	if !created.Created || created.WidgetID == "" || created.WidgetState.State.Item == nil {
		t.Fatalf("created response = %#v, want created preview widget and state", created)
	}
	if created.RequestID != "request-preview-create" {
		t.Fatalf("request_id = %q, want request-preview-create", created.RequestID)
	}
	if len(created.Snapshot.Widgets) != 1 || len(created.Snapshot.WidgetStates) != 1 {
		t.Fatalf("snapshot = %#v, want widget and widget state", created.Snapshot)
	}
	if created.Snapshot.Widgets[0].WidgetID != created.Snapshot.WidgetStates[0].WidgetID {
		t.Fatalf("snapshot widget/state ids = %q/%q, want atomic preview shell", created.Snapshot.Widgets[0].WidgetID, created.Snapshot.WidgetStates[0].WidgetID)
	}

	reuseResp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/open_preview", `{
  "item": {
    "path": "/workspace/demo.txt",
    "name": "demo.txt"
  }
}`)
	if reuseResp.Code != http.StatusOK {
		t.Fatalf("reuse status = %d, body = %s", reuseResp.Code, reuseResp.Body.String())
	}
	reused := decodeWorkbenchLayoutResponse[workbenchlayout.OpenPreviewResponse](t, reuseResp)
	if reused.Created || reused.WidgetID != created.WidgetID {
		t.Fatalf("reuse response = %#v, want existing widget %q", reused, created.WidgetID)
	}

	forceResp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/open_preview", `{
  "item": {
    "path": "/workspace/demo.txt",
    "name": "demo.txt"
  },
  "open_strategy": "create_new"
}`)
	if forceResp.Code != http.StatusOK {
		t.Fatalf("force status = %d, body = %s", forceResp.Code, forceResp.Body.String())
	}
	forced := decodeWorkbenchLayoutResponse[workbenchlayout.OpenPreviewResponse](t, forceResp)
	if !forced.Created || forced.WidgetID == created.WidgetID || len(forced.Snapshot.Widgets) != 2 {
		t.Fatalf("force response = %#v, want second preview widget", forced)
	}
}

func TestServerWorkbenchOpenPreviewRejectsInvalidInput(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})

	resp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/open_preview", `{
  "item": {
    "path": "relative.txt",
    "name": "relative.txt"
  }
}`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400, body = %s", resp.Code, resp.Body.String())
	}
}

func TestServerWorkbenchTerminalSessionAPIs(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerWithTerminalForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})

	putLayoutResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", sampleWorkbenchTerminalLayoutRequestJSON())
	if putLayoutResp.Code != http.StatusOK {
		t.Fatalf("layout put status = %d, body = %s", putLayoutResp.Code, putLayoutResp.Body.String())
	}

	createResp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions", `{
  "name": "repo",
  "working_dir": "",
  "group_id": "default"
}`)
	if createResp.Code != http.StatusOK {
		t.Fatalf("create status = %d, body = %s", createResp.Code, createResp.Body.String())
	}
	createData := decodeWorkbenchLayoutResponse[struct {
		Session     terminal.SessionInfo        `json:"session"`
		WidgetState workbenchlayout.WidgetState `json:"widget_state"`
	}](t, createResp)
	if createData.Session.ID == "" {
		t.Fatalf("created session id is empty: %#v", createData.Session)
	}
	if createData.Session.GroupID != terminal.DefaultTerminalGroupID {
		t.Fatalf("created session group = %q, want %q", createData.Session.GroupID, terminal.DefaultTerminalGroupID)
	}
	if command := createData.Session.ForegroundCommand; command.Phase != "unknown" || command.DisplayName != "" || command.Revision != 0 || command.UpdatedAtMs != 0 {
		t.Fatalf("created session foreground command = %#v, want unknown snapshot", command)
	}
	if createData.WidgetState.State.Kind != workbenchlayout.WidgetStateKindTerminal || len(createData.WidgetState.State.SessionIDs) != 1 {
		t.Fatalf("widget_state = %#v, want one terminal session", createData.WidgetState)
	}

	geometryBody, err := json.Marshal(map[string]any{
		"base_revision": createData.WidgetState.Revision,
		"widget_type":   workbenchlayout.WidgetTypeTerminal,
		"state": map[string]any{
			"kind":           workbenchlayout.WidgetStateKindTerminal,
			"session_ids":    createData.WidgetState.State.SessionIDs,
			"font_size":      14,
			"font_family_id": "jetbrains",
		},
	})
	if err != nil {
		t.Fatalf("json.Marshal(geometryBody) error = %v", err)
	}
	geometryResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/widgets/widget-terminal-1/state", string(geometryBody))
	if geometryResp.Code != http.StatusOK {
		t.Fatalf("geometry put status = %d, body = %s", geometryResp.Code, geometryResp.Body.String())
	}
	geometryState := decodeWorkbenchLayoutResponse[workbenchlayout.WidgetState](t, geometryResp)
	if geometryState.State.FontSize == nil || *geometryState.State.FontSize != 14 || geometryState.State.FontFamilyID != "jetbrains" {
		t.Fatalf("geometry state = %#v, want font size 14 and jetbrains", geometryState.State)
	}

	createSecondResp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions", `{
  "name": "server",
  "working_dir": ""
}`)
	if createSecondResp.Code != http.StatusOK {
		t.Fatalf("second create status = %d, body = %s", createSecondResp.Code, createSecondResp.Body.String())
	}
	createSecondData := decodeWorkbenchLayoutResponse[struct {
		Session     terminal.SessionInfo        `json:"session"`
		WidgetState workbenchlayout.WidgetState `json:"widget_state"`
	}](t, createSecondResp)
	if createSecondData.Session.ID == "" || createSecondData.Session.ID == createData.Session.ID {
		t.Fatalf("second created session is invalid: %#v", createSecondData.Session)
	}
	if got := createSecondData.WidgetState.State.SessionIDs; len(got) != 2 || got[0] != createData.Session.ID || got[1] != createSecondData.Session.ID {
		t.Fatalf("second widget sessions = %#v, want both terminal tabs", got)
	}
	if createSecondData.WidgetState.State.FontSize == nil || *createSecondData.WidgetState.State.FontSize != 14 || createSecondData.WidgetState.State.FontFamilyID != "jetbrains" {
		t.Fatalf("second widget geometry = %#v, want preserved terminal geometry", createSecondData.WidgetState.State)
	}

	deleteResp := performWorkbenchLayoutRequest(
		t,
		srv,
		http.MethodDelete,
		"/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions/"+createData.Session.ID,
		"",
	)
	if deleteResp.Code != http.StatusOK {
		t.Fatalf("delete status = %d, body = %s", deleteResp.Code, deleteResp.Body.String())
	}
	deletedState := decodeWorkbenchLayoutResponse[workbenchlayout.WidgetState](t, deleteResp)
	if deletedState.State.Kind != workbenchlayout.WidgetStateKindTerminal || len(deletedState.State.SessionIDs) != 1 || deletedState.State.SessionIDs[0] != createSecondData.Session.ID {
		t.Fatalf("deleted state = %#v, want only second terminal tab", deletedState)
	}
	if deletedState.State.FontSize == nil || *deletedState.State.FontSize != 14 || deletedState.State.FontFamilyID != "jetbrains" {
		t.Fatalf("deleted geometry = %#v, want preserved terminal geometry", deletedState.State)
	}

	deleteLastResp := performWorkbenchLayoutRequest(
		t,
		srv,
		http.MethodDelete,
		"/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions/"+createSecondData.Session.ID,
		"",
	)
	if deleteLastResp.Code != http.StatusOK {
		t.Fatalf("delete last status = %d, body = %s", deleteLastResp.Code, deleteLastResp.Body.String())
	}
	deletedLastState := decodeWorkbenchLayoutResponse[workbenchlayout.WidgetState](t, deleteLastResp)
	if deletedLastState.State.Kind != workbenchlayout.WidgetStateKindTerminal || len(deletedLastState.State.SessionIDs) != 0 {
		t.Fatalf("deleted last state = %#v, want empty terminal state", deletedLastState)
	}
	if deletedLastState.State.FontSize == nil || *deletedLastState.State.FontSize != 14 || deletedLastState.State.FontFamilyID != "jetbrains" {
		t.Fatalf("deleted last geometry = %#v, want preserved terminal geometry", deletedLastState.State)
	}
}

func TestServerWorkbenchTerminalWidgetSessionCloseAPI(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerWithTerminalForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})

	putLayoutResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", sampleWorkbenchTerminalLayoutRequestJSON())
	if putLayoutResp.Code != http.StatusOK {
		t.Fatalf("layout put status = %d, body = %s", putLayoutResp.Code, putLayoutResp.Body.String())
	}

	createResp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions", `{
  "name": "repo",
  "working_dir": ""
}`)
	if createResp.Code != http.StatusOK {
		t.Fatalf("create status = %d, body = %s", createResp.Code, createResp.Body.String())
	}
	createData := decodeWorkbenchLayoutResponse[struct {
		Session     terminal.SessionInfo        `json:"session"`
		WidgetState workbenchlayout.WidgetState `json:"widget_state"`
	}](t, createResp)

	geometryBody, err := json.Marshal(map[string]any{
		"base_revision": createData.WidgetState.Revision,
		"widget_type":   workbenchlayout.WidgetTypeTerminal,
		"state": map[string]any{
			"kind":           workbenchlayout.WidgetStateKindTerminal,
			"session_ids":    createData.WidgetState.State.SessionIDs,
			"font_size":      14,
			"font_family_id": "jetbrains",
		},
	})
	if err != nil {
		t.Fatalf("json.Marshal(geometryBody) error = %v", err)
	}
	geometryResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/widgets/widget-terminal-1/state", string(geometryBody))
	if geometryResp.Code != http.StatusOK {
		t.Fatalf("geometry put status = %d, body = %s", geometryResp.Code, geometryResp.Body.String())
	}

	createSecondResp := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions", `{
  "name": "server",
  "working_dir": ""
}`)
	if createSecondResp.Code != http.StatusOK {
		t.Fatalf("second create status = %d, body = %s", createSecondResp.Code, createSecondResp.Body.String())
	}
	createSecondData := decodeWorkbenchLayoutResponse[struct {
		Session     terminal.SessionInfo        `json:"session"`
		WidgetState workbenchlayout.WidgetState `json:"widget_state"`
	}](t, createSecondResp)

	events := make(chan terminal.SessionLifecycleEvent, 8)
	removeHook := srv.term.AddSessionLifecycleHook(func(event terminal.SessionLifecycleEvent) {
		events <- event
	})
	defer removeHook()

	closeResp := performWorkbenchLayoutRequest(
		t,
		srv,
		http.MethodDelete,
		"/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions",
		"",
	)
	if closeResp.Code != http.StatusOK {
		t.Fatalf("close widget sessions status = %d, body = %s", closeResp.Code, closeResp.Body.String())
	}
	closeData := decodeWorkbenchLayoutResponse[workbenchTerminalWidgetSessionsCloseResponse](t, closeResp)
	if got := closeData.AcceptedSessionIDs; len(got) != 2 || got[0] != createData.Session.ID || got[1] != createSecondData.Session.ID {
		t.Fatalf("accepted session ids = %#v, want both created sessions", got)
	}
	if len(closeData.FailedSessions) != 0 {
		t.Fatalf("failed sessions = %#v, want none", closeData.FailedSessions)
	}
	if closeData.WidgetState.State.Kind != workbenchlayout.WidgetStateKindTerminal || len(closeData.WidgetState.State.SessionIDs) != 0 {
		t.Fatalf("closed widget state = %#v, want empty terminal sessions", closeData.WidgetState)
	}
	if closeData.WidgetState.State.FontSize == nil || *closeData.WidgetState.State.FontSize != 14 || closeData.WidgetState.State.FontFamilyID != "jetbrains" {
		t.Fatalf("closed widget geometry = %#v, want preserved terminal geometry", closeData.WidgetState.State)
	}

	wantClosing := map[string]bool{
		createData.Session.ID:       false,
		createSecondData.Session.ID: false,
	}
	deadline := time.After(2 * time.Second)
	for {
		done := true
		for _, seen := range wantClosing {
			if !seen {
				done = false
				break
			}
		}
		if done {
			break
		}

		select {
		case event := <-events:
			if _, ok := wantClosing[event.SessionID]; ok && event.Lifecycle == terminal.SessionLifecycleClosing {
				if event.OwnerWidgetID != "widget-terminal-1" {
					t.Fatalf("closing event owner = %q, want widget-terminal-1", event.OwnerWidgetID)
				}
				wantClosing[event.SessionID] = true
			}
		case <-deadline:
			t.Fatalf("timed out waiting for closing lifecycle events, seen=%#v", wantClosing)
		}
	}
}

func TestServerWorkbenchTerminalWidgetSessionCloseAPIAcceptsMissingSessions(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerWithTerminalForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})

	putLayoutResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", sampleWorkbenchTerminalLayoutRequestJSON())
	if putLayoutResp.Code != http.StatusOK {
		t.Fatalf("layout put status = %d, body = %s", putLayoutResp.Code, putLayoutResp.Body.String())
	}
	if _, err := svc.AppendTerminalSession(context.Background(), "widget-terminal-1", "missing-session"); err != nil {
		t.Fatalf("AppendTerminalSession(missing-session) error = %v", err)
	}

	closeResp := performWorkbenchLayoutRequest(
		t,
		srv,
		http.MethodDelete,
		"/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions",
		"",
	)
	if closeResp.Code != http.StatusOK {
		t.Fatalf("close widget sessions status = %d, body = %s", closeResp.Code, closeResp.Body.String())
	}
	closeData := decodeWorkbenchLayoutResponse[workbenchTerminalWidgetSessionsCloseResponse](t, closeResp)
	if got := closeData.AcceptedSessionIDs; len(got) != 1 || got[0] != "missing-session" {
		t.Fatalf("accepted session ids = %#v, want missing-session", got)
	}
	if len(closeData.FailedSessions) != 0 {
		t.Fatalf("failed sessions = %#v, want none", closeData.FailedSessions)
	}
	if len(closeData.WidgetState.State.SessionIDs) != 0 {
		t.Fatalf("closed widget state = %#v, want empty sessions", closeData.WidgetState)
	}
}

func TestServerWorkbenchTerminalWidgetSessionCloseAPIPartialFailure(t *testing.T) {
	t.Parallel()

	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: true, Execute: true})
	srv.term = fakeWorkbenchTerminalSessionManager{
		deleteSessionForWidget: func(sessionID string, widgetID string) error {
			if widgetID != "widget-terminal-1" {
				t.Fatalf("owner widget id = %q, want widget-terminal-1", widgetID)
			}
			if sessionID == "session-fail" {
				return errors.New("delete request rejected")
			}
			return nil
		},
	}

	putLayoutResp := performWorkbenchLayoutRequest(t, srv, http.MethodPut, "/_redeven_proxy/api/workbench/layout", sampleWorkbenchTerminalLayoutRequestJSON())
	if putLayoutResp.Code != http.StatusOK {
		t.Fatalf("layout put status = %d, body = %s", putLayoutResp.Code, putLayoutResp.Body.String())
	}
	if _, err := svc.AppendTerminalSession(context.Background(), "widget-terminal-1", "session-ok"); err != nil {
		t.Fatalf("AppendTerminalSession(session-ok) error = %v", err)
	}
	if _, err := svc.AppendTerminalSession(context.Background(), "widget-terminal-1", "session-fail"); err != nil {
		t.Fatalf("AppendTerminalSession(session-fail) error = %v", err)
	}

	closeResp := performWorkbenchLayoutRequest(
		t,
		srv,
		http.MethodDelete,
		"/_redeven_proxy/api/workbench/widgets/widget-terminal-1/terminal/sessions",
		"",
	)
	if closeResp.Code != http.StatusOK {
		t.Fatalf("close widget sessions status = %d, body = %s", closeResp.Code, closeResp.Body.String())
	}
	closeData := decodeWorkbenchLayoutResponse[workbenchTerminalWidgetSessionsCloseResponse](t, closeResp)
	if got := closeData.AcceptedSessionIDs; len(got) != 1 || got[0] != "session-ok" {
		t.Fatalf("accepted session ids = %#v, want session-ok", got)
	}
	if got := closeData.FailedSessions; len(got) != 1 || got[0].SessionID != "session-fail" || got[0].Error == "" {
		t.Fatalf("failed sessions = %#v, want session-fail failure", got)
	}
	if len(closeData.WidgetState.State.SessionIDs) != 0 {
		t.Fatalf("closed widget state = %#v, want empty sessions despite partial terminal failure", closeData.WidgetState)
	}
}

func TestServerWorkbenchAppPlacementAndRemoval(t *testing.T) {
	t.Parallel()
	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: true})
	body := `{"state":{"kind":"app","app_instance_id":"instance-1","app_id":"example.plugin","surface_id":"secondary","display_name":"Example","expected_management_revision":7},"viewport":{"center_x":500,"center_y":400,"default_width":1120,"default_height":760}}`
	first := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/open_app", body)
	if first.Code != http.StatusOK {
		t.Fatalf("placement: %d %s", first.Code, first.Body.String())
	}
	placed := decodeWorkbenchLayoutResponse[workbenchlayout.OpenAppResponse](t, first)
	if !placed.Created || len(placed.Snapshot.WidgetStates) != 1 {
		t.Fatalf("incomplete placement: %#v", placed)
	}
	again := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/open_app", body)
	reused := decodeWorkbenchLayoutResponse[workbenchlayout.OpenAppResponse](t, again)
	if reused.Created || reused.WidgetID != placed.WidgetID {
		t.Fatal("retry duplicated placement")
	}
	for _, action := range []string{"open_app", "remove_app"} {
		readonly := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true})
		response := performWorkbenchLayoutRequest(t, readonly, http.MethodPost, "/_redeven_proxy/api/workbench/actions/"+action, body)
		if response.Code != http.StatusForbidden {
			t.Fatalf("%s allowed without write: %d", action, response.Code)
		}
	}
	for _, action := range []string{"open_plugin", "remove_plugin"} {
		response := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/"+action, body)
		if response.Code != http.StatusNotFound {
			t.Fatalf("obsolete %s route returned %d", action, response.Code)
		}
	}
	for _, invalid := range []string{strings.Replace(body, `"app_id"`, `"plugin_id"`, 1), strings.Replace(body, `"app_id"`, `"plugin_id":"other","app_id"`, 1)} {
		response := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/open_app", invalid)
		if response.Code != http.StatusBadRequest {
			t.Fatalf("obsolete or mixed app identity returned %d", response.Code)
		}
	}
	removed := performWorkbenchLayoutRequest(t, srv, http.MethodPost, "/_redeven_proxy/api/workbench/actions/remove_app", `{"app_instance_id":"instance-1"}`)
	snapshot := decodeWorkbenchLayoutResponse[workbenchlayout.Snapshot](t, removed)
	if len(snapshot.Widgets) != 0 || len(snapshot.WidgetStates) != 0 || snapshot.Revision <= placed.Snapshot.Revision {
		t.Fatalf("incomplete removal: %#v", snapshot)
	}
}

func TestServerWorkbenchOpenGitDiffAction(t *testing.T) {
	svc := openServerWorkbenchLayoutService(t)
	srv := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true, Write: true})
	route := "/_redeven_proxy/api/workbench/actions/open_git_diff"
	body := `{"diff":{"repoRootPath":"/missing-repo","workspaceSection":"unstaged","path":"deleted.txt","changeType":"deleted"}}`
	response := performWorkbenchLayoutRequest(t, srv, http.MethodPost, route, body)
	if response.Code != http.StatusOK {
		t.Fatalf("open: %d %s", response.Code, response.Body.String())
	}
	placed := decodeWorkbenchLayoutResponse[workbenchlayout.OpenGitDiffResponse](t, response)
	if !placed.Created || len(placed.Snapshot.WidgetStates) != 1 {
		t.Fatal("incomplete diff placement")
	}
	repeated := decodeWorkbenchLayoutResponse[workbenchlayout.OpenGitDiffResponse](t, performWorkbenchLayoutRequest(t, srv, http.MethodPost, route, body))
	if repeated.Created || repeated.WidgetID != placed.WidgetID {
		t.Fatal("duplicate diff placement")
	}
	readonly := newWorkbenchLayoutServerForTest(t, svc, config.PermissionSet{Read: true})
	if response := performWorkbenchLayoutRequest(t, readonly, http.MethodPost, route, body); response.Code != http.StatusForbidden {
		t.Fatal("placement allowed without write permission")
	}
	if response := performWorkbenchLayoutRequest(t, srv, http.MethodPost, route, `{"diff":null}`); response.Code != http.StatusBadRequest {
		t.Fatal("invalid target accepted")
	}
}
