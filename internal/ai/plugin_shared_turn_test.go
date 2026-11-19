package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestNativeAndPluginShareHistoryButNotExecutionAuthority(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "bindings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var wire map[string]any
		if err := json.NewDecoder(r.Body).Decode(&wire); err != nil {
			t.Error(err)
			return
		}
		raw, _ := json.Marshal(wire)
		if strings.Contains(string(raw), "private-plugin-instructions") {
			t.Error("injected plugin persona into ordinary conversation")
		}
		writeDeepSeekIntegrationTextResponseForModel(w, w.(http.Flusher), "response", wire["model"].(string), "public reply")
	}))
	defer provider.Close()
	s := newSendTurnTestServiceWithActivation(t, false, func(o *Options) {
		o.PluginFlower = store
		o.Config.Providers[0].BaseURL = provider.URL + "/v1"
		o.ResolveProviderAPIKey = func(string) (string, bool, error) { return "test", true, nil }
	})
	defer s.Close()
	host := &pluginFlowerTestHost{}
	s.SetPluginFlowerHost(host)
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "client"}
	b, err := store.Bind(t.Context(), owner, "client", "client", "fp", []byte(`{"id":"client","instructions":"private-plugin-instructions","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	ordinary, err := s.CreateThread(t.Context(), meta, "Original title", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	const read = "agent.conversation.library.read"
	const send = "agent.conversation.library.send"
	call := func(operation string, execute bool, args map[string]any, permissions ...string) (any, error) {
		t.Helper()
		args["binding_id"] = b.ID
		args["thread_id"] = ordinary.ThreadID
		effect := capability.EffectRead
		if execute {
			effect = capability.EffectExecute
		}
		src := capability.ExecutionBinding{Effect: effect, PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", TargetMethod: "agent.conversation.library." + operation, Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: map[string]any{"thread_id": ordinary.ThreadID, "binding_id": b.ID}}, Permissions: capability.PermissionEvidence{Granted: permissions, Required: permissions}}
		return s.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args})
	}
	args := map[string]any{"request_id": "once", "text": "shared question"}
	if _, err := call("send", true, args, read); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("read-only send: %v", err)
	}
	opened, err := call("get", false, map[string]any{}, read)
	if err != nil || opened.(libraryThread).ID != ordinary.ThreadID {
		t.Fatalf("open: %+v %v", opened, err)
	}
	before, err := call("window", false, map[string]any{}, read)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := call("send", true, args, read, send); err != nil {
		t.Fatal(err)
	}
	key := pluginFlowerRequestKey(b.ID, ordinary.ThreadID, "send", "once")
	restored, err := s.preparePluginFlowerRun(t.Context(), meta, ordinary.ThreadID, key)
	if err != nil || restored == nil {
		t.Fatalf("lost shared authority: %v", err)
	}
	if restored.allowsTool(ToolDef{Name: "terminal_exec"}) || restored.prompt() != "" {
		t.Fatal("shared send inherited ambient tools or profile")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	for {
		reply, e := call("result", false, map[string]any{"request_id": "once"}, read)
		if e != nil {
			t.Fatal(e)
		}
		p := reply.(pluginReplyPage)
		if p.State == "completed" {
			if p.Text == nil || *p.Text != "public reply" {
				t.Fatalf("reply: %+v", p)
			}
			alias := pluginflower.Conversation{BindingID: b.ID, ID: "pfs_selection", ThreadID: ordinary.ThreadID}
			same, e := s.originalPluginSendResult(ctx, meta, alias, pluginReplyInput{RequestID: "once"})
			if e != nil || same.Text == nil || *same.Text != *p.Text {
				t.Fatalf("one thread acquired a second send identity: %+v %v", same, e)
			}
			break
		}
		if p.State == "failed" || ctx.Err() != nil {
			t.Fatalf("send state: %s", p.State)
		}
		time.Sleep(10 * time.Millisecond)
	}
	changed, err := call("window", false, map[string]any{"after": before.(pluginPublicWindow).Cursor}, read)
	if err != nil {
		t.Fatal(err)
	}
	view := changed.(pluginPublicWindow).View
	if view == nil || len(view.Items) != 2 {
		t.Fatalf("unexpected public view: %+v", view)
	}
	native, err := s.GetFlowerHistoryPage(ctx, meta, ordinary.ThreadID, flruntime.ThreadItemPageInput{})
	if err != nil {
		t.Fatal(err)
	}
	if native.Items[len(native.Items)-1].ID != view.Items[1].ID {
		t.Fatal("native and plugin did not share an assistant item")
	}
	host.revoked.Store(true)
	if err := restored.authorize(ctx); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("shared send survived revocation: %v", err)
	}
	if _, err := call("window", false, map[string]any{}, read); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("revoked observer: %v", err)
	}
	if _, err := s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: ordinary.ThreadID, ClientRequestID: "native-after-revocation", Input: RunInput{Text: "native question"}, StorageGeneration: s.StorageGeneration()}); err != nil {
		t.Fatalf("native send inherited plugin revocation: %v", err)
	}
}
