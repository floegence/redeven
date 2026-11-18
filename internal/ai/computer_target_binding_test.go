package ai

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/ai/threadstore"
)

type bindingTestExecutor struct {
	recordingTargetExecutor
	readinessErr    error
	frameBytes      []byte
	frameAttachment TargetToolAttachment
}

func (e *bindingTestExecutor) ExecuteTargetTool(ctx context.Context, call TargetToolCall) (TargetToolResult, error) {
	result, err := e.recordingTargetExecutor.ExecuteTargetTool(ctx, call)
	if call.ToolName == "computer_observe" {
		result.Result.(map[string]any)["observation"] = semanticTestTree()
	}
	if call.ToolName == "computer_capture_screenshot" && len(e.frameBytes) > 0 {
		attachment := e.frameAttachment
		attachment.ResourceRef = "computer://" + call.TargetID + "/" + attachment.SHA256
		result.Attachments = []TargetToolAttachment{attachment}
		result.frameBytes = e.frameBytes
	}
	return result, err
}

func (e *bindingTestExecutor) EnsureTargetReady(context.Context, string) error { return e.readinessErr }

func computerBindingFixture(t *testing.T) (*ComputerUseRuntime, *bindingTestExecutor, *threadstore.Store, string) {
	t.Helper()
	registry := NewTargetRegistry()
	body, attachment := computerFrameFixture(t)
	executor := &bindingTestExecutor{frameBytes: body, frameAttachment: attachment}
	for _, target := range []TargetDescriptor{
		{ID: "browser-main", Kind: "browser.managed"},
		{ID: "desktop-main", Kind: "desktop.screen"},
	} {
		if err := registry.Register(target); err != nil {
			t.Fatal(err)
		}
	}
	runtime := NewComputerUseRuntime(registry, map[string]TargetToolExecutor{"browser-main": executor, "desktop-main": executor}, t.TempDir())
	installBrowserStub(t, runtime)
	t.Cleanup(func() { _ = runtime.Close() })
	path := filepath.Join(t.TempDir(), "threads.sqlite")
	store, err := threadstore.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	runtime.bindings = store
	for _, id := range []string{"thread-first", "thread-second"} {
		if err := store.AdoptCanonicalRootSettings(t.Context(), threadstore.ThreadSettings{ThreadID: id, EndpointID: "env", NamespacePublicID: "ns", ModelID: "deepseek/vision", PermissionType: "full_access", WorkingDir: t.TempDir()}); err != nil {
			t.Fatal(err)
		}
	}

	return runtime, executor, store, path
}

func TestTemporaryConversationComputerBindingUsesOnlyWindowStore(t *testing.T) {
	runtime, _, disk, _ := computerBindingFixture(t)
	window, err := threadstore.OpenMemory()
	if err != nil {
		t.Fatal(err)
	}
	defer window.Close()
	ctx := withComputerStore(t.Context(), window)
	const id = "thread-first"
	settings, err := disk.GetThreadSettingsByCanonicalThreadID(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if err = window.AdoptCanonicalRootSettings(ctx, *settings); err != nil {
		t.Fatal(err)
	}
	if err = runtime.BindThreadTarget(ctx, id, "desktop-main"); err != nil {
		t.Fatal(err)
	}
	if target, err := runtime.ResolveTargetForThread(ctx, id, "current"); err != nil || target.ID != "desktop-main" {
		t.Fatalf("window target: %v %v", target, err)
	}
	if target, err := disk.GetComputerTarget(ctx, id); err != nil || target != "" {
		t.Fatalf("durable target: %s %v", target, err)
	}
}

func TestComputerTargetSwitchPersistsOnlyForExecutingThread(t *testing.T) {
	runtime, executor, _, _ := computerBindingFixture(t)
	first := &run{threadID: "thread-first", turnID: "turn-first", id: "run-first", targetResolver: runtime, targetToolExecutor: runtime}
	second := &run{threadID: "thread-second", targetResolver: runtime, targetToolExecutor: runtime}
	bindTargetTestRun(t, first)
	bindTargetTestRun(t, second)
	for _, step := range []struct {
		run         *run
		alias, want string
	}{
		{first, "browser.managed", "browser-main"},
		{first, "desktop.screen", "desktop-main"},
		{first, "current", "desktop-main"},
		{second, "browser.managed", "browser-main"},
	} {
		if _, err := step.run.execTargetTool(computerPermissionContext(t, "full_access"), "call", "computer_capture_screenshot", map[string]any{"target": step.alias}); err != nil {
			t.Fatal(err)
		}
		call := executor.calls[len(executor.calls)-1]
		if call.ThreadID != step.run.threadID || call.TurnID != "canonical-turn-"+step.run.threadID || call.RunID != "canonical-run-"+step.run.threadID || call.ToolCallID != "call" {
			t.Fatalf("lost call provenance: %+v", call)
		}
		if got := executor.calls[len(executor.calls)-1].TargetID; got != step.want {
			t.Fatalf("thread %s target %s resolved to %s, want %s", step.run.threadID, step.alias, got, step.want)
		}
	}
}

func TestComputerTargetBindingRestoresWithoutRestoringReadiness(t *testing.T) {
	runtime, _, store, path := computerBindingFixture(t)
	run := &run{threadID: "thread-first", targetResolver: runtime, targetToolExecutor: runtime}
	bindTargetTestRun(t, run)
	if _, err := run.execTargetTool(computerPermissionContext(t, "full_access"), "select", "computer_capture_screenshot", map[string]any{"target": "desktop.screen"}); err != nil {
		t.Fatal(err)
	}
	if err := runtime.Close(); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := threadstore.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reopened.Close() })
	registry := NewTargetRegistry()
	if err := registry.Register(TargetDescriptor{ID: "desktop-main", Kind: "desktop.screen", State: "stopped"}); err != nil {
		t.Fatal(err)
	}
	restored := NewComputerUseRuntime(registry, nil, t.TempDir())
	installBrowserStub(t, restored)
	restored.bindings = reopened
	target, err := restored.ResolveTargetForThread(t.Context(), "thread-first", "current")
	if err != nil || target.ID != "desktop-main" || target.Ready {
		t.Fatalf("restored target=%+v err=%v", target, err)
	}
	if target, err := restored.ResolveTargetForThread(t.Context(), "thread-second", "current"); err == nil || target.ID != "" {
		t.Fatalf("another thread inherited desktop: %+v %v", target, err)
	}
}

func TestComputerTargetRejectedSelectionDoesNotChangeBinding(t *testing.T) {
	for _, reason := range []string{"missing", "policy", "readiness", "takeover", "storage", "cancel"} {
		t.Run(reason, func(t *testing.T) {
			runtime, executor, store, _ := computerBindingFixture(t)
			r := &run{threadID: "thread-first", targetResolver: runtime, targetToolExecutor: runtime}
			bindTargetTestRun(t, r)
			if _, err := r.execTargetTool(computerPermissionContext(t, "full_access"), "initial", "computer_capture_screenshot", map[string]any{"target": "browser-main"}); err != nil {
				t.Fatal(err)
			}
			ctx := computerPermissionContext(t, "full_access")
			switch reason {
			case "missing":
				runtime.registry.remove("desktop-main")
			case "policy":
				r.toolTargetPolicy.AllowedTargetIDs = []string{"browser-main"}
			case "readiness":
				executor.readinessErr = &TargetStartupError{Code: "TARGET_PERMISSION_REQUIRED", Reason: "accessibility_required"}
			case "takeover":
				r.interactionSafetyGate = bindingTakeoverGate{}
			case "storage":
				if err := store.Close(); err != nil {
					t.Fatal(err)
				}
			case "cancel":
				var cancel context.CancelFunc
				ctx, cancel = context.WithCancel(ctx)
				cancel()
			}
			result, err := r.execTargetTool(ctx, "rejected", "computer_click", map[string]any{"target": "desktop.screen", "x": 10, "y": 10})
			if reason == "takeover" {
				paused, ok := result.(toolExecutionOutput)
				if err == nil || !ok || paused.Payload == nil {
					t.Fatalf("takeover did not preserve failure facts: %v", err)
				}
			} else if err == nil {
				t.Fatal("rejected target action did not fail")
			}
			if len(executor.calls) != 1 {
				t.Fatalf("rejection executed %d actions", len(executor.calls))
			}
			if reason != "storage" {
				target, err := store.GetComputerTarget(t.Context(), "thread-first")
				if err != nil || target != "browser-main" {
					t.Fatalf("rejection changed binding: %s %v", target, err)
				}
			}
		})
	}
}

type bindingTakeoverGate struct{}

func (bindingTakeoverGate) AssessInteraction(context.Context, TargetToolCall, TargetDescriptor) (InteractionSafetyDecision, error) {
	return InteractionSafetyDecision{Level: "takeover"}, ErrInteractionTakeoverRequired
}

func TestComputerTargetResolutionDoesNotPersistSelection(t *testing.T) {
	runtime, _, store, _ := computerBindingFixture(t)
	for _, alias := range []string{"", "current", "desktop.screen"} {
		if _, err := runtime.ResolveTargetForThread(t.Context(), "thread-first", alias); (err != nil) != (alias != "desktop.screen") {
			t.Fatalf("resolution %q: %v", alias, err)
		}
	}
	if target, err := store.GetComputerTarget(t.Context(), "thread-first"); err != nil || target != "" {
		t.Fatalf("resolution wrote target=%s err=%v", target, err)
	}
}

func TestComputerTargetForkStartsWithoutParentSelection(t *testing.T) {
	svc := newSendTurnTestService(t)
	meta := testSendTurnMeta()
	source, err := svc.CreateThread(t.Context(), meta, "Source", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	store := svc.snapshotThreadStore()
	if err := store.SetComputerTarget(t.Context(), source.ThreadID, "desktop-main"); err != nil {
		t.Fatal(err)
	}
	fork, err := svc.ForkThreadWithOptions(t.Context(), meta, source.ThreadID, ForkThreadRequest{ClientRequestID: "fork-computer-binding"})
	if err != nil {
		t.Fatal(err)
	}
	if target, err := store.GetComputerTarget(t.Context(), fork.ThreadID); err != nil || target != "" {
		t.Fatalf("fork inherited selection: %s %v", target, err)
	}
	if target, err := store.GetComputerTarget(t.Context(), source.ThreadID); err != nil || target != "desktop-main" {
		t.Fatalf("fork changed parent: %s %v", target, err)
	}
	if err := svc.DeleteThread(t.Context(), meta, fork.ThreadID, true); err != nil {
		t.Fatal(err)
	}
	if err := store.SetComputerTarget(t.Context(), fork.ThreadID, "desktop-main"); err == nil {
		t.Fatal("binding recreated a deleted thread")
	}
}
