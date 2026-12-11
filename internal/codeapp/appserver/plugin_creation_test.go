package appserver

import (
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
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
)

type draftRouteAuthor struct {
	creates int
	root    string
}

func TestAppDraftRouteAndInstalledInstanceContract(t *testing.T) {
	server := &Server{}
	oldRoute := httptest.NewRequest(http.MethodGet, "/_redeven_proxy/api/plugin-creation/drafts", nil)
	if server.handleAppCreationAPI(httptest.NewRecorder(), oldRoute) {
		t.Fatal("retired draft route was handled")
	}
	recorder := httptest.NewRecorder()
	writeAppDraftResult(recorder, plugincreation.Draft{InstalledAppInstanceID: "instance-17"}, nil)
	var result struct {
		Data map[string]any `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Data["installed_app_instance_id"] != "instance-17" || result.Data["installed_plugin_id"] != nil || result.Data["app_id"] != nil {
		t.Fatalf("unexpected draft identity: %v", result.Data)
	}
}

func (*draftRouteAuthor) ProjectPresentation(context.Context, *session.Meta, string) (plugincreation.ProjectPresentation, error) {
	return plugincreation.ProjectPresentation{Title: "Generated timer", IconURL: "/verified/icon", Version: "0.2.0"}, nil
}

func (b *draftRouteAuthor) CreateWorkspace(_ context.Context, _ *session.Meta, request string) (string, error) {
	b.creates++
	id := "workspace_" + request
	if b.root != "" {
		if err := os.MkdirAll(filepath.Join(b.root, id, "source"), 0700); err != nil {
			return "", err
		}
	}
	return id, nil
}
func (b *draftRouteAuthor) SourceScope(_ context.Context, _ *session.Meta, id string) (plugincreation.SourceScope, error) {
	return plugincreation.SourceScope{PrivateRoot: b.root, Directory: filepath.Join(b.root, id, "source")}, nil
}

func (*draftRouteAuthor) RemoveWorkspace(context.Context, *session.Meta, string) error { return nil }
func (*draftRouteAuthor) AuthorOperation(context.Context, *session.Meta, string, string, map[string]any) (any, error) {
	return nil, nil
}

func TestPluginDraftHistoryShowsCanonicalWorkWhileKeepingLatestBuildVersion(t *testing.T) {
	finish := make(chan struct{})
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Working\"}\n\n")
		w.(http.Flusher).Flush()
		select {
		case <-r.Context().Done():
		case <-finish:
			_, _ = io.WriteString(w, "data: "+`{"type":"response.completed","response":{"id":"history-run","model":"gpt-5-mini","status":"completed","output":[{"id":"history-answer","type":"message","role":"assistant","content":[{"type":"output_text","text":"Done","annotations":[]}]}]}}`+"\n\n")
		}
	}))
	defer provider.Close()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	store, err := plugincreation.Open(filepath.Join(root, "drafts.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	product := plugincreation.New(store)
	product.SetBackend(&draftRouteAuthor{root: filepath.Join(root, "workspaces")})
	cfg := appserverTestAIConfig()
	cfg.Providers[0].BaseURL = provider.URL + "/v1"
	svc, err := ai.NewService(ai.Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: root, AgentHomeDir: root, Shell: "/bin/sh", Config: cfg, PluginCreation: product, ResolveProviderAPIKey: func(string) (string, bool, error) { return "fixture", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := session.Meta{ChannelID: "ch_ai_readiness", EndpointID: "history-env", NamespacePublicID: "history-ns", UserPublicID: "history-user", CanRead: true, CanWrite: true, CanExecute: true}
	server, origin := newAIReadinessTestServer(t, newStaticAIServiceProvider(svc), meta)
	server.pluginCreation = product
	draft, err := product.Create(t.Context(), &meta, "history-draft")
	if err != nil {
		t.Fatal(err)
	}
	_, err = svc.SendUserTurn(t.Context(), &meta, ai.SendUserTurnRequest{PluginDraftID: draft.ID, Create: &ai.CreateThreadRequest{ClientRequestID: "history-launch", ModelID: "openai/gpt-5-mini", PermissionType: "full_access"}, Input: ai.RunInput{Text: "Continue the plugin"}})
	if err != nil {
		t.Fatal(err)
	}
	read := func() plugincreation.Draft {
		t.Helper()
		response := performServerRequest(server, http.MethodGet, appCreationAPI+"/drafts", origin, "")
		var result struct {
			Data []plugincreation.Draft `json:"data"`
		}
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &result) != nil || len(result.Data) != 1 {
			t.Fatalf("history HTTP %d: %s", response.Code, response.Body.String())
		}
		shown := result.Data[0]
		if shown.ID != draft.ID || shown.Version != "0.2.0" {
			t.Fatalf("wrong project/version: %+v", shown)
		}
		return shown
	}
	if shown := read(); shown.WorkStatus != "running" {
		t.Fatalf("active work hidden: %+v", shown)
	}
	close(finish)
	deadline := time.Now().Add(8 * time.Second)
	for read().WorkStatus != "success" {
		if time.Now().After(deadline) {
			t.Fatal("completed work did not refresh")
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Run("rejects ordinary fork of a completed draft", func(t *testing.T) {
		path := "/_redeven_proxy/api/ai/threads/" + read().ThreadID + "/fork"
		response := performServerRequest(server, http.MethodPost, path, origin, `{"client_request_id":"draft-fork"}`)
		if response.Code != http.StatusConflict || !strings.Contains(response.Body.String(), ai.ErrPluginDraftFork.Error()) {
			t.Fatalf("draft fork HTTP %d: %s", response.Code, response.Body.String())
		}
	})
	server.aiProvider = nil
	if shown := read(); shown.WorkStatus != "unavailable" {
		t.Fatalf("missing Flower reported completion: %+v", shown)
	}
	owner, _ := plugincreation.OwnerFromSession(&meta)
	stored, err := store.Get(t.Context(), owner, draft.ID)
	if err != nil || stored.WorkStatus != "" || stored.Version != "" {
		t.Fatal("history persisted derived state", err)
	}
}

func TestPluginDraftRoutesBindOwnerAndRecoverRequests(t *testing.T) {
	store, err := plugincreation.Open(filepath.Join(t.TempDir(), "drafts.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	service := plugincreation.New(store)
	backend := &draftRouteAuthor{}
	service.SetBackend(backend)
	const channel = "draft-route-channel"
	meta := session.Meta{UserPublicID: "author", EndpointID: "environment", CanRead: true, CanWrite: true, CanExecute: true}
	server := &Server{pluginCreation: service, resolveSessionMeta: func(id string) (*session.Meta, bool) {
		copy := meta
		copy.ChannelID = id
		return &copy, id == channel
	}}
	call := func(method, route, body string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(method, appCreationAPI+route, strings.NewReader(body))
		req.Header.Set("Origin", envOriginWithChannel(channel))
		response := httptest.NewRecorder()
		if !server.handleAppCreationAPI(response, req) {
			t.Fatal("draft route was not handled")
		}
		if response.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("draft state must not be cached")
		}
		return response
	}
	decode := func(response *httptest.ResponseRecorder) plugincreation.Draft {
		t.Helper()
		if response.Code != http.StatusOK {
			t.Fatalf("HTTP %d: %s", response.Code, response.Body.String())
		}
		var envelope struct {
			Data plugincreation.Draft `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}
		return envelope.Data
	}
	for _, body := range []string{`{"request_id":"create","owner_user":"foreign"}`, `{"request_id":"create"} {}`, `{`} {
		if response := call(http.MethodPost, "/drafts", body); response.Code != http.StatusBadRequest {
			t.Fatalf("invalid request accepted: %d %s", response.Code, response.Body.String())
		}
	}
	meta.CanWrite = false
	if response := call(http.MethodPost, "/drafts", `{"request_id":"create"}`); response.Code != http.StatusForbidden || backend.creates != 0 {
		t.Fatal("read-only session reached author mutation")
	}
	meta.CanWrite = true
	draft := decode(call(http.MethodPost, "/drafts", `{"request_id":"create"}`))
	retried := decode(call(http.MethodPost, "/drafts", `{"request_id":"create"}`))
	if draft.ID == "" || draft.WorkspaceID == "" || retried != draft || backend.creates != 1 {
		t.Fatalf("retry created a second workspace: %+v %+v calls=%d", draft, retried, backend.creates)
	}
	if shown := decode(call(http.MethodGet, "/drafts/"+draft.ID, "")); shown.Title != "Generated timer" || shown.IconURL != "/verified/icon" || shown.Version != "0.2.0" || shown.WorkStatus != "success" || shown.Revision != draft.Revision {
		t.Fatalf("project projection: %+v", shown)
	}
	if list := call(http.MethodGet, "/drafts", ""); !strings.Contains(list.Body.String(), "Generated timer") {
		t.Fatal(list.Body.String())
	}
	rename, _ := json.Marshal(map[string]any{"revision": draft.Revision, "title": "Focus timer"})
	renamed := decode(call(http.MethodPost, "/drafts/"+draft.ID+"/rename", string(rename)))
	if renamed.Title != "Focus timer" || renamed.Revision != draft.Revision+1 {
		t.Fatalf("rename: %+v", renamed)
	}
	if response := call(http.MethodPost, "/drafts/"+draft.ID+"/rename", string(rename)); response.Code != http.StatusConflict {
		t.Fatal("stale tab overwrote current draft")
	}
	for _, field := range []*string{&meta.UserPublicID, &meta.EndpointID} {
		original := *field
		*field = "foreign"
		if response := call(http.MethodGet, "/drafts/"+draft.ID, ""); response.Code != http.StatusNotFound {
			t.Fatalf("foreign owner read draft: %d %s", response.Code, response.Body.String())
		}
		if response := call(http.MethodGet, "/drafts", ""); response.Code != http.StatusOK || strings.Contains(response.Body.String(), draft.ID) {
			t.Fatal("foreign inventory leaked draft")
		}
		*field = original
	}
	meta.CanRead = false
	if response := call(http.MethodGet, "/drafts", ""); response.Code != http.StatusForbidden {
		t.Fatal("missing read permission exposed draft inventory")
	}
}

func TestPluginDraftWorkStatusPreservesActiveWorkAndUnknownReads(t *testing.T) {
	for _, tc := range []struct {
		name, lifecycle, run, build, version, want string
		pending                                    bool
	}{
		{name: "new", lifecycle: "active", run: "idle", want: "idle"},
		{name: "preparing", lifecycle: "preparing", run: "unavailable", want: "preparing"},
		{name: "deleting", lifecycle: "deleting", run: "running", want: "deleting"},
		{name: "admitting", lifecycle: "active", run: "idle", pending: true, want: "queued"},
		{name: "working after build", lifecycle: "active", run: "running", build: "passed", version: "1.2.0", want: "running"},
		{name: "repairing failure", lifecycle: "active", run: "running", build: "failed", want: "running"},
		{name: "waiting input", lifecycle: "active", run: "waiting_user", build: "running", want: "waiting_user"},
		{name: "waiting approval", lifecycle: "active", run: "waiting_approval", build: "passed", want: "waiting_approval"},
		{name: "manual build", lifecycle: "active", run: "success", build: "running", want: "running"},
		{name: "build failed", lifecycle: "active", run: "success", build: "failed", version: "1.2.0", want: "failed"},
		{name: "build interrupted", lifecycle: "active", run: "idle", build: "interrupted", want: "failed"},
		{name: "retained version", lifecycle: "active", run: "idle", version: "1.2.0", want: "success"},
		{name: "unavailable thread", lifecycle: "active", run: "unavailable", build: "passed", version: "1.2.0", want: "unavailable"},
		{name: "unavailable build", lifecycle: "active", run: "success", build: "unavailable", want: "unavailable"},
		{name: "queued followup", lifecycle: "active", run: "queued", build: "failed", want: "queued"},
		{name: "canceled", lifecycle: "active", run: "canceled", build: "passed", want: "canceled"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			draft := plugincreation.Draft{Lifecycle: tc.lifecycle, LaunchPending: tc.pending, BuildStatus: tc.build, Version: tc.version}
			if got := pluginDraftWorkStatus(draft, tc.run); got != tc.want {
				t.Fatalf("status = %q, want %q", got, tc.want)
			}
		})
	}
}
