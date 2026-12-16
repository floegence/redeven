package appserver

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strings"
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

func TestServerSandboxNetwork(t *testing.T) {
	const path = "/_redeven_proxy/api/ai/sandbox_network"
	state := t.TempDir()
	svc, err := ai.NewService(ai.Options{StateDir: state, AgentHomeDir: state, Shell: "/bin/sh", Config: appserverTestAIConfig()})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	provider := &controlledAIServiceProvider{service: svc, snapshot: AIReadinessSnapshot{State: AIReadinessReady}}
	user := session.Meta{CanRead: true, CanWrite: true, CanExecute: true}
	reader, origin := newAIReadinessTestServer(t, provider, user)
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodPost} {
		if res := serveAIReadinessTestRequest(reader, origin, method, path, nil); res.Code != 403 {
			t.Fatalf("non-admin %s status=%d", method, res.Code)
		}
	}
	if acquires, _, _ := provider.counts(); acquires != 0 {
		t.Fatal("service acquired before authorization")
	}
	user.CanAdmin = true
	admin, origin := newAIReadinessTestServer(t, provider, user)
	request := func(method, body string, want int) string {
		t.Helper()
		res := serveAIReadinessTestRequest(admin, origin, method, path, []byte(body))
		if res.Code != want || strings.Contains(res.Body.String(), "fixture-password") {
			t.Fatal("unexpected network response", method, res.Code)
		}
		return res.Body.String()
	}
	request(http.MethodGet, "", 200)
	for _, body := range []string{`{}`, `{"dns":"unknown","egress":"host"}`, `{"dns":"compatible","resolver":"https://127.0.0.1/dns-query","egress":"host"}`, `{"dns":"system","egress":"host","domain":"unrequested.example"}`, `{"dns":"system","egress":"host"}{}`} {
		request(http.MethodPut, body, 400)
		request(http.MethodPost, body, 400)
	}
	const config = `{"dns":"compatible","egress":"proxy","proxy":"http://127.0.0.1:8080","username":"fixture","password":"fixture-password","resolver":"https://1.1.1.1/dns-query"}`
	saved := request(http.MethodPut, config, 200)
	if !strings.Contains(saved, `"password_set":true`) || request(http.MethodGet, "", 200) != saved {
		t.Fatal("profile view mismatch")
	}
	request(http.MethodPut, config, 409)
	request(http.MethodPost, config, 409)
}
