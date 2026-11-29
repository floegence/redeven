package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redevplugin/v3/pkg/capability"
)

func TestTemporaryConversationSlowTurnContinuityAndCancellation(t *testing.T) {
	ctx := t.Context()
	entered := make(chan struct{}, 1)
	cancelled := make(chan struct{}, 1)
	release := make(chan struct{})
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		w.Header().Set("Content-Type", "text/event-stream")
		flush := w.(http.Flusher)
		if len(extractOpenAIToolNames(body)) == 0 {
			writeDeepSeekIntegrationTextResponse(w, flush, "title", "Board")
			return
		}
		if bytes.Contains(raw, []byte("END-THIS-GAME")) {
			if !bytes.Contains(raw, []byte("MOVE-AT-D4")) {
				t.Error("second turn lost the opponent's previous answer")
			}
			entered <- struct{}{}
			select {
			case <-r.Context().Done():
				cancelled <- struct{}{}
			case <-release:
			}
			return
		}
		if bytes.Contains(raw, []byte("FIRST-BOARD-PRIVATE")) {
			select {
			case <-time.After(31 * time.Second):
			case <-r.Context().Done():
				return
			}
			writeDeepSeekIntegrationTextResponse(w, flush, "first", "MOVE-AT-D4")
			return
		}
		writeDeepSeekIntegrationTextResponse(w, flush, "new", "new game")
	}))
	defer provider.Close()
	defer close(release)
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "bindings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	s := newSendTurnTestServiceWithActivation(t, false, func(o *Options) {
		o.PluginFlower = store
		o.PluginFlowerHost = &pluginFlowerTestHost{}
		o.Config = &config.AIConfig{CurrentModelID: "test/deepseek-flash", Providers: []config.AIProvider{{ID: "test", Type: "deepseek", BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}}}}
		o.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
		o.ProviderRequestTimeoutPolicy.MaxAttemptDuration = time.Minute
		o.ProviderRequestTimeoutPolicy.FirstOutputTimeout = time.Minute
		o.ProviderRequestTimeoutPolicy.IdleTimeout = time.Minute
	})
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "game"}
	b, e := store.Bind(ctx, owner, "board", "opponent", "release", json.RawMessage(`{"id":"opponent","instructions":"Play","methods":[]}`), 0)
	if e != nil {
		t.Fatal(e)
	}
	life, end := context.WithCancel(ctx)
	defer end()
	call := func(method string, args map[string]any) (any, error) {
		args["binding_id"] = b.ID
		src := capability.ExecutionBinding{InvocationID: "demo-" + method, SurfaceInstanceID: "browser", BridgeChannelID: "gateway", PluginInstanceID: "game", ActiveFingerprint: "release", TargetMethod: "agent.conversation." + method, Effect: capability.EffectExecute}
		return s.InvokePluginFlowerSurface(ctx, meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args}, life)
	}
	opened, e := call("open", map[string]any{"key": "board", "lifetime": "temporary"})
	if e != nil {
		t.Fatal(e)
	}
	id := opened.(PluginFlowerConversation).ID
	send := func(req, text string) {
		start := time.Now()
		if _, e := call("send", map[string]any{"conversation_id": id, "request_id": req, "text": text}); e != nil {
			t.Fatal(e)
		}
		if time.Since(start) > 5*time.Second {
			t.Fatal("send waited for model completion")
		}
	}
	send("first", "FIRST-BOARD-PRIVATE")
	deadline := time.Now().Add(time.Minute)
	after := ""
	seen := false
	for time.Now().Before(deadline) {
		out, e := call("events.read", map[string]any{"conversation_id": id, "after": after})
		if e != nil {
			t.Fatal(e)
		}
		raw, _ := json.Marshal(out)
		var page struct{ Events []PluginFlowerEvent }
		_ = json.Unmarshal(raw, &page)
		for _, event := range page.Events {
			after = event.Cursor
			seen = seen || strings.Contains(event.DetailsJSON, "MOVE-AT-D4")
		}
		if seen {
			break
		}
	}
	if !seen {
		t.Fatal("slow response did not arrive")
	}
	send("second", "END-THIS-GAME")
	select {
	case <-entered:
	case <-time.After(8 * time.Second):
		t.Fatal("second request was not dispatched")
	}
	if _, e = call("close", map[string]any{"conversation_id": id}); e != nil {
		t.Fatal(e)
	}
	select {
	case <-cancelled:
	case <-time.After(8 * time.Second):
		t.Fatal("closing did not cancel provider request")
	}
	if v, e := call("open", map[string]any{"key": "board", "lifetime": "temporary"}); e != nil || v.(PluginFlowerConversation).ID == id {
		t.Fatalf("fresh game: %v %v", v, e)
	}
	if e = filepath.WalkDir(s.stateDir, func(path string, d os.DirEntry, e error) error {
		if e != nil || d.IsDir() {
			return e
		}
		if !strings.Contains(path, "sqlite") {
			return nil
		}
		raw, e := os.ReadFile(path)
		if e == nil && (bytes.Contains(raw, []byte("FIRST-BOARD-PRIVATE")) || bytes.Contains(raw, []byte("MOVE-AT-D4"))) {
			return fmt.Errorf("conversation content persisted in %s", path)
		}
		return e
	}); e != nil {
		t.Fatal(e)
	}
}

func TestTemporaryForkPreservesPersonaAfterSourceCloses(t *testing.T) {
	const private = "private-role-instructions-only"
	var hostCalls, pluginCalls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		var body struct {
			Model string `json:"model"`
		}
		if err := json.Unmarshal(raw, &body); err != nil {
			t.Error(err)
			return
		}
		if bytes.Contains(raw, []byte("host-fork-question")) {
			hostCalls.Add(1)
			if bytes.Contains(raw, []byte(private)) {
				t.Error("host fork received plugin instructions")
			}
		}
		if bytes.Contains(raw, []byte("binding-fork-question")) && bytes.Contains(raw, []byte(private)) {
			pluginCalls.Add(1)
		}
		writeDeepSeekIntegrationTextResponseForModel(w, w.(http.Flusher), "answer", body.Model, "answer")
	}))
	defer provider.Close()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "bindings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	s := newSendTurnTestServiceWithActivation(t, false, func(o *Options) {
		o.PluginFlower = store
		o.PluginFlowerHost = &pluginFlowerTestHost{}
		o.Config.Providers[0].BaseURL = provider.URL + "/v1"
		o.ResolveProviderAPIKey = func(string) (string, bool, error) { return "fixture", true, nil }
	})
	defer s.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	meta := testSendTurnMeta()
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "client"}
	b, err := store.Bind(ctx, owner, "client", "role", "fp", []byte(`{"id":"role","instructions":"`+private+`","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	invoke := func(method string, effect capability.Effect, args map[string]any) (any, error) {
		args["binding_id"] = b.ID
		src := capability.ExecutionBinding{PluginInstanceID: owner.Installation, ActiveFingerprint: "fp", SurfaceInstanceID: "surface", BridgeChannelID: "channel", TargetMethod: "agent.conversation." + method, Effect: effect}
		return s.InvokePluginFlowerSurface(ctx, meta, capability.Invocation{Arguments: args, Execution: capability.ExecutionContext{ExecutionBinding: src}}, ctx)
	}
	call := func(method string, effect capability.Effect, args map[string]any) any {
		t.Helper()
		v, err := invoke(method, effect, args)
		if err != nil {
			t.Fatalf("%s: %v", method, err)
		}
		return v
	}
	for _, role := range []string{"host", "binding"} {
		args := map[string]any{"key": role, "lifetime": "temporary"}
		if role == "host" {
			args["agent"] = role
		}
		source := call("open", capability.EffectWrite, args).(PluginFlowerConversation)
		fork := call("fork", capability.EffectWrite, map[string]any{"conversation_id": source.ID, "key": role + "-branch", "request_id": "fork"}).(PluginFlowerConversation)
		call("close", capability.EffectWrite, map[string]any{"conversation_id": source.ID})
		args["key"] = role + "-branch"
		if reopened := call("open", capability.EffectWrite, args).(PluginFlowerConversation); reopened.ID != fork.ID {
			t.Fatal("fork creation key changed identity")
		}
		if role == "host" {
			delete(args, "agent")
		} else {
			args["agent"] = "host"
		}
		if _, err := invoke("open", capability.EffectWrite, args); !errors.Is(err, pluginflower.ErrConflict) {
			t.Fatalf("reopened fork with different persona: %v", err)
		}
		items := call("threads", capability.EffectRead, map[string]any{"agent": role}).(libraryPage[libraryThread]).Items
		if len(items) != 1 || items[0].ID != fork.ID || fork.Lifetime != "temporary" {
			t.Fatalf("%s fork: %+v %+v", role, fork, items)
		}
		call("send", capability.EffectExecute, map[string]any{"conversation_id": fork.ID, "request_id": "send", "text": role + "-fork-question"})
		for {
			page := call("result", capability.EffectRead, map[string]any{"conversation_id": fork.ID, "request_id": "send"}).(pluginReplyPage)
			if page.State == "completed" && page.Text != nil && *page.Text == "answer" {
				break
			}
			if page.State == "failed" || page.State == "cancelled" || ctx.Err() != nil {
				t.Fatalf("%s fork: %+v", role, page)
			}
			time.Sleep(10 * time.Millisecond)
		}
	}
	if hostCalls.Load() == 0 || pluginCalls.Load() == 0 {
		t.Fatalf("provider did not receive both roles: host=%d plugin=%d", hostCalls.Load(), pluginCalls.Load())
	}
}

func TestTemporaryConversationWindowIsolationAndRetirement(t *testing.T) {
	ctx := t.Context()
	meta := testSendTurnMeta()
	store, err := pluginflower.Open(filepath.Join(t.TempDir(), "bindings.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	s := newSendTurnTestServiceWithActivation(t, false, func(o *Options) { o.PluginFlower = store; o.PluginFlowerHost = &pluginFlowerTestHost{} })
	owner := pluginflower.Owner{User: meta.UserPublicID, Environment: meta.EndpointID, Installation: "game"}
	b, err := store.Bind(ctx, owner, "game", "opponent", "release", json.RawMessage(`{"id":"opponent","instructions":"Play","methods":[]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	a, closeA := context.WithCancel(ctx)
	defer closeA()
	other, closeOther := context.WithCancel(ctx)
	defer closeOther()
	call := func(life context.Context, surface, method string, args map[string]any) (any, error) {
		args["binding_id"] = b.ID
		src := capability.ExecutionBinding{SurfaceInstanceID: surface, BridgeChannelID: surface + "-bridge", PluginInstanceID: "game", ActiveFingerprint: "release", TargetMethod: "agent.conversation." + method}
		if method == "client.read" || method == "get" || method == "events.read" {
			src.Effect = capability.EffectRead
		}
		return s.InvokePluginFlowerSurface(ctx, meta, capability.Invocation{Execution: capability.ExecutionContext{ExecutionBinding: src}, Arguments: args}, life)
	}
	open := func(life context.Context, surface string) string {
		v, e := call(life, surface, "open", map[string]any{"key": "board", "lifetime": "temporary"})
		if e != nil {
			t.Fatal(e)
		}
		snapshot := v.(PluginFlowerConversation)
		if snapshot.Lifetime != "temporary" {
			t.Fatal(snapshot)
		}
		return snapshot.ID
	}
	first := open(a, "a")
	hostThread, e := call(a, "a", "open", map[string]any{"key": "temporary-host", "agent": "host", "lifetime": "temporary", "title": "Session notes"})
	if e != nil {
		t.Fatal(e)
	}
	hostID := hostThread.(PluginFlowerConversation).ID
	if _, e := call(a, "a", "open", map[string]any{"key": "temporary-host", "lifetime": "temporary"}); !errors.Is(e, pluginflower.ErrConflict) {
		t.Fatalf("same creation key changed roles: %v", e)
	}
	catalog, e := call(a, "a", "threads", map[string]any{"agent": "host"})
	if e != nil {
		t.Fatal(e)
	}
	items := catalog.(libraryPage[libraryThread]).Items
	if len(items) != 1 || items[0].ID != hostID {
		t.Fatalf("window host conversations = %+v", items)
	}
	foreign, e := call(other, "b", "threads", map[string]any{"agent": "host"})
	if e != nil || len(foreign.(libraryPage[libraryThread]).Items) != 0 {
		t.Fatalf("foreign window catalog = %v, %v", foreign, e)
	}
	if _, e = call(other, "b", "locate", map[string]any{"id": hostID}); !errors.Is(e, ErrPluginConversationClosed) {
		t.Fatalf("foreign temporary locator: %v", e)
	}
	sibling, e := call(a, "a", "open", map[string]any{"key": "other-board", "lifetime": "temporary"})
	if e != nil {
		t.Fatal(e)
	}
	siblingID := sibling.(PluginFlowerConversation).ID
	resolveInput, err := json.Marshal(pluginIDInput{ID: siblingID})
	if err != nil {
		t.Fatal(err)
	}
	resolved, err := call(a, "a", "client.read", map[string]any{"operation": "conversation.resolve", "protocol": PluginFlowerClientProtocol, "conversation_id": siblingID, "input_json": string(resolveInput)})
	if err != nil {
		t.Fatal(err)
	}
	var target pluginConversationIdentity
	if err := json.Unmarshal([]byte(resolved.(map[string]any)["output_json"].(string)), &target); err != nil {
		t.Fatal(err)
	}
	readInput, err := json.Marshal(pluginThreadInput[pluginEmpty]{ThreadID: target.ThreadID})
	if err != nil {
		t.Fatal(err)
	}
	opening, err := call(a, "a", "client.read", map[string]any{"operation": "thread.get", "protocol": PluginFlowerClientProtocol, "conversation_id": siblingID, "input_json": string(readInput)})
	if err != nil {
		t.Fatal(err)
	}
	var detail struct {
		Window FlowerHistoryWindow `json:"window"`
	}
	if err := json.Unmarshal([]byte(opening.(map[string]any)["output_json"].(string)), &detail); err != nil || detail.Window.ReadingPage == nil {
		t.Fatalf("temporary opening missing its committed reading page: %v", err)
	}
	live := func(op, id, input string) string {
		t.Helper()
		out, e := call(a, "a", "client.read", map[string]any{"operation": "live." + op, "protocol": PluginFlowerClientProtocol, "conversation_id": id, "input_json": input})
		if e != nil {
			t.Fatalf("live.%s(%s, %s): %v", op, id, input, e)
		}
		return out.(map[string]any)["output_json"].(string)
	}
	reader := live("attach", siblingID, "{}")
	if open(a, "a") != first {
		t.Fatal("same game lost")
	}
	second := open(other, "b")
	if second == first {
		t.Fatal("cross-window game")
	}
	args := map[string]any{"conversation_id": first}
	if _, e := call(other, "b", "get", args); !errors.Is(e, ErrPluginConversationClosed) {
		t.Fatalf("cross-window get: %v", e)
	}
	if _, e := call(a, "a", "events.read", args); e != nil {
		t.Fatal(e)
	}
	for range 2 {
		if _, e := call(a, "a", "close", args); e != nil {
			t.Fatal(e)
		}
	}
	frame := live("next", siblingID, reader)
	if strings.Contains(frame, `"reset"`) {
		reader = live("attach", siblingID, "{}")
		frame = live("next", siblingID, reader)
	}
	if !strings.Contains(frame, "data") {
		t.Fatal("sibling observer stopped")
	}
	live("detach", siblingID, reader)
	if open(a, "a") == first {
		t.Fatal("retired ID reused")
	}
	if _, e := call(a, "a", "get", args); !errors.Is(e, ErrPluginConversationClosed) {
		t.Fatal(e)
	}
	closeA()
	if _, e := call(a, "a", "open", map[string]any{"key": "board", "lifetime": "temporary"}); !errors.Is(e, ErrPluginConversationClosed) {
		t.Fatal(e)
	}
	if open(other, "b") != second {
		t.Fatal("unrelated window was closed")
	}
	if rows, _, e := store.ConversationPage(ctx, owner, b.ID, "", false, 50); e != nil || len(rows) > 0 {
		t.Fatalf("persisted plugin history %v %v", rows, e)
	}
	if rows, e := s.ListThreads(ctx, meta, 50, ""); e != nil || len(rows.Threads) != 0 {
		t.Fatalf("persisted threads %v %v", rows, e)
	}
}
