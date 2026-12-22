package appserver

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/projectchannels"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func newProjectChannelServer(t *testing.T) (*Server, string, projects.ChannelLink, projects.Material) {
	t.Helper()
	ctx := t.Context()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	meta := session.Meta{NamespacePublicID: "team", EndpointID: "local", UserPublicID: "member", CanRead: true, CanWrite: true, CanExecute: true}
	owner := meta.PersonalOwner()
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Local", WorkerAgents: []string{"codex"}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "materials", "", projects.Change{RequestID: uuid.NewString(), Name: "FAQ", Revision: 1, Material: &projects.MaterialInput{Kind: "document", Text: "Public answer."}}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	doc := workspace.Materials[0]
	link := projects.ChannelLink{ID: uuid.NewString(), Project: project, Owner: owner, Source: "17", Users: []string{"42"}, Label: "reader", ChannelPlan: projects.ChannelPlan{Role: workspace.Roles[0].ID, Platform: "github", Target: "org/books", Mention: "reader", Senders: []string{"colleague"}}}
	if err = store.ConnectChannel(ctx, link, []byte("fixture credential"), func() bool { return true }); err != nil {
		t.Fatal(err)
	}
	links, err := store.ActiveChannelLinks(ctx)
	if err != nil || len(links) != 1 {
		t.Fatal(err)
	}
	link = links[0]
	gateway, err := projectchannels.Load("", store)
	if err != nil {
		t.Fatal(err)
	}
	server, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
	t.Cleanup(func() { server.Close() })
	server.projects, server.projectChannels = store, gateway
	return server, origin, link, doc
}

type channelStartupProvider struct {
	controlledAIServiceProvider
	checked chan struct{}
}

func (provider *channelStartupProvider) AIReadiness() AIReadinessSnapshot {
	snapshot := provider.controlledAIServiceProvider.AIReadiness()
	select {
	case provider.checked <- struct{}{}:
	default:
	}
	return snapshot
}

func TestProjectChannelColdStartPreservesRequests(t *testing.T) {
	ctx := t.Context()
	server, _, link, doc := newProjectChannelServer(t)
	store := server.projects
	if _, err := store.Apply(ctx, link.Owner, link.Project, "repositories", "", projects.Change{RequestID: uuid.NewString(), Revision: 2, Path: t.TempDir(), Name: "Library"}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, link.Owner, link.Project)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.ChannelProgress(ctx, link, 0, ""); err != nil {
		t.Fatal(err)
	}
	scope := projects.AnswerScope{Document: doc.ID, Digest: doc.Digest, Version: 1, Model: "local/reader", Profile: "profile"}
	if err := store.GrantAnswers(ctx, link, scope); err != nil {
		t.Fatal(err)
	}
	development := projects.DevelopmentScope{Repository: workspace.Repositories[0].ID, Baseline: strings.Repeat("a", 40), Worker: "codex", Version: "1", RoleVersion: 1, Model: scope.Model, Profile: scope.Profile}
	if err := store.GrantDevelopment(ctx, link, development, func() bool { return true }); err != nil {
		t.Fatal(err)
	}
	for index, body := range []string{"Question", "/develop add tests"} {
		request := projects.ChannelRequest{Message: uuid.NewString(), Sender: "42", Address: "org/books/issues/6", Body: body, Created: time.Now().UnixMilli() + 1000 + int64(index)}
		if err := store.ReceiveManagedChannel(ctx, link, request); err != nil {
			t.Fatal(err)
		}
	}
	provider := &channelStartupProvider{checked: make(chan struct{}, 1)}
	provider.snapshot.State = AIReadinessPreparing
	server.aiProvider = provider
	if err := server.Start(ctx); err != nil {
		t.Fatal(err)
	}
	read := func() projects.ChannelState {
		t.Helper()
		state, err := store.Channel(ctx, link.Owner, link.Project, link.ID)
		if err != nil || len(state.Requests) != 2 || state.Answers == nil || state.Development == nil {
			t.Fatal("missing channel state", err)
		}
		return state
	}
	for range 2 {
		server.projectChannels.Notify()
		select {
		case <-provider.checked:
		case <-time.After(2 * time.Second):
			state := read()
			t.Fatalf("no readiness check: answers=%d development=%d", state.Answers.Used, state.Development.Used)
		}
	}
	state := read()
	if state.Answers.Used != 0 || state.Development.Used != 0 || state.Requests[0].DevelopmentStatus != "queued" || state.Requests[1].AnswerStatus != "" {
		t.Fatal("startup consumed a request before Redi was ready")
	}
	provider.mu.Lock()
	provider.snapshot.State = AIReadinessReady
	provider.mu.Unlock()
	server.projectChannels.Notify()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		state = read()
		if state.Answers.Used == 1 && state.Development.Used == 1 && state.Requests[0].DevelopmentStatus == "review" && state.Requests[1].AnswerStatus == "review" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("post-reservation provider failure must stay review-only")
}

func TestProjectChannelAnswerHTTP(t *testing.T) {
	ctx := t.Context()
	server, origin, link, doc := newProjectChannelServer(t)
	store, gateway, project := server.projects, server.projectChannels, link.Project
	call := func(action string, extra map[string]any, status int) []byte {
		t.Helper()
		extra["action"], extra["channel_id"], extra["revision"] = action, link.ID, link.Revision
		body, _ := json.Marshal(extra)
		request := httptest.NewRequest(http.MethodPost, projectPath+"/"+project+"/channels", bytes.NewReader(body))
		request.Header.Set("Origin", origin)
		request.Header.Set(projectScopeHeader, project)
		request.Header.Set("Content-Type", "application/json")
		recorder := httptest.NewRecorder()
		server.serveHTTP(recorder, request)
		if recorder.Code != status || bytes.Contains(recorder.Body.Bytes(), []byte("fixture credential")) {
			t.Fatalf("%s: status=%d expected=%d", action, recorder.Code, status)
		}
		return decodeFSAPIEnvelope(t, recorder).Data
	}
	call("preview_development", map[string]any{}, 400)
	call("enable_development", map[string]any{"development": map[string]string{"repository_id": "missing"}}, 409)
	call("revoke_development", map[string]any{"grant_id": "missing"}, 409)
	scope := projects.AnswerScope{Document: doc.ID, Digest: doc.Digest}
	call("preview_answers", map[string]any{"scope": scope}, 422)
	profile := "first"
	turns := 0
	gateway.AnswerModel = func(_ context.Context, prompt projects.AnswerPrompt, authorized func() bool) (projects.AnswerResult, error) {
		if !authorized() {
			t.Fatal("invalid authorization")
		}
		if prompt.Question != "" {
			turns++
		}
		return projects.AnswerResult{Model: "studio/reader", Profile: profile, Choice: 1}, nil
	}
	var preview projectchannels.AnswerPreview
	if json.Unmarshal(call("preview_answers", map[string]any{"scope": scope}, 200), &preview) != nil || len(preview.Excerpts) != 1 || preview.Scope.Automatic {
		t.Fatal("invalid preview")
	}
	profile = "second"
	call("enable_answers", map[string]any{"scope": preview.Scope}, 409)
	profile = "first"
	call("enable_answers", map[string]any{"scope": preview.Scope}, 200)
	call("enable_answers", map[string]any{"scope": preview.Scope}, 409)
	if err := store.ReceiveManagedChannel(ctx, link, projects.ChannelRequest{Message: "91", Sender: "42", Address: "org/books/issues/6", Body: "Question", Created: time.Now().UnixMilli() + 1000}); err != nil {
		t.Fatal(err)
	}
	job, err := store.BeginAnswer(ctx, link)
	if err != nil || job.Grant.Automatic {
		t.Fatal("unexpected outbound permission", err)
	}
	if _, err = store.ClaimAnswer(ctx, link, job, 1); err == nil {
		t.Fatal("draft grant allowed send")
	}
	if err = store.FinishAnswer(ctx, job, 1); err != nil {
		t.Fatal(err)
	}
	call("read_draft", map[string]any{"grant_id": "other", "request_id": job.Request.ID}, 409)
	if !bytes.Contains(call("read_draft", map[string]any{"grant_id": job.Grant.ID, "request_id": job.Request.ID}, 200), []byte("Public answer.")) || turns != 0 {
		t.Fatal("read must not invoke a model")
	}
	call("revoke_answers", map[string]any{"grant_id": job.Grant.ID}, 200)
	call("read_draft", map[string]any{"grant_id": job.Grant.ID, "request_id": job.Request.ID}, 409)
	if !bytes.Contains(call("draft_answer", map[string]any{"scope": preview.Scope, "request_id": job.Request.ID}, 200), []byte("Public answer.")) || turns != 1 {
		t.Fatal("missing one-shot draft")
	}
	call("draft_answer", map[string]any{"scope": preview.Scope, "request_id": uuid.NewString()}, 409)
	if turns != 1 {
		t.Fatal("unscoped model call")
	}
}

func TestProjectChannelSetupWithoutStartupConfiguration(t *testing.T) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "team", EndpointID: "local", UserPublicID: "member", CanRead: true, CanWrite: true, CanExecute: true}
	project, err := store.Apply(t.Context(), meta.PersonalOwner(), "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Local", WorkerAgents: []string{"codex"}})
	if err != nil {
		t.Fatal(err)
	}
	server, origin := newFSFileTestServer(t, t.TempDir(), meta, nil)
	defer server.Close()
	server.projects = store
	server.projectChannels, err = projectchannels.Load("", store)
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest("GET", projectPath+"/"+project+"/channels", nil)
	request.Header.Set("Origin", origin)
	request.Header.Set(projectScopeHeader, project)
	response := httptest.NewRecorder()
	server.serveHTTP(response, request)
	if response.Code != 200 || string(decodeFSAPIEnvelope(t, response).Data) != "[]" {
		t.Fatalf("new project cannot configure channels: %d", response.Code)
	}
}

func TestProjectChannelHTTPExplicitBindingAndRevocation(t *testing.T) {
	ctx := t.Context()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	meta := session.Meta{NamespacePublicID: "team", EndpointID: "local", UserPublicID: "member", CanRead: true, CanWrite: true, CanExecute: true}
	owner := meta.PersonalOwner()
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Test"})
	if err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	secret := uuid.NewString()
	config := filepath.Join(t.TempDir(), "channels.json")
	data, err := json.Marshal(map[string]any{"port": 21420, "connections": []any{map[string]any{
		"id": "books", "app_id": "app", "platform": "feishu", "tenant": "team", "bot": "reader",
		"app_secret": secret, "verification_token": secret, "encrypt_key": secret,
		"routes": []any{map[string]any{"project_id": project, "source": "group", "senders": []string{"editor"}}},
	}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(config, data, 0600); err != nil {
		t.Fatal(err)
	}
	gateway, err := projectchannels.Load(config, store)
	if err != nil {
		t.Fatal(err)
	}
	call := func(actor session.Meta, selector string, input any, status int) []byte {
		t.Helper()
		server, origin := newFSFileTestServer(t, t.TempDir(), actor, nil)
		defer server.Close()
		server.projects, server.projectChannels = store, gateway
		method := http.MethodGet
		var encoded []byte
		if input != nil {
			method = http.MethodPost
			encoded, _ = json.Marshal(input)
		}
		request := httptest.NewRequest(method, projectPath+"/"+project+"/channels", bytes.NewReader(encoded))
		request.Header.Set("Origin", origin)
		request.Header.Set(projectScopeHeader, selector)
		request.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		server.serveHTTP(response, request)
		if response.Code != status || bytes.Contains(response.Body.Bytes(), []byte(secret)) {
			t.Fatalf("status %d, want %d; response must not include credentials", response.Code, status)
		}
		return decodeFSAPIEnvelope(t, response).Data
	}
	call(meta, "", nil, 404)
	foreign := meta
	foreign.UserPublicID = "other"
	call(foreign, project, nil, 404)
	var rows []projectchannels.Channel
	if err := json.Unmarshal(call(meta, project, nil, 200), &rows); err != nil || len(rows) != 1 || rows[0].Role != "" {
		t.Fatal(rows, err)
	}
	input := map[string]any{"channel_id": rows[0].ID, "action": "configure", "revision": 0, "role_id": workspace.Roles[0].ID}
	restricted := meta
	restricted.CanExecute = false
	call(restricted, project, input, 403)
	call(meta, uuid.NewString(), input, 404)
	call(meta, project, input, 200)
	call(meta, project, input, 409)
	if err := json.Unmarshal(call(meta, project, nil, 200), &rows); err != nil || rows[0].Role != workspace.Roles[0].ID || rows[0].Revision != 1 {
		t.Fatal(rows, err)
	}
	input["role_id"], input["revision"] = "", 1
	call(meta, project, input, 200)
	if _, err := store.Apply(ctx, owner, project, "archive", "", projects.Change{RequestID: uuid.NewString(), Revision: 1}); err != nil {
		t.Fatal(err)
	}
	call(meta, project, nil, 404)
}
