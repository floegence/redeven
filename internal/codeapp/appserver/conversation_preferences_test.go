package appserver

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestServer_ConversationPreferencesPermissionsStrictJSONAndConflict(t *testing.T) {
	svc, err := ai.NewService(ai.Options{StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: "deepseek/deepseek-v4-flash", Providers: []config.AIProvider{{ID: "deepseek", Type: "deepseek", Models: []config.AIProviderModel{{ModelName: "deepseek-v4-flash"}}}}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	const channel = "ch_conversation_preferences"
	meta := session.Meta{NamespacePublicID: "ns", EndpointID: "env", UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true}
	srv, err := New(Options{ConfigPath: writeTestConfigWithAI(t), Backend: &stubBackend{}, DistFS: fstest.MapFS{"env/index.html": {Data: []byte("env")}, "inject.js": {Data: []byte("inject")}}, ListenAddr: "127.0.0.1:0", AIServiceProvider: newStaticAIServiceProvider(svc), ResolveSessionMeta: func(id string) (*session.Meta, bool) { copy := meta; copy.ChannelID = id; return &copy, id == channel }})
	if err != nil {
		t.Fatal(err)
	}
	path := "/_redeven_proxy/api/ai/conversation_preferences"
	request := func(method, body string, want int) map[string]any {
		t.Helper()
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		req.Header.Set("Origin", envOriginWithChannel(channel))
		rr := httptest.NewRecorder()
		srv.serveHTTP(rr, req)
		if rr.Code != want {
			t.Fatalf("%s %s: status=%d want=%d body=%s", method, body, rr.Code, want, rr.Body.String())
		}
		var envelope map[string]any
		if err := json.Unmarshal(rr.Body.Bytes(), &envelope); err != nil {
			t.Fatal(err)
		}
		data, _ := envelope["data"].(map[string]any)
		return data
	}
	if data := request(http.MethodGet, "", http.StatusOK); data["revision"] != float64(0) || data["composer_predictions"] != true {
		t.Fatalf("initial=%v", data)
	}
	for _, body := range []string{`{"expected_revision":0,"unknown":true}`, `{"expected_revision":0} {}`, `{"model_id":"deepseek/deepseek-v4-flash"}`, `{"expected_revision":null,"model_id":"deepseek/deepseek-v4-flash"}`, `{"expected_revision":0}`} {
		request(http.MethodPatch, body, http.StatusBadRequest)
	}
	data := request(http.MethodPatch, `{"expected_revision":0,"model_id":"deepseek/deepseek-v4-flash"}`, http.StatusOK)
	if data["revision"] != float64(1) || data["composer_predictions"] != true || data["model_id"] != "deepseek/deepseek-v4-flash" {
		t.Fatalf("saved=%v", data)
	}
	request(http.MethodPatch, `{"expected_revision":0,"model_id":"deepseek/deepseek-v4-flash"}`, http.StatusConflict)
	data = request(http.MethodPatch, `{"expected_revision":1,"composer_predictions":true}`, http.StatusOK)
	if data["composer_predictions"] != true || data["model_id"] != "deepseek/deepseek-v4-flash" || data["revision"] != float64(2) {
		t.Fatalf("enable=%v", data)
	}
	request(http.MethodPatch, `{"expected_revision":1,"composer_predictions":false}`, http.StatusConflict)
	preferencesPath := path
	path = "/_redeven_proxy/api/ai/threads/test/composer-prediction"
	for _, body := range []string{`{"instruction":"injected"}`, `{} {}`, `{"expected_turn_id":"` + strings.Repeat("t", 4100) + `"}`} {
		request(http.MethodPost, body, http.StatusBadRequest)
	}
	th, err := svc.CreateThread(t.Context(), &meta, "Empty conversation", "deepseek/deepseek-v4-flash", config.AIPermissionReadonly, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path = "/_redeven_proxy/api/ai/threads/" + th.ThreadID + "/composer-prediction"
	// Workspace preparation advances the settings revision after creation.
	th, err = svc.GetThread(t.Context(), &meta, th.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	req, err := json.Marshal(ai.ComposerPredictionRequest{ExpectedTurnID: "absent", ExpectedRunID: "absent", ExpectedSettingsRevision: th.SettingsRevision})
	if err != nil {
		t.Fatal(err)
	}
	request(http.MethodPost, string(req), http.StatusConflict)
	manual := strings.TrimSuffix(string(req), "}") + `,"trigger":"manual","request_id":"test-1","draft":{"before_cursor":"` + strings.Repeat("x", 4500) + `","after_cursor":""}}`
	request(http.MethodPost, manual, http.StatusConflict)
	for _, bad := range []string{strings.Replace(manual, "manual", "silent", 1), strings.Replace(manual, "test-1", "", 1), strings.Replace(manual, "before_cursor", "prompt", 1), strings.Replace(manual, strings.Repeat("x", 4500), strings.Repeat("x", 50001), 1)} {
		request(http.MethodPost, bad, http.StatusBadRequest)
	}
	path = preferencesPath
	request(http.MethodPatch, `{"expected_revision":2,"composer_predictions":false}`, http.StatusOK)
	path = "/_redeven_proxy/api/ai/threads/" + th.ThreadID + "/composer-prediction"
	data = request(http.MethodPost, string(req), http.StatusOK)
	if v, ok := data["suggestion"]; !ok || v != nil || data["source_run_id"] != "absent" {
		t.Fatal("expected nullable response for opt-out")
	}
	meta.CanWrite = false
	request(http.MethodPost, `{}`, http.StatusForbidden)
	path = preferencesPath
	request(http.MethodGet, "", http.StatusOK)
	request(http.MethodPatch, `{"expected_revision":1,"model_id":"deepseek/deepseek-v4-flash"}`, http.StatusForbidden)
	meta.UserPublicID = "bob"
	if data := request(http.MethodGet, "", http.StatusOK); data["revision"] != float64(0) || data["model_id"] != nil || data["composer_predictions"] != true {
		t.Fatalf("cross-user preference=%v", data)
	}
	meta.CanRead = false
	request(http.MethodGet, "", http.StatusForbidden)
	path = "/_redeven_proxy/api/ai/global_rules"
	request(http.MethodGet, "", http.StatusForbidden)
	meta.CanRead = true
	doc := request(http.MethodGet, "", http.StatusOK)
	doc["text"] = "private rules"
	raw, _ := json.Marshal(doc)
	request(http.MethodPut, string(raw), http.StatusForbidden)
	meta.CanWrite = true
	request(http.MethodPut, string(raw), http.StatusOK)
	request(http.MethodPut, string(raw), http.StatusConflict)
	request(http.MethodPut, `{"revision":"wrong"}`, http.StatusBadRequest)
	meta.UserPublicID = "alice"
	if other := request(http.MethodGet, "", http.StatusOK); other["text"] != "" {
		t.Fatal("read another user's global rules")
	}
}
