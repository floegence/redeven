package appserver

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"testing"
	"testing/fstest"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
)

func TestServerWorkspaceAccess(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	state := t.TempDir()
	svc, err := ai.NewService(ai.Options{Logger: logger, StateDir: state, AgentHomeDir: state, Shell: "/bin/sh", Config: appserverTestAIConfig(), ResolveProviderAPIKey: func(string) (string, bool, error) { return "fixture", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := session.Meta{EndpointID: "env", NamespacePublicID: "ns", UserPublicID: "user", ChannelID: "channel", CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true}
	thread, err := svc.CreateThread(t.Context(), &meta, "workspace", "openai/gpt-5-mini", "workspace", "")
	if err != nil {
		t.Fatal(err)
	}
	server, err := New(Options{Logger: logger, Backend: &stubBackend{}, DistFS: fstest.MapFS{"env/index.html": {Data: []byte("<html>env</html>")}, "inject.js": {Data: []byte(" ")}}, ListenAddr: "127.0.0.1:0", ConfigPath: writeTestConfigWithAI(t), ResolveSessionMeta: resolveMetaForTest(meta.ChannelID, meta), AIServiceProvider: newStaticAIServiceProvider(svc)})
	if err != nil {
		t.Fatal(err)
	}
	path := "/_redeven_proxy/api/ai/threads/" + thread.ThreadID + "/workspace-access"
	origin := envOriginWithChannel(meta.ChannelID)
	const add = `{"action":"add","grant":{"kind":"connect","value":"example.com:443"}}`
	if got := performServerRequest(server, http.MethodPatch, path, "https://unknown.example.com", add); got.Code < 400 {
		t.Fatal("unknown origin accepted")
	}
	for _, bad := range []string{`null`, add + ` {}`, `{"action":"add","host_execution":true}`, `{"action":"add","grant":{"kind":"connect","value":"127.0.0.1:8000"}}`} {
		if got := performServerRequest(server, http.MethodPatch, path, origin, bad); got.Code < 400 {
			t.Fatal("invalid grant accepted", bad)
		}
	}
	for _, check := range []struct {
		body  string
		count int
	}{{"", 0}, {add, 1}, {add, 1}, {"", 1}, {`{"action":"clear"}`, 0}, {"", 0}} {
		method := http.MethodPatch
		if check.body == "" {
			method = http.MethodGet
		}
		got := performServerRequest(server, method, path, origin, check.body)
		var result struct {
			OK   bool
			Data ai.WorkspaceAccessView
		}
		if got.Code != 200 || json.Unmarshal(got.Body.Bytes(), &result) != nil || !result.OK || len(result.Data.Grants) != check.count || result.Data.Directory == "" || result.Data.Directory != result.Data.Scratch {
			t.Fatalf("%s %d %s", method, got.Code, got.Body.String())
		}
	}
	for _, mode := range []string{"auto_approval", "workspace"} {
		body := `{"permission_type":"` + mode + `"}`
		if got := performServerRequest(server, http.MethodPatch, "/_redeven_proxy/api/ai/threads/"+thread.ThreadID, origin, body); got.Code != 200 {
			t.Fatal(got.Code, got.Body.String())
		}
		if got := performServerRequest(server, http.MethodPatch, path, origin, add); got.Code != 200 {
			t.Fatal(got.Code, got.Body.String())
		}
	}
	if err := svc.SetThreadPermissionType(t.Context(), &meta, thread.ThreadID, "readonly"); err != nil {
		t.Fatal(err)
	}
	if got := performServerRequest(server, http.MethodPatch, path, origin, add); got.Code < 400 {
		t.Fatal("wrong permission accepted")
	}
}
