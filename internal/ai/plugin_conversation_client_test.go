package ai

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

type pluginFlowerTestHost struct {
	revoked  atomic.Bool
	calls    atomic.Int32
	tools    []ToolDef
	onInvoke func() error
}

func (h *pluginFlowerTestHost) Validate(context.Context, *session.Meta, capability.ExecutionBinding) error {
	if h.revoked.Load() {
		return pluginflower.ErrUnavailable
	}
	return nil
}
func (h *pluginFlowerTestHost) Methods(_ context.Context, _ *session.Meta, _ capability.ExecutionBinding, names []string) ([]PluginFlowerMethod, error) {
	out := make([]PluginFlowerMethod, 0, len(h.tools))
	for index, tool := range h.tools {
		if index < len(names) {
			out = append(out, PluginFlowerMethod{Method: names[index], Tool: tool})
		}
	}
	return out, nil
}
func (h *pluginFlowerTestHost) Invoke(context.Context, *session.Meta, capability.ExecutionBinding, string, map[string]any) (any, error) {
	h.calls.Add(1)
	if h.onInvoke != nil {
		if err := h.onInvoke(); err != nil {
			return nil, err
		}
	}
	return map[string]any{"completed": true}, nil
}

func TestPluginFlowerClientCatalogHasTypedClosedSchemas(t *testing.T) {
	catalog, err := PluginFlowerOperationCatalog()
	if err != nil {
		t.Fatal(err)
	}
	if len(catalog) != len(pluginFlowerClientOperations) {
		t.Fatal("incomplete operation schemas")
	}
	for _, op := range catalog {
		closed, _ := json.Marshal(op.InputSchema.AdditionalProperties)
		if op.InputSchema.Type != "object" || string(closed) != "false" {
			t.Errorf("open input schema: %s", op.Name)
		}
		if op.OutputSchema == nil {
			t.Errorf("missing output schema: %s", op.Name)
		}
	}
}

func TestPluginFlowerConversationObserverRestrictsBaselineEventsAndLateFrames(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	host := &pluginFlowerTestHost{}
	svc.SetPluginFlowerHost(host)
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-1"}
	binding, err := store.Bind(t.Context(), owner, "object", "assistant", "fingerprint", json.RawMessage(`{"id":"assistant","instructions":"","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	selected, selectedView, err := svc.OpenPluginConversation(t.Context(), meta, owner, binding.ID, "selected", "Selected")
	if err != nil {
		t.Fatal(err)
	}
	_, sibling, err := svc.OpenPluginConversation(t.Context(), meta, owner, binding.ID, "sibling", "Sibling private content")
	if err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fingerprint", Effect: capability.EffectRead}
	observer, err := svc.ObservePluginFlowerConversation(t.Context(), meta, owner, binding.ID, selected.ID, source)
	if err != nil {
		t.Fatal(err)
	}
	defer observer.Close()
	readCtx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	seen := false
	for {
		frame, err := observer.Next(readCtx)
		if err != nil {
			t.Fatal(err)
		}
		var envelope FlowerLiveStreamEnvelope
		if err := json.Unmarshal(frame.Data, &envelope); err != nil {
			t.Fatal(err)
		}
		for _, summary := range envelope.Summaries {
			if summary.ThreadID != selected.ThreadID {
				t.Fatalf("single-conversation baseline exposed sibling: %s", frame.Data)
			}
			seen = true
		}
		if envelope.BaselineComplete != nil && *envelope.BaselineComplete {
			break
		}
	}
	if !seen {
		t.Fatal("selected conversation missing from baseline")
	}
	svc.publishFlowerLiveSummary(meta.EndpointID, *sibling)
	svc.publishFlowerLiveSummary(meta.EndpointID, *selectedView)
	frame, err := observer.Next(readCtx)
	if err != nil || strings.Contains(string(frame.Data), sibling.ThreadID) || !strings.Contains(string(frame.Data), selected.ThreadID) {
		t.Fatalf("invalid selected event: %+v %v", frame, err)
	}
	// Revocation is checked at Next, even if a formerly valid frame is queued.
	svc.publishFlowerLiveSummary(meta.EndpointID, *selectedView)
	host.revoked.Store(true)
	if frame, err := observer.Next(readCtx); err == nil || frame != nil {
		t.Fatalf("revoked observer returned a queued frame: %+v %v", frame, err)
	}
}
func TestPluginFlowerClientRejectsCrossBindingAndWrongEffects(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	host := &pluginFlowerTestHost{}
	svc.SetPluginFlowerHost(host)
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-1"}
	profile := json.RawMessage(`{"id":"assistant","instructions":"Use the current object","methods":[]}`)
	first, err := store.Bind(t.Context(), owner, "one", "assistant", "fingerprint", profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.Bind(t.Context(), owner, "two", "assistant", "fingerprint", profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, first.ID, "main", "One")
	if err != nil {
		t.Fatal(err)
	}
	foreign, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, second.ID, "main", "Two")
	if err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fingerprint", Effect: capability.EffectRead}
	request := func(effect, operation, id string) (json.RawMessage, error) {
		raw, _ := json.Marshal(pluginThreadInput[pluginEmpty]{ThreadID: id})
		return svc.PluginFlowerClient(t.Context(), meta, owner, first.ID, source, PluginFlowerClientProtocol, effect, operation, raw)
	}
	raw, err := request("read", "thread.get", c.ThreadID)
	if err != nil || !strings.Contains(string(raw), c.ThreadID) {
		t.Fatalf("scoped read: %s %v", raw, err)
	}
	if _, err = request("read", "thread.get", foreign.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("cross binding read: %v", err)
	}
	for _, test := range []struct {
		thread string
		want   error
	}{{c.ThreadID, ErrFlowerToolPreviewNotFound}, {foreign.ThreadID, pluginflower.ErrUnavailable}} {
		raw, _ := json.Marshal(pluginThreadInput[FlowerToolPreviewRequest]{ThreadID: test.thread, Input: FlowerToolPreviewRequest{TurnID: "turn", RunID: "run", ToolCallID: "call", RetainedOutput: true, Offset: 8000}})
		if _, err := svc.PluginFlowerClient(t.Context(), meta, owner, first.ID, source, PluginFlowerClientProtocol, "read", "tool.preview", raw); !errors.Is(err, test.want) {
			t.Fatalf("scoped page: %v; want %v", err, test.want)
		}
	}
	if _, err = request("read", "turn.retry", c.ThreadID); !errors.Is(err, ErrPluginFlowerProtocol) {
		t.Fatalf("effect confusion: %v", err)
	}
	if _, err = request("read", "http.request", c.ThreadID); !errors.Is(err, ErrPluginFlowerProtocol) {
		t.Fatalf("open proxy: %v", err)
	}
	if _, err := svc.PluginFlowerClient(t.Context(), meta, owner, first.ID, source, PluginFlowerClientProtocol, "read", "thread.get", json.RawMessage(`{"thread_id":"x","input":{},"owner":"forged"}`)); !errors.Is(err, pluginflower.ErrInvalid) {
		t.Fatalf("unknown field: %v", err)
	}
	host.revoked.Store(true)
	if _, err = request("read", "thread.get", c.ThreadID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("revoked read: %v", err)
	}
}
func TestPluginFlowerExecutionRetainsSourceAndRevokesChangedGrant(t *testing.T) {
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "flower.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	svc := newSendTurnTestServiceWithActivation(t, true, func(o *Options) { o.PluginFlower = store })
	defer svc.Close()
	host := &pluginFlowerTestHost{}
	svc.SetPluginFlowerHost(host)
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "plugin-1"}
	profile := json.RawMessage(`{"id":"assistant","instructions":"Use the current object","methods":[],"host_tools":["terminal_exec"]}`)
	b, err := store.Bind(t.Context(), owner, "one", "assistant", "fingerprint", profile, 0)
	if err != nil {
		t.Fatal(err)
	}
	c, _, err := svc.OpenPluginConversation(t.Context(), meta, owner, b.ID, "main", "One")
	if err != nil {
		t.Fatal(err)
	}
	source := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fingerprint", InvocationID: "original-source", Effect: capability.EffectExecute}
	ctx, err := svc.pluginInvocationContext(t.Context(), meta, owner, b.ID, source)
	if err != nil {
		t.Fatal(err)
	}
	request := SendUserTurnRequest{ThreadID: c.ThreadID, ClientRequestID: "retained-source", Model: "openai/gpt-5-mini", Options: RunOptions{PermissionType: "approval_required"}}
	if err := svc.persistExecutionAuthority(ctx, meta, c.ThreadID, request.ClientRequestID, "", "approval_required", request); err != nil {
		t.Fatal(err)
	}
	restored, err := svc.preparePluginFlowerRun(t.Context(), meta, c.ThreadID, request.ClientRequestID)
	if err != nil {
		t.Fatal(err)
	}
	if restored.authority.Source.InvocationID != "original-source" {
		t.Fatal("source was reconstructed")
	}
	if restored.allowsTool(ToolDef{Name: "terminal_exec"}) {
		t.Fatal("profile self-granted host execution")
	}
	if _, err := store.SetGrants(t.Context(), owner, b.ID, b.Revision, json.RawMessage(`{"host_tools":["terminal_exec"]}`)); err != nil {
		t.Fatal(err)
	}
	if err := restored.authorize(t.Context()); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("old execution survived changed grant: %v", err)
	}
	if _, err := svc.preparePluginFlowerRun(t.Context(), meta, c.ThreadID, request.ClientRequestID); !errors.Is(err, pluginflower.ErrUnavailable) {
		t.Fatalf("restart widened old authority: %v", err)
	}
}

func TestPluginFlowerPersistenceSchemasAcceptJSONValues(t *testing.T) {
	for name, raw := range map[string]string{
		"outbox.update": `{"records":[{"request_id":"request","revision":0,"value":{"requestId":"request","threadId":"__new_thread__","input":{"client_request_id":"request","prompt":"Once"}}}]}`,
		"draft.save":    `{"scope_id":"__new_thread__","thread_id":"","revision":0,"value":{"version":1,"draft":{"text":"Keep"},"files":[]}}`,
	} {
		schema, err := pluginFlowerClientOperations[name].inputSchema()
		if err != nil {
			t.Fatal(err)
		}
		resolved, err := schema.Resolve(nil)
		if err != nil {
			t.Fatal(err)
		}
		var value any
		if err = json.Unmarshal([]byte(raw), &value); err != nil {
			t.Fatal(err)
		}
		if err = resolved.Validate(value); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestPluginFlowerBinaryClientSchemasMatchJSONTransport(t *testing.T) {
	for _, sample := range []struct {
		operation string
		input     any
	}{
		{"upload.chunk", pluginUploadChunk{ID: "upload", Bytes: []byte{0, 255, 17, 0}}},
		{"draft.file.write", pluginflower.DraftFile{ScopeID: "thread-one", FileID: "file", Digest: strings.Repeat("a", 64), Size: 4, Bytes: []byte{0, 255, 17, 0}}},
	} {
		t.Run(sample.operation, func(t *testing.T) {
			operation := pluginFlowerClientOperations[sample.operation]
			schema, err := operation.inputSchema()
			if err != nil {
				t.Fatal(err)
			}
			resolved, err := schema.Resolve(nil)
			if err != nil {
				t.Fatal(err)
			}
			raw, _ := json.Marshal(sample.input)
			var value map[string]any
			_ = json.Unmarshal(raw, &value)
			if err := resolved.Validate(value); err != nil {
				t.Fatalf("encoding/json binary payload rejected: %v", err)
			}
			value["bytes"] = []any{float64(0), float64(255)}
			if err := resolved.Validate(value); err == nil {
				t.Fatal("numeric array accepted as canonical binary encoding")
			}
		})
	}
}
