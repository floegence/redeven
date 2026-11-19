package ai

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestPluginSendModelIsFrozenPerOriginalRequest(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "plugin.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	models := make(chan string, 8)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var wire struct {
			Model string            `json:"model"`
			Tools []json.RawMessage `json:"tools"`
		}
		if err := json.NewDecoder(r.Body).Decode(&wire); err != nil {
			t.Error(err)
			return
		}
		if len(wire.Tools) != 0 {
			models <- wire.Model
		}
		writeDeepSeekIntegrationTextResponseForModel(w, w.(http.Flusher), "test-response", wire.Model, "done")
	}))
	defer provider.Close()
	svc := newSendTurnTestServiceWithActivation(t, false, func(o *Options) {
		o.PluginFlower = store
		o.Config.Providers[0].BaseURL = provider.URL + "/v1"
		o.ResolveProviderAPIKey = func(string) (string, bool, error) { return "test", true, nil }
	})
	defer svc.Close()
	svc.SetPluginFlowerHost(&pluginFlowerTestHost{})
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "assistant"}
	b, err := store.Bind(t.Context(), owner, "assistant", "assistant", "fingerprint", []byte(`{"id":"assistant","instructions":"Answer questions.","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "saved", "Saved")
	if err != nil {
		t.Fatal(err)
	}
	send := func(key, model, effort string) error {
		args := map[string]any{"binding_id": b.ID, "conversation_id": c.ID, "request_id": key, "text": "hello"}
		if model != "" {
			args["model_id"] = model
		}
		if effort != "" {
			args["effort"] = effort
		}
		src := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fingerprint", Effect: capability.EffectExecute, TargetMethod: "agent.conversation.send"}
		_, err := svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args})
		return err
	}
	const alternate = "openai/gpt-4o-mini"
	if err := send("a", alternate, ""); err != nil {
		t.Fatal(err)
	}
	wantModel := func(want string) {
		t.Helper()
		select {
		case got := <-models:
			if got != want {
				t.Fatalf("provider received %q, want %q", got, want)
			}
		case <-time.After(5 * time.Second):
			t.Fatal("provider did not receive the turn")
		}
	}
	wantModel("gpt-4o-mini")
	if err := send("a", alternate, ""); err != nil {
		t.Fatalf("identical retry: %v", err)
	}
	for _, change := range [][2]string{{"", ""}, {alternate, "high"}} {
		if err := send("a", change[0], change[1]); !errors.Is(err, ErrTurnIdempotencyConflict) {
			t.Fatalf("changed selection: %v", err)
		}
	}
	if err := send("b", alternate, "nonexistent"); err == nil {
		t.Fatal("unsupported effort was admitted")
	}
	if err := send("c", "other/model", ""); err == nil {
		t.Fatal("unavailable model was admitted")
	}
	settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, c.ThreadID)
	if err != nil || settings.ModelID != "openai/gpt-5-mini" {
		t.Fatalf("changed default: %+v %v", settings, err)
	}
	record, err := svc.threadsDB.GetExecutionAuthority(t.Context(), pluginFlowerRequestKey(b.ID, c.ID, "send", "a"))
	var frozen frozenExecutionConfig
	if err != nil || record == nil || json.Unmarshal([]byte(record.ExecutionConfigJSON), &frozen) != nil || frozen.Model != alternate {
		t.Fatalf("lost selection for restart: %v", err)
	}
	if err := send("d", "", ""); err != nil {
		t.Fatal(err)
	}
	wantModel("gpt-5-mini")
}
