//go:build floeterm_native

package appserver

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/terminal"
)

func TestSharedTerminalRetryHTTP(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, `{"error":{"message":"fixture rejection"}}`, http.StatusBadRequest)
	}))
	defer upstream.Close()
	cfg := appserverTestAIConfig()
	cfg.Providers[0].BaseURL = upstream.URL + "/v1"
	home := t.TempDir()
	host := terminal.NewManager("/bin/sh", home, t.TempDir(), slog.Default())
	defer host.Cleanup()
	service, err := ai.NewService(ai.Options{Config: cfg, StateDir: t.TempDir(), AgentHomeDir: home, Shell: "/bin/sh", SharedShells: host,
		ResolveProviderAPIKey: func(string) (string, bool, error) { return "sk-test", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	meta := session.Meta{EndpointID: "env", NamespacePublicID: "namespace", UserPublicID: "user", ChannelID: "local-ui", CanRead: true, CanWrite: true, CanExecute: true,
		FloeApp: "com.floegence.redeven.agent", LocalEntry: &session.LocalEntryLease{Current: func() bool { return true }}}
	srv, err := New(Options{Backend: &stubBackend{}, ListenAddr: "127.0.0.1:0", DistFS: fstest.MapFS{"env/index.html": {Data: []byte("env")}, "inject.js": {}},
		AIServiceProvider: newStaticAIServiceProvider(service), ConfigPath: writeTestConfig(t), ResolveSessionMeta: resolveMetaForTest(meta.ChannelID, meta)})
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	shell, err := host.CreateSharedShell(ctx, &meta, "", "Original", home)
	if err != nil {
		t.Fatal(err)
	}
	ack, err := service.SendUserTurn(ctx, &meta, ai.SendUserTurnRequest{SubmissionMode: "steer",
		Create: &ai.CreateThreadRequest{ClientRequestID: "wire-terminal-retry", ModelID: cfg.CurrentModelID, PermissionType: config.AIPermissionFullAccess},
		Input:  ai.RunInput{Text: "private original question"}, TerminalShare: &ai.TerminalShareIntent{Terminal: shell.ID, Input: true}})
	if err != nil {
		t.Fatal(err)
	}
	failed := func(previous string) ai.RetryThreadRequest {
		t.Helper()
		for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
			detail, err := service.GetFlowerThreadDetail(ctx, &meta, ack.ThreadID)
			if err != nil {
				t.Fatal(err)
			}
			if detail.Thread.RunStatus == "failed" && detail.Current.TurnID.String() != previous {
				return ai.RetryThreadRequest{TurnID: detail.Current.TurnID, RunID: detail.Current.RunID}
			}
		}
		t.Fatal("no provider failure")
		return ai.RetryThreadRequest{}
	}
	post := func(body string, want int) string {
		t.Helper()
		r := performServerRequest(srv, "POST", "/_redeven_proxy/api/ai/threads/"+ack.ThreadID+"/retry", envOriginWithChannel(meta.ChannelID), body)
		if r.Code != want || strings.Contains(r.Body.String(), "private original question") {
			t.Fatalf("HTTP %d want %d: %s", r.Code, want, r.Body)
		}
		return r.Body.String()
	}
	for _, body := range []string{`null`, `{} {}`, `{"terminal":{"mode":"without"}}`, `{"turn_id":"a","run_id":"b","terminal":{"mode":"share"}}`, `{"turn_id":"a","run_id":"b","terminal":{"mode":"without","input":true}}`, `{"force":true}`} {
		post(body, 400)
	}
	target := failed("")
	pinned, _ := json.Marshal(target)
	for _, body := range []string{"{}", string(pinned)} {
		var prompt struct {
			Code string                   `json:"error_code"`
			Data ai.TerminalRetryRequired `json:"data"`
		}
		if err := json.Unmarshal([]byte(post(body, 409)), &prompt); err != nil || prompt.Code != "TERMINAL_RETRY_REQUIRED" || prompt.Data.TurnID != target.TurnID || prompt.Data.RunID != target.RunID || len(prompt.Data.Targets) != 1 || prompt.Data.Targets[0].Terminal != shell.ID || !prompt.Data.Targets[0].Original {
			t.Fatalf("unexpected prompt: %+v %v", prompt, err)
		}
	}
	target.Terminal = &ai.TerminalRetryChoice{Mode: "share", Terminal: shell.ID, Input: true}
	decision, _ := json.Marshal(target)
	post(string(decision), 200)
	next := failed(target.TurnID.String())
	if strings.Contains(post(string(decision), 409), "TERMINAL_RETRY_REQUIRED") || failed("") != next {
		t.Fatal("stale choice reused")
	}
	next.Terminal = &ai.TerminalRetryChoice{Mode: "without"}
	without, _ := json.Marshal(next)
	post(string(without), 200)
	last := failed(next.TurnID.String())
	// A later ordinary retry no longer needs a terminal grant.
	post("{}", 200)
	failed(last.TurnID.String())
}
