package ai

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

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
	svc := newSendTurnTestServiceWithActivation(t, false, func(options *Options) { options.PluginFlower = store })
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
