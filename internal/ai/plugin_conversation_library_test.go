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

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

type developmentLibraryTestHost struct{ *pluginFlowerTestHost }

func (*developmentLibraryTestHost) DevelopmentLibrary(context.Context, *session.Meta, capability.ExecutionBinding) (bool, error) {
	return true, nil
}

func (*developmentLibraryTestHost) AllowsLibraryRead(context.Context, *session.Meta, capability.ExecutionBinding) (bool, error) {
	return true, nil
}

func TestPublicWindowExposesToolStatusWithoutPayload(t *testing.T) {
	rows := publicFlowerMessages([]flruntime.ThreadItem{
		{ID: "hidden", Kind: flruntime.ThreadItemThinking, Text: "private reasoning"},
		{ID: "call", Ordinal: 2, TurnID: "turn", Kind: flruntime.ThreadItemTool, Text: "private raw output", Activity: &observation.ActivityItem{Status: observation.ActivityStatusWaiting, ToolName: "private method", Metadata: map[string]string{"arguments": "private parameters"}}},
	})
	if len(rows) != 1 || rows[0].ID != "call" || rows[0].Order != 2 || rows[0].Role != "tool" || rows[0].ToolStatus != "waiting" {
		t.Fatalf("unexpected projection: %+v", rows)
	}
	raw, err := json.Marshal(rows)
	if err != nil || strings.Contains(string(raw), "private") {
		t.Fatalf("non-public field in output: %s (%v)", raw, err)
	}
}

func TestPluginLibraryReadsOnlyGrantedOrdinaryMessages(t *testing.T) {
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "plugin.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			Model string `json:"model"`
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Error(err)
			return
		}
		writeDeepSeekIntegrationTextResponseForModel(w, w.(http.Flusher), "response", request.Model, "draft host reply")
	}))
	defer provider.Close()
	svc := newSendTurnTestServiceWithActivation(t, false, func(options *Options) {
		options.PluginFlower = store
		options.Config.Providers[0].BaseURL = provider.URL + "/v1"
		options.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	})
	defer svc.Close()
	host := &pluginFlowerTestHost{}
	svc.SetPluginFlowerHost(host)
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "reader"}
	b, err := store.Bind(t.Context(), owner, "reader", "reader", "fp", []byte(`{"id":"reader","instructions":"Read public messages.","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	managed, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "own", "Private plugin history")
	if err != nil {
		t.Fatal(err)
	}
	ordinary, err := svc.CreateThread(t.Context(), meta, "Ordinary history", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	other := *meta
	other.NamespacePublicID += "-other"
	foreign, err := svc.CreateThread(t.Context(), &other, "Foreign history", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	text := strings.Repeat("original message 界 ", 5000)
	_, err = svc.threadRuntime.Send(t.Context(), flruntime.SendInput{ThreadID: identity.ThreadID(ordinary.ThreadID), RequestKey: "initial", Input: flruntime.UserInput{Text: text}})
	if err != nil {
		t.Fatal(err)
	}
	call := func(method string, args map[string]any, permission string) (any, error) {
		args["binding_id"] = b.ID
		fields := map[string]any{"binding_id": b.ID}
		if id, ok := args["thread_id"]; ok {
			fields["thread_id"] = id
		}
		src := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Effect: capability.EffectRead, TargetMethod: "agent.conversation.library." + method, Permissions: capability.PermissionEvidence{Required: []string{permission}, Granted: []string{permission}}, Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: fields}}
		return svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args})
	}
	const permission = "agent.conversation.library.read"
	if _, err := call("list", map[string]any{}, "agent.conversation.read"); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("private binding read exposed the library: %v", err)
	}
	listed, err := call("list", map[string]any{}, permission)
	if err != nil {
		t.Fatal(err)
	}
	threads := listed.(libraryPage[libraryThread])
	if len(threads.Items) != 1 || threads.Items[0].ID != ordinary.ThreadID {
		t.Fatalf("unexpected titles: %+v", threads)
	}
	t.Run("development host substitutes its binding's own library", func(t *testing.T) {
		svc.SetPluginFlowerHost(&developmentLibraryTestHost{host})
		defer svc.SetPluginFlowerHost(host)
		out, err := call("list", map[string]any{}, permission)
		if err != nil {
			t.Fatal(err)
		}
		rows := out.(libraryPage[libraryThread]).Items
		if len(rows) != 0 {
			t.Fatalf("unexpected development library: %+v", rows)
		}
		for _, id := range []string{ordinary.ThreadID, foreign.ThreadID} {
			if _, err := call("get", map[string]any{"thread_id": id}, permission); !errors.Is(err, pluginflower.ErrUnavailable) {
				t.Fatalf("foreign thread admitted: %v", err)
			}
		}
		invoke := func(name string, effect capability.Effect, id string) (any, error) {
			args := map[string]any{"binding_id": b.ID, "title": "Development library", "request_id": "development-create"}
			fields := map[string]any{"binding_id": b.ID}
			if id != "" {
				args["thread_id"] = id
				fields["thread_id"] = id
			}
			src := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Effect: effect, TargetMethod: "agent.conversation.library." + name, Permissions: capability.PermissionEvidence{Granted: []string{permission, "agent.conversation.library.create", "agent.conversation.library.manage"}}, Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: fields}}
			src.Confirmation.Confirmed = true
			return svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args})
		}
		for _, name := range []string{"rename", "delete"} {
			effect := capability.EffectWrite
			if name == "delete" {
				effect = capability.EffectDelete
			}
			if _, err := invoke(name, effect, ordinary.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
				t.Fatalf("%s foreign thread: %v", name, err)
			}
		}
		created, err := invoke("create", capability.EffectWrite, "")
		if err != nil {
			t.Fatal(err)
		}
		id := created.(libraryThread).ID
		catalog := func(method, id string) (any, error) {
			args := map[string]any{"binding_id": b.ID, "agent": "host"}
			if id != "" {
				args["id"] = id
			}
			src := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Effect: capability.EffectRead, TargetMethod: "agent.conversation." + method, Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: map[string]any{"binding_id": b.ID}}}
			return svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args})
		}
		page, err := catalog("threads", "")
		if err != nil || len(page.(libraryPage[libraryThread]).Items) != 1 || page.(libraryPage[libraryThread]).Items[0].ID != id {
			t.Fatalf("unexpected host catalog: %v %v", page, err)
		}
		located, err := catalog("locate", id)
		if err != nil || located.(pluginThreadLocator).ID != id || located.(pluginThreadLocator).Origin != "host" {
			t.Fatalf("cannot locate created host thread: %v %v", located, err)
		}
		if _, err := catalog("locate", ordinary.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
			t.Fatalf("located native history from preview: %v", err)
		}
		send := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", Effect: capability.EffectExecute, TargetMethod: "agent.conversation.library.send", Permissions: capability.PermissionEvidence{Granted: []string{permission, "agent.conversation.library.send"}}, Target: capability.TargetDescriptor{Kind: "agent.conversation", Fields: map[string]any{"binding_id": b.ID, "thread_id": id}}}
		_, err = svc.InvokePluginFlower(t.Context(), meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: send}, Arguments: map[string]any{"binding_id": b.ID, "thread_id": id, "request_id": "preview-turn", "text": "Hello"}})
		if err != nil {
			t.Fatal(err)
		}
		deadline, cancel := context.WithTimeout(t.Context(), 10*time.Second)
		defer cancel()
		for {
			reply, err := call("result", map[string]any{"thread_id": id, "request_id": "preview-turn"}, permission)
			if err != nil {
				t.Fatal(err)
			}
			page := reply.(pluginReplyPage)
			if page.State == "completed" && page.Text != nil && *page.Text == "draft host reply" {
				break
			}
			if page.State == "failed" || deadline.Err() != nil {
				t.Fatalf("preview host reply: %+v", page)
			}
			time.Sleep(10 * time.Millisecond)
		}
		listed, err := call("list", map[string]any{}, permission)
		if err != nil || len(listed.(libraryPage[libraryThread]).Items) != 1 || listed.(libraryPage[libraryThread]).Items[0].ID != id {
			t.Fatalf("created library thread: %v %v", listed, err)
		}
		if _, err := invoke("rename", capability.EffectWrite, id); err != nil {
			t.Fatal(err)
		}
		if _, err := invoke("delete", capability.EffectDelete, id); err != nil {
			t.Fatal(err)
		}
	})
	for _, id := range []string{managed.ThreadID, foreign.ThreadID, "not-a-thread"} {
		if _, err := call("messages", map[string]any{"thread_id": id}, permission); !errors.Is(err, pluginflower.ErrUnavailable) {
			t.Fatalf("foreign membership disclosed: %v", err)
		}
	}
	listed, err = call("messages", map[string]any{"thread_id": ordinary.ThreadID, "limit": 50}, permission)
	if err != nil {
		t.Fatal(err)
	}
	msgs := listed.(libraryPage[libraryMessage])
	if len(msgs.Items) != 1 || msgs.Items[0].Role != "user" {
		t.Fatalf("missing public user message: %+v", msgs)
	}
	native, err := svc.GetFlowerHistoryPage(t.Context(), meta, ordinary.ThreadID, flruntime.ThreadItemPageInput{Limit: 50})
	if err != nil {
		t.Fatal(err)
	}
	if len(native.Items) == 0 || native.Items[0].ID != msgs.Items[0].ID || native.Items[0].Ordinal != msgs.Items[0].Order {
		t.Fatal("plugin history does not match the native item identity")
	}
	args := map[string]any{"thread_id": ordinary.ThreadID, "ref": msgs.Items[0].ID}
	var body strings.Builder
	pages := 0
	for {
		result, err := call("body", args, permission)
		if err != nil {
			t.Fatal(err)
		}
		chunk := result.(libraryBody)
		body.WriteString(chunk.Text)
		pages++
		if chunk.Next == "" {
			break
		}
		args["cursor"] = chunk.Next
	}
	if body.String() != text || pages < 2 {
		t.Fatalf("incomplete public body: %d bytes over %d pages", body.Len(), pages)
	}
	host.revoked.Store(true)
	if _, err := call("body", args, permission); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("revoked ref remained readable: %v", err)
	}
}
