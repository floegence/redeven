package appserver

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"testing"
	"testing/fstest"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestPortableModelAdminExportApplyRestore(t *testing.T) {
	path := writeTestConfigWithAI(t)
	cfg, err := config.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	svc, err := ai.NewService(ai.Options{StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", Config: cfg.AI})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	const channel = "model-owner"
	admin := true
	srv, err := New(Options{Backend: &stubBackend{}, DistFS: fstest.MapFS{"env/index.html": {Data: []byte("env")}}, ListenAddr: "127.0.0.1:0", ConfigPath: path, AIServiceProvider: newStaticAIServiceProvider(svc), ResolveSessionMeta: func(id string) (*session.Meta, bool) {
		return resolveMetaForTest(channel, session.Meta{CanAdmin: admin, CanRead: true})(id)
	}})
	if err != nil {
		t.Fatal(err)
	}
	original := cfg.AI.Providers[0]
	const secret = "test-secret-never-export"
	if err = srv.secrets.SetAIProviderAPIKey(original.ID, secret); err != nil {
		t.Fatal(err)
	}
	call := func(body string, status int) json.RawMessage {
		t.Helper()
		response := performServerRequest(srv, http.MethodPost, "/_redeven_proxy/api/ai/model-profile", envOriginWithChannel(channel), body)
		if response.Code != status || bytes.Contains(response.Body.Bytes(), []byte(secret)) {
			t.Fatalf("unexpected status %d (expected %d) or secret disclosure", response.Code, status)
		}
		var result struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result.Data
	}
	admin = false
	call(`{"action":"export"}`, 403)
	admin = true
	raw := call(`{"action":"export"}`, 200)
	if _, err := config.DecodeModelFile(raw); err != nil {
		t.Fatal(err)
	}
	example, err := os.ReadFile("../../../examples/flower-model-profile.json")
	if err != nil {
		t.Fatal(err)
	}
	cmd := modelFileCommand{Action: "diff", ModelChange: config.ModelChange{Mode: "replace", File: example}}
	run := func(status int) config.ModelPreview {
		t.Helper()
		body, _ := json.Marshal(cmd)
		data := call(string(body), status)
		var result config.ModelPreview
		if status == 200 {
			if err := json.Unmarshal(data, &result); err != nil {
				t.Fatal(err)
			}
		}
		return result
	}
	preview := run(200)
	cmd.Action = "apply"
	run(409)
	cmd.Revision = preview.Revision
	run(200)
	run(409)
	if err := srv.secrets.SetAIProviderAPIKey("team", secret); err != nil {
		t.Fatal(err)
	}
	cmd = modelFileCommand{Action: "diff", ModelChange: config.ModelChange{Mode: "restore"}}
	result := run(200)
	cmd.Revision = result.Revision
	cmd.Action = "apply"
	run(200)
	reopened, err := config.Load(path)
	if err != nil || reopened.AI.CurrentModelID != cfg.AI.CurrentModelID {
		t.Fatal("failed to restore original profile", err)
	}
	key, found, err := srv.secrets.GetAIProviderAPIKey(original.ID)
	if err != nil || !found || key != secret {
		t.Fatal("lost original credential")
	}
	if _, ok := reopened.AI.RetiredModelBindings["team"]; !ok {
		t.Fatal("lost credential binding after restore")
	}
	if exported := call(`{"action":"export"}`, 200); bytes.Contains(exported, []byte("retired_model_bindings")) || bytes.Contains(exported, []byte("gateway.example")) {
		t.Fatal("exposed retired binding in export")
	}
	cmd = modelFileCommand{Action: "diff", ModelChange: config.ModelChange{Mode: "replace", File: bytes.ReplaceAll(example, []byte("gateway.example"), []byte("different.example"))}}
	run(400)
	text := string(example)
	cmd.File, cmd.FileText = nil, &text
	cmd.Revision = run(200).Revision
	cmd.Action = "apply"
	run(200)
	key, found, err = srv.secrets.GetAIProviderAPIKey("team")
	if err != nil || !found || key != secret {
		t.Fatal("original connection could not reuse its locally bound credential")
	}
}
