package ai

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/browserbridge"
)

func extensionFixture(t *testing.T, owners ...*ComputerUseRuntime) (*computerExtensionHub, *computerExtensionClient, net.Conn) {
	t.Helper()
	directory, listener := extensionTestListener(t)
	registration := &computerExtensionRegistration{installationID: "fixture", listener: listener, directory: directory}
	hub := &computerExtensionHub{registrations: map[string]*computerExtensionRegistration{"fixture": registration}, profiles: make(map[string]*computerExtensionClient)}
	if len(owners) > 0 {
		hub.owner = owners[0]
	}
	hub.wait.Add(1)
	go hub.accept(registration)
	t.Cleanup(hub.close)
	peer, err := net.Dial("unix", listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = peer.Close() })
	for _, message := range []map[string]any{
		{"type": "native_host", "protocol_version": browserbridge.ProtocolVersion, "extension_id": browserbridge.ExtensionID},
		{"type": "hello", "protocol_version": browserbridge.ProtocolVersion, "profile_id": "12345678-1234-1234-1234-123456789abc", "profile_name": "Work"},
	} {
		if err := browserbridge.WriteMessage(peer, message, 1<<20); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := browserbridge.ReadMessage(peer, 1<<20); err != nil {
		t.Fatal(err)
	}
	// Readiness is published only after the peer's write succeeds. The reader
	// can run before the writer resumes, especially under the race detector.
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		hub.mu.Lock()
		for _, client := range hub.profiles {
			hub.mu.Unlock()
			return hub, client, peer
		}
		hub.mu.Unlock()
		time.Sleep(time.Millisecond)
	}
	t.Fatal("profile not admitted")
	return nil, nil, nil
}
func TestExtensionConnectionScopesRepliesAndRemovesDisconnectedProfile(t *testing.T) {
	hub, client, peer := extensionFixture(t)
	done := make(chan error, 1)
	go func() {
		raw, err := browserbridge.ReadMessage(peer, 1<<20)
		if err != nil {
			done <- err
			return
		}
		var request struct {
			ID      string `json:"id"`
			Command string `json:"command"`
		}
		if json.Unmarshal(raw, &request) != nil || request.Command != "inventory" {
			done <- errors.New("wrong command")
			return
		}
		done <- browserbridge.WriteMessage(peer, map[string]any{"id": request.ID, "result": []any{}}, 1<<20)
	}()
	if _, err := client.call(t.Context(), "inventory", nil); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	_ = peer.Close()
	select {
	case <-client.done:
	case <-time.After(time.Second):
		t.Fatal("disconnect not observed")
	}
	// Read-loop retirement removes the only profile owner without polling.
	hub.mu.Lock()
	count := len(hub.profiles)
	hub.mu.Unlock()
	if count != 0 {
		t.Fatalf("profiles retained: %d", count)
	}
}

func TestExtensionExistingSourceStillValidatesExplicitFlowerSelection(t *testing.T) {
	tab := ComputerBrowserTab{ID: "7", NativeTargetID: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", URL: "https://example.test/current", Title: "Current"}
	host, _ := browserHostFixture(t, func(w http.ResponseWriter, request *http.Request) {
		var command struct{ ID, Method string }
		_ = json.NewDecoder(request.Body).Decode(&command)
		var result any = true
		if command.Method == "source.inventory" {
			result = []ComputerBrowserTab{tab}
		} else if command.Method != "source.ready" {
			t.Error("existing source was recreated", command.Method)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"id": command.ID, "result": result})
	})
	runtime := NewComputerUseRuntime(NewTargetRegistry(), nil, t.TempDir())
	hub, client, peer := extensionFixture(t)
	runtime.extension, runtime.browserHost = hub, host
	runtime.executors = make(map[string]TargetToolExecutor)
	id := extensionNativeTargetID(client, tab.NativeTargetID)
	binding := "11111111-1111-1111-1111-111111111111"
	executor := &extensionTargetExecutor{client: client, tabID: tab.ID, nativeTargetID: tab.NativeTargetID, targetID: id, sourceHost: host, pipe: &extensionSourcePipe{ctx: t.Context(), binding: binding}}
	runtime.executors[id] = executor
	if err := runtime.registry.Register(TargetDescriptor{ID: id, Kind: "browser.connected", State: "ready", Ready: true}); err != nil {
		t.Fatal(err)
	}
	var validations atomic.Int32
	go func() {
		for {
			raw, err := browserbridge.ReadMessage(peer, 1<<20)
			if err != nil {
				return
			}
			var command struct {
				ID, Command string
				Arguments   map[string]string
			}
			_ = json.Unmarshal(raw, &command)
			response := map[string]any{"id": command.ID}
			switch command.Command {
			case "inventory":
				response["result"] = []ComputerBrowserTab{tab}
			case "bind":
				validations.Add(1)
				if command.Arguments["tab_url"] != tab.URL || command.Arguments["tab_title"] != tab.Title {
					response["error"] = "refresh tab selection"
				} else {
					response["result"] = map[string]string{"tab_id": tab.ID, "native_target_id": tab.NativeTargetID, "title": tab.Title, "binding": binding}
				}
			default:
				response["error"] = "unexpected command"
			}
			if browserbridge.WriteMessage(peer, response, 1<<20) != nil {
				return
			}
		}
	}()
	connection := ComputerBrowserConnection{ExtensionProfileID: client.profile.ID, TabID: tab.ID, TabURL: tab.URL, TabTitle: "Earlier title"}
	if _, err := runtime.ConnectBrowser(t.Context(), connection); err == nil {
		t.Fatal("an existing source bypassed explicit Redi selection validation")
	}
	connection.TabTitle = tab.Title
	if target, err := runtime.ConnectBrowser(t.Context(), connection); err != nil || target.ID != id || runtime.executors[id] != executor || validations.Load() != 2 {
		t.Fatal("a current explicit selection did not reuse the single validated owner", target, err, validations.Load())
	}
}
func TestExtensionDrainedReadCancellationDoesNotClaimUserControl(t *testing.T) {
	var calls, cancellations atomic.Int32
	entered := make(chan struct{})
	host, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
		var request struct{ ID, Method string }
		_ = json.NewDecoder(r.Body).Decode(&request)
		if request.Method == "source.cancel" {
			cancellations.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{"id": request.ID, "result": true})
			return
		}
		if calls.Add(1) == 1 {
			close(entered)
			<-r.Context().Done()
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"id": request.ID, "result": map[string]any{"result": map[string]any{"fresh": true}}})
	})
	executor := &extensionTargetExecutor{sourceHost: host, targetID: "chrome-task"}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go func() { <-entered; cancel() }()
	call := TargetToolCall{TargetID: "chrome-task", ToolName: "computer_observe"}
	result, err := executor.ExecuteTargetTool(ctx, call)
	if err == nil || takeoverResult(result, err) || errors.Is(err, errComputerEffectUnknown) || result.Result.(map[string]any)["connection_diagnostic"] != nil || cancellations.Load() != 1 {
		t.Fatalf("drained read claimed ownership or unknown effect: %#v %v", result, err)
	}
	result, err = executor.ExecuteTargetTool(t.Context(), call)
	if err != nil || result.Result.(map[string]any)["fresh"] != true || calls.Load() != 2 {
		t.Fatalf("same-source read did not recover: %#v %v", result, err)
	}
}

func TestExtensionLostEffectIsTerminalAndNeverReplayed(t *testing.T) {
	var calls atomic.Int32
	host, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
		var request struct{ ID, Method string }
		_ = json.NewDecoder(r.Body).Decode(&request)
		if request.Method == "source.cancel" {
			_ = json.NewEncoder(w).Encode(map[string]any{"id": request.ID, "result": true})
			return
		}
		calls.Add(1)
		conn, _, err := w.(http.Hijacker).Hijack()
		if err == nil {
			_ = conn.Close()
		}
	})
	executor := &extensionTargetExecutor{sourceHost: host, targetID: "chrome-task"}
	result, err := executor.ExecuteTargetTool(t.Context(), TargetToolCall{TargetID: "chrome-task", ToolName: "computer_click", Arguments: json.RawMessage(`{"x":1,"y":2}`)})
	if !errors.Is(err, errComputerEffectUnknown) || result.Result.(map[string]any)["connection_diagnostic"] != nil || calls.Load() != 1 {
		t.Fatalf("effect result: %v, calls: %d", err, calls.Load())
	}

}
func TestExtensionCancellationPreservesOtherTabCommands(t *testing.T) {
	_, client, peer := extensionFixture(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	entered := make(chan struct{})
	peerResult := make(chan error, 1)
	go func() {
		raw, err := browserbridge.ReadMessage(peer, 1<<20)
		if err != nil {
			peerResult <- err
			return
		}
		var first struct {
			ID string `json:"id"`
		}
		if err = json.Unmarshal(raw, &first); err != nil {
			peerResult <- err
			return
		}
		close(entered)
		raw, err = browserbridge.ReadMessage(peer, 1<<20)
		if err != nil {
			peerResult <- err
			return
		}
		var cancellation struct {
			Type string `json:"type"`
			ID   string `json:"id"`
		}
		if json.Unmarshal(raw, &cancellation) != nil || cancellation.Type != "cancel" || cancellation.ID != first.ID {
			peerResult <- errors.New("cancellation was not scoped to the first request")
			return
		}
		if err = browserbridge.WriteMessage(peer, map[string]any{"id": first.ID, "error": "cancelled"}, 1<<20); err != nil {
			peerResult <- err
			return
		}
		raw, err = browserbridge.ReadMessage(peer, 1<<20)
		if err != nil {
			peerResult <- err
			return
		}
		var next struct {
			ID string `json:"id"`
		}
		if err = json.Unmarshal(raw, &next); err != nil {
			peerResult <- err
			return
		}
		peerResult <- browserbridge.WriteMessage(peer, map[string]any{"id": next.ID, "result": map[string]any{"tab": "8"}}, 1<<20)
	}()
	done := make(chan error, 1)
	go func() { _, err := client.call(ctx, "execute", map[string]any{"tab_id": "7"}); done <- err }()
	<-entered
	cancel()
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation: %v", err)
	}
	result, err := client.call(t.Context(), "execute", map[string]any{"tab_id": "8"})
	if err != nil || string(result) != `{"tab":"8"}` {
		t.Fatalf("other tab: %s, %v", result, err)
	}
	if err := <-peerResult; err != nil {
		t.Fatal(err)
	}
	select {
	case <-client.done:
		t.Fatal("profile disconnected")
	default:
	}
}

func TestExtensionConcurrentRepliesUseInvocationIdentity(t *testing.T) {
	_, client, peer := extensionFixture(t)
	peerResult := make(chan error, 1)
	go func() {
		type request struct {
			ID        string            `json:"id"`
			Arguments map[string]string `json:"arguments"`
		}
		requests := make([]request, 2)
		for i := range requests {
			raw, err := browserbridge.ReadMessage(peer, 1<<20)
			if err != nil {
				peerResult <- err
				return
			}
			if err = json.Unmarshal(raw, &requests[i]); err != nil {
				peerResult <- err
				return
			}
		}
		for i := len(requests) - 1; i >= 0; i-- {
			if err := browserbridge.WriteMessage(peer, map[string]any{"id": requests[i].ID, "result": requests[i].Arguments}, 1<<20); err != nil {
				peerResult <- err
				return
			}
		}
		peerResult <- nil
	}()
	results := make(chan error, 2)
	for _, tab := range []string{"7", "8"} {
		go func() {
			result, err := client.call(t.Context(), "execute", map[string]string{"tab_id": tab})
			var value map[string]string
			if err == nil && (json.Unmarshal(result, &value) != nil || value["tab_id"] != tab) {
				err = errors.New("crossed tab replies")
			}
			results <- err
		}()
	}
	for range 2 {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	if err := <-peerResult; err != nil {
		t.Fatal(err)
	}
}

func TestExtensionRetirementRemovesOnlyItsOwnTargets(t *testing.T) {
	registry := NewTargetRegistry()
	retired := &computerExtensionClient{}
	current := &computerExtensionClient{}
	for _, id := range []string{"old", "sibling"} {
		if err := registry.Register(TargetDescriptor{ID: id, Kind: "browser.connected"}); err != nil {
			t.Fatal(err)
		}
	}
	runtime := NewComputerUseRuntime(registry, map[string]TargetToolExecutor{
		"old":     &extensionTargetExecutor{client: retired, tabID: "1"},
		"sibling": &extensionTargetExecutor{client: current, tabID: "1"},
	}, t.TempDir())
	runtime.controlForTarget("old")
	runtime.retireExtensionTargets(retired, "")
	if _, err := runtime.ResolveTarget(t.Context(), "old"); !errors.Is(err, errTargetNotRegistered) {
		t.Fatalf("old target remains: %v", err)
	}
	if _, err := runtime.ResolveTarget(t.Context(), "sibling"); err != nil {
		t.Fatal(err)
	}
	if runtime.controls["old"] != nil || runtime.executors["old"] != nil {
		t.Fatal("retired resources retained")
	}
	// A delayed retirement from an old connection must not remove a replacement.
	runtime.executors["old"] = &extensionTargetExecutor{client: current, tabID: "1"}
	if err := registry.Register(TargetDescriptor{ID: "old", Kind: "browser.connected"}); err != nil {
		t.Fatal(err)
	}
	runtime.retireExtensionTargets(retired, "")
	if _, err := runtime.ResolveTarget(t.Context(), "old"); err != nil {
		t.Fatal("old client retired new binding")
	}
}

func TestExtensionUnavailableEventRetiresExactTabBeforeNextReply(t *testing.T) {
	registry := NewTargetRegistry()
	runtime := NewComputerUseRuntime(registry, map[string]TargetToolExecutor{}, t.TempDir())
	_, client, peer := extensionFixture(t, runtime)
	for _, id := range []string{"7", "8"} {
		if err := registry.Register(TargetDescriptor{ID: id, Kind: "browser.connected"}); err != nil {
			t.Fatal(err)
		}
		runtime.mu.Lock()
		pipe := &extensionSourcePipe{binding: "12345678-1234-1234-1234-123456789012"}
		pipe.once.Do(func() {})
		runtime.executors[id] = &extensionTargetExecutor{client: client, tabID: id, pipe: pipe}
		runtime.mu.Unlock()
	}
	result := make(chan error, 1)
	go func() {
		raw, err := browserbridge.ReadMessage(peer, 1<<20)
		var request struct {
			ID string `json:"id"`
		}
		if err == nil {
			err = json.Unmarshal(raw, &request)
		}
		if err == nil {
			err = browserbridge.WriteMessage(peer, map[string]any{"type": "target_unavailable", "tab_id": "7", "binding": "12345678-1234-1234-1234-123456789012", "reason": "debugger_detached"}, 1<<20)
		}
		if err == nil {
			err = browserbridge.WriteMessage(peer, map[string]any{"id": request.ID, "result": []any{}}, 1<<20)
		}
		result <- err
	}()
	if _, err := client.call(t.Context(), "inventory", nil); err != nil {
		t.Fatal(err)
	}
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	if _, err := runtime.ResolveTarget(t.Context(), "7"); !errors.Is(err, errTargetNotRegistered) {
		t.Fatalf("closed tab remains: %v", err)
	}
	if _, err := runtime.ResolveTarget(t.Context(), "8"); err != nil {
		t.Fatal("closing a tab retired its sibling")
	}
}

func serveExtensionCarrier(t *testing.T, sourceHost *browserSourceHost) {
	t.Helper()
	directory, listener := extensionTestListener(t)
	sourceHost.directory = directory
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				defer conn.Close()
				_, err := http.ReadRequest(bufio.NewReader(conn))
				if err != nil {
					return
				}
				_, _ = io.WriteString(conn, "HTTP/1.1 200 Connection Established\r\n\r\n")
				_, _ = io.Copy(io.Discard, conn)
			}()
		}
	}()
}

func TestChromeRecoveryRebindsOnlyTheSavedNativePage(t *testing.T) {
	host, _, store, _ := computerBindingFixture(t)
	hub, client, peer := extensionFixture(t, host)
	host.extension = hub
	original := ComputerBrowserTab{ID: "7", NativeTargetID: strings.Repeat("a", 32), URL: "https://fixture.test/", Title: "Work"}
	other := original
	other.ID, other.NativeTargetID = "8", strings.Repeat("b", 32)
	tabs := []ComputerBrowserTab{other, original}
	saved := extensionNativeTargetID(client, original.NativeTargetID)
	const thread = "thread-first"
	ctx := computerPermissionContext(t, "full_access")
	if err := store.SetComputerTarget(ctx, thread, saved); err != nil {
		t.Fatal(err)
	}
	var bindings atomic.Int32
	source, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
		var cmd struct{ ID, Method string }
		_ = json.NewDecoder(r.Body).Decode(&cmd)
		var result any = true
		switch cmd.Method {
		case "source.inventory":
			result = tabs
		case "source.ready", "source.remove":
		case "source.admit":
			result = saved
		case "source.tool":
			result = map[string]any{"result": map[string]any{"selected": true}, "safety": map[string]any{"level": "routine"}}
		default:
			t.Errorf("unexpected source operation %s", cmd.Method)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"id": cmd.ID, "result": result})
	})
	serveExtensionCarrier(t, source)
	host.browserHost = source
	go func() {
		for {
			raw, err := browserbridge.ReadMessage(peer, 1<<20)
			if err != nil {
				return
			}
			var cmd struct {
				ID, Command string
				Arguments   map[string]string
			}
			_ = json.Unmarshal(raw, &cmd)
			var result any = true
			switch cmd.Command {
			case "inventory":
				result = tabs
			case "bind":
				if cmd.Arguments["tab_id"] != original.ID || cmd.Arguments["native_target_id"] != original.NativeTargetID {
					t.Error("reselected a same-title replacement")
				}
				bindings.Add(1)
				result = map[string]any{"tab_id": original.ID, "native_target_id": original.NativeTargetID, "title": original.Title, "binding": "12345678-1234-1234-1234-123456789abc", "created": true}
			case "unbind":
			default:
				t.Errorf("unexpected native action %s", cmd.Command)
			}
			if browserbridge.WriteMessage(peer, map[string]any{"id": cmd.ID, "result": result}, 1<<20) != nil {
				return
			}
		}
	}()
	call := TargetToolCall{ThreadID: thread, ToolName: "computer_list_targets", Arguments: json.RawMessage("{\"browser_source\":\"system\"}")}
	check := func(reselect bool) string {
		t.Helper()
		inventory, err := host.ComputerTargets(ctx, call, ToolTargetPolicy{})
		if err != nil {
			t.Fatal(err)
		}
		for _, item := range inventory.Candidates {
			if item.TargetID == saved && item.RequiresReselection == reselect && item.State == "ready" {
				return item.CandidateRef
			}
		}
		t.Fatalf("missing exact page %+v", inventory)
		return ""
	}
	ref := check(true)
	if bindings.Load() != 0 {
		t.Fatal("discovery performed a bind")
	}
	selection := TargetToolCall{ThreadID: thread, ToolName: "computer_select_target"}
	target, err := host.SelectComputerCandidate(ctx, selection, ref, ToolTargetPolicy{})
	if err != nil || target.ID != saved || !target.Ready {
		t.Fatalf("selection failed %+v %v", target, err)
	}
	check(false)
	if bindings.Load() != 1 {
		t.Fatal("binding count", bindings.Load())
	}
}

func TestExtensionAutonomousConversationsCreateIndependentBackgroundTabs(t *testing.T) {
	host, _, store, _ := computerBindingFixture(t)
	hub, client, peer := extensionFixture(t, host)
	host.extension = hub
	sourceHost, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
		var request struct{ ID, Method string }
		_ = json.NewDecoder(r.Body).Decode(&request)
		_ = json.NewEncoder(w).Encode(map[string]any{"id": request.ID, "result": map[string]any{"result": map[string]any{"selected": true}, "safety": map[string]any{"level": "routine", "safe_to_capture": false, "safe_to_send_to_model": false}}})
	})
	serveExtensionCarrier(t, sourceHost)
	host.browserHost = sourceHost
	done := make(chan struct{})
	created := 0
	go func() {
		defer close(done)
		for {
			raw, err := browserbridge.ReadMessage(peer, 1<<20)
			if err != nil {
				return
			}
			var request struct {
				ID        string `json:"id"`
				Command   string `json:"command"`
				Arguments struct {
					TabID string `json:"tab_id"`
				} `json:"arguments"`
			}
			if json.Unmarshal(raw, &request) != nil {
				return
			}
			result := map[string]any{}
			if request.Command == "new_tab" {
				created++
				result = map[string]any{"tab_id": fmt.Sprint(created), "title": "Task", "native_target_id": fmt.Sprintf("%032d", created)}
			}
			if request.Command == "bind" {
				tab, _ := strconv.Atoi(request.Arguments.TabID)
				result = map[string]any{"tab_id": request.Arguments.TabID, "title": "Task", "native_target_id": fmt.Sprintf("%032d", tab), "binding": fmt.Sprintf("12345678-1234-1234-1234-%012d", tab)}
			}
			if err := browserbridge.WriteMessage(peer, map[string]any{"id": request.ID, "result": result}, 1<<20); err != nil {
				return
			}
		}
	}()
	results := make(chan TargetDescriptor, 2)
	failures := make(chan error, 2)
	for _, thread := range []string{"thread-first", "thread-second"} {
		go func() {
			planned, err := host.ConnectBrowser(t.Context(), ComputerBrowserConnection{ExtensionProfileID: client.profile.ID, NewTab: true})
			if err == nil {
				planned, err = host.selectComputerTarget(computerPermissionContext(t, "full_access"), TargetToolCall{ThreadID: thread, RunID: thread, TurnID: "turn", ToolName: "computer_select_target"}, planned)
			}
			results <- planned
			failures <- err
		}()
	}
	first, second := <-results, <-results
	for range 2 {
		if err := <-failures; err != nil {
			t.Fatal(err)
		}
	}
	if first.ID == second.ID || first.Kind != "browser.connected" || second.Kind != "browser.connected" {
		t.Fatalf("personal browser pages are not isolated: %+v %+v", first, second)
	}
	a, _ := store.GetComputerTarget(t.Context(), "thread-first")
	b, _ := store.GetComputerTarget(t.Context(), "thread-second")
	if a == b || a == "" || b == "" {
		t.Fatalf("conversation bindings crossed: %q %q", a, b)
	}
	_ = peer.Close()
	<-done
	if created != 2 {
		t.Fatalf("created %d task tabs", created)
	}
}

func TestExtensionNewTabSelectionFailurePreservesCreationFacts(t *testing.T) {
	for _, mode := range []string{"confirmed", "unknown"} {
		t.Run(mode, func(t *testing.T) {
			host, _, store, _ := computerBindingFixture(t)
			hub, client, peer := extensionFixture(t, host)
			host.extension = hub
			sourceHost, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {})
			host.browserHost = sourceHost
			connection := &ComputerBrowserConnection{ExtensionProfileID: client.profile.ID, NewTab: true}
			candidate, err := host.rememberComputerCandidate("thread-first", ComputerCandidate{Kind: "browser.connected"}, connection)
			if err != nil {
				t.Fatal(err)
			}
			done := make(chan int, 1)
			go func() {
				count := 0
				defer func() { done <- count }()
				for {
					raw, readErr := browserbridge.ReadMessage(peer, 1<<20)
					if readErr != nil {
						return
					}
					var request struct{ ID, Command string }
					if json.Unmarshal(raw, &request) != nil {
						return
					}
					count++
					if mode == "unknown" {
						_ = peer.Close()
						return
					}
					var response map[string]any
					if request.Command == "new_tab" {
						response = map[string]any{"id": request.ID, "result": map[string]any{"tab_id": "7", "native_target_id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}
					} else {
						response = map[string]any{"id": request.ID, "error": "EXTENSION_COMMAND_FAILED"}
					}
					if browserbridge.WriteMessage(peer, response, 1<<20) != nil {
						return
					}
				}
			}()
			r := &run{threadID: "thread-first", targetResolver: host, targetToolExecutor: host}
			bindTargetTestRun(t, r)
			value, failure := r.execComputerManagement(computerAuthorizedTestContext(t, r, "select", "computer_select_target"), "select", "computer_select_target", map[string]any{"candidate_ref": candidate.CandidateRef})
			output, ok := value.(toolExecutionOutput)
			if !ok || failure == nil {
				t.Fatalf("missing failure facts: %#v %v", value, failure)
			}
			payload := output.Payload.(map[string]any)
			if payload["selected"] != false {
				t.Fatalf("selection facts: %#v", payload)
			}
			if mode == "confirmed" && (payload["action_executed"] != true || len(extractStringSlice(payload["completed_actions"])) != 1 || errors.Is(failure, errBrowserOutcomeUnknown)) {
				t.Fatalf("confirmed creation lost: %#v %v", payload, failure)
			}
			if mode == "confirmed" {
				created, ok := payload["created_target"].(map[string]any)
				if !ok || created["target_id"] != extensionNativeTargetID(client, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") || created["target_kind"] != "browser.connected" {
					t.Fatalf("confirmed tab identity lost: %#v", payload)
				}
			} else if payload["created_target"] != nil {
				t.Fatal("unknown creation invented identity")
			}
			if mode == "unknown" && (payload["effect_outcome_unknown"] != true || payload["action_executed"] != nil || !errors.Is(failure, errBrowserOutcomeUnknown)) {
				t.Fatalf("unknown creation misrepresented: %#v %v", payload, failure)
			}
			published, publishErr := floretToolResultFromFlower(nil, ToolResult{ToolID: "select", ToolName: "computer_select_target", Status: toolResultStatusError, Data: payload})
			if publishErr != nil {
				t.Fatal(publishErr)
			}
			if mode == "confirmed" && !strings.Contains(published.Text, extensionNativeTargetID(client, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")) {
				t.Fatal("final model text lost created identity")
			}
			selected, _ := store.GetComputerTarget(t.Context(), "thread-first")
			_ = peer.Close()
			count := <-done
			if selected != "" || count != 1 {
				t.Fatalf("selection or replay changed: selected=%q commands=%d", selected, count)
			}
		})
	}
}

func TestExtensionObservationFailurePreservesOnlyConfirmedProgress(t *testing.T) {
	for _, executed := range []any{false, true, "unconfirmed"} {
		t.Run(fmt.Sprint(executed), func(t *testing.T) {
			host, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
				var request struct{ ID string }
				_ = json.NewDecoder(r.Body).Decode(&request)
				_ = json.NewEncoder(w).Encode(map[string]any{"id": request.ID, "result": map[string]any{"error": "TARGET_OBSERVATION_UNAVAILABLE", "result": map[string]any{"action_executed": executed, "observation_stage": "safety_scan", "observation": "private"}, "screenshot": map[string]any{"mime": "image/png", "data": "private"}}})
			})
			executor := &extensionTargetExecutor{sourceHost: host, targetID: "chrome-task"}
			result, err := executor.ExecuteTargetTool(t.Context(), TargetToolCall{TargetID: "chrome-task", ToolName: "computer_click"})
			if _, ok := executed.(bool); !ok {
				if !errors.Is(err, errComputerEffectUnknown) {
					t.Fatalf("malformed progress weakened effect barrier: %v", err)
				}
				return
			}
			var failure *targetToolPolicyError
			if !errors.As(err, &failure) || failure.code != "target_observation_unavailable" {
				t.Fatalf("read failure misclassified: %v", err)
			}
			payload := result.Result.(map[string]any)
			if len(payload) != 3 || payload["needs_observation"] != true || payload["action_executed"] != executed || len(result.Attachments) != 0 || len(result.frameBytes) != 0 {
				t.Fatalf("unsafe failure payload: %+v", result)
			}
		})
	}
}

func TestExtensionRejectsOldObservationProtocol(t *testing.T) {
	for _, old := range []string{"native_host", "hello"} {
		t.Run(old, func(t *testing.T) {
			hub, _, _ := extensionFixture(t)
			peer, err := net.Dial("unix", hub.registrations["fixture"].listener.Addr().String())
			if err != nil {
				t.Fatal(err)
			}
			defer peer.Close()
			if err := peer.SetDeadline(time.Now().Add(time.Second)); err != nil {
				t.Fatal(err)
			}
			messages := []map[string]any{
				{"type": "native_host", "protocol_version": browserbridge.ProtocolVersion, "extension_id": browserbridge.ExtensionID},
				{"type": "hello", "protocol_version": browserbridge.ProtocolVersion, "profile_id": "12345678-1234-1234-1234-123456789abc", "profile_name": "Old"},
			}
			for _, message := range messages {
				if message["type"] == old {
					message["protocol_version"] = 5
				}
				if err := browserbridge.WriteMessage(peer, message, 1<<20); err != nil {
					t.Fatal(err)
				}
				if message["type"] == old {
					break
				}
			}
			raw, err := browserbridge.ReadMessage(peer, 1<<20)
			if old == "hello" {
				var failure struct {
					Type string `json:"type"`
					Code string `json:"code"`
				}
				if err != nil || json.Unmarshal(raw, &failure) != nil || failure.Type != "connection_error" || failure.Code != "extension_update_required" {
					t.Fatalf("old extension did not receive actionable rejection: %s %v", raw, err)
				}
			} else if !errors.Is(err, io.EOF) {
				t.Fatalf("old native host was not rejected immediately: %v", err)
			}
			hub.mu.Lock()
			defer hub.mu.Unlock()
			if old == "hello" && (hub.registrations["fixture"].diagnostic == nil || hub.registrations["fixture"].diagnostic.Reason != "extension_update_required") {
				t.Fatal("guide lost the handshake failure")
			}
			if len(hub.profiles) != 1 {
				t.Fatal("old peer changed connected profile inventory")
			}
		})
	}
}

func TestExtensionLateBindingRetirementPreservesReconnectedSource(t *testing.T) {
	registry := NewTargetRegistry()
	client := &computerExtensionClient{}
	pipe := &extensionSourcePipe{binding: "current", ctx: t.Context()}
	current := &extensionTargetExecutor{client: client, tabID: "7", pipe: pipe}
	runtime := NewComputerUseRuntime(registry, map[string]TargetToolExecutor{"stable": current}, t.TempDir())
	if err := registry.Register(TargetDescriptor{ID: "stable", Kind: "browser.connected"}); err != nil {
		t.Fatal(err)
	}
	runtime.retireExtensionBinding(client, "7", "old", "target_closed")
	if runtime.executors["stable"] != current || context.Cause(pipe.ctx) != nil {
		t.Fatal("late binding retirement removed the current source")
	}
}

func TestExtensionCloseWaitsForNativeBindingRetirement(t *testing.T) {
	_, client, peer := extensionFixture(t)
	local, remote := net.Pipe()
	defer remote.Close()
	ctx, cancel := context.WithCancelCause(t.Context())
	pipe := &extensionSourcePipe{client: client, conn: local, ctx: ctx, cancel: cancel, tab: "7", binding: "12345678-1234-1234-1234-123456789012"}
	executor := &extensionTargetExecutor{client: client, pipe: pipe}
	finished := make(chan error, 1)
	go func() { finished <- executor.Close() }()
	raw, err := browserbridge.ReadMessage(peer, 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	var request struct{ ID, Command string }
	if err := json.Unmarshal(raw, &request); err != nil {
		t.Fatal(err)
	}
	if request.Command != "unbind" {
		t.Fatal("source did not retire its native binding")
	}
	select {
	case <-finished:
		t.Fatal("source close returned before its native binding retired")
	default:
	}
	if err := browserbridge.WriteMessage(peer, map[string]any{"id": request.ID, "result": map[string]any{}}, 1<<20); err != nil {
		t.Fatal(err)
	}
	if err := <-finished; err != nil {
		t.Fatal(err)
	}
}

func TestExtensionDetachFactsReachScriptAndModelWithoutReplay(t *testing.T) {
	for _, reason := range []string{"target_closed", "canceled_by_user", "replaced_with_devtools", "debugger_detached", "private arbitrary reason"} {
		for _, action := range []string{"await ui.key('Enter');", "await ui.snapshot({emit:false});"} {
			t.Run(reason+action, func(t *testing.T) {
				var executor *extensionTargetExecutor
				rt, call := scriptRuntimeFixture(t, func(ctx context.Context, c TargetToolCall) (TargetToolResult, error) {
					return executor.ExecuteTargetTool(ctx, c)
				})
				_, client, native := extensionFixture(t, rt)
				local, remote := net.Pipe()
				defer remote.Close()
				lifetime, cancel := context.WithCancelCause(t.Context())
				pipe := &extensionSourcePipe{client: client, conn: local, ctx: lifetime, cancel: cancel, tab: "7", binding: "11111111-1111-1111-1111-111111111111"}
				// The real event reader must retire exactly this registered generation.
				healthy := &extensionTargetExecutor{client: client, tabID: "8", pipe: &extensionSourcePipe{binding: "22222222-2222-2222-2222-222222222222"}}
				rt.executors["unrelated"] = healthy
				t.Cleanup(func() { rt.mu.Lock(); delete(rt.executors, "unrelated"); rt.mu.Unlock() })
				var dispatches atomic.Int32
				source, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
					var req struct{ ID, Method string }
					_ = json.NewDecoder(r.Body).Decode(&req)
					if req.Method == "source.tool" {
						dispatches.Add(1)
						if err := browserbridge.WriteMessage(native, map[string]any{"type": "target_unavailable", "tab_id": "7", "binding": pipe.binding, "reason": reason}, 1<<20); err != nil {
							t.Error(err)
						}
						<-lifetime.Done()
						w.WriteHeader(http.StatusServiceUnavailable)
					} else {
						_ = json.NewEncoder(w).Encode(map[string]any{"id": req.ID, "result": true})
					}
				})
				executor = &extensionTargetExecutor{client: client, sourceHost: source, pipe: pipe, targetID: call.TargetID, tabID: "7"}
				rt.executors[call.TargetID] = executor
				go func() {
					for {
						raw, err := browserbridge.ReadMessage(native, 1<<20)
						if err != nil {
							return
						}
						var req struct{ ID, Command string }
						_ = json.Unmarshal(raw, &req)
						if req.Command != "unbind" {
							t.Error("unexpected dispatch", req.Command)
						}
						_ = browserbridge.WriteMessage(native, map[string]any{"id": req.ID, "result": true}, 1<<20)
					}
				}()
				result, err := executeTestScript(t.Context(), rt, call, action+"await ui.key('X');")
				if err == nil || dispatches.Load() != 1 {
					t.Fatalf("lost failure or repeated input: %v %d", err, dispatches.Load())
				}
				unknown := strings.Contains(action, "key")
				if errors.Is(err, errComputerEffectUnknown) != unknown {
					t.Fatalf("changed effect certainty: %v", err)
				}
				published, publishErr := floretToolResultFromFlower(nil, ToolResult{ToolID: call.ToolCallID, ToolName: "computer_exec", Status: toolResultStatusError, effectUncertain: unknown, Data: result.Result})
				if publishErr != nil {
					t.Fatal(publishErr)
				}
				var text map[string]any
				_ = json.Unmarshal([]byte(published.Text), &text)
				for _, wire := range []map[string]any{text, published.Structured} {
					data := wire["data"].(map[string]any)
					diagnostic, ok := data["connection_diagnostic"].(map[string]any)
					if !ok || diagnostic["phase"] != "source_disconnected" || diagnostic["reason"] != browserDetachReason(reason) || data["effect_outcome_unknown"] != unknown {
						t.Fatalf("lost detach facts: %#v", data)
					}
				}
				if strings.Contains(published.Text, "private arbitrary") {
					t.Fatal("raw reason escaped")
				}
				rt.mu.Lock()
				other := rt.executors["unrelated"]
				delete(rt.executors, "unrelated")
				rt.mu.Unlock()
				if other != healthy {
					t.Fatal("other tab retired")
				}
				if err := pipe.drain(t.Context()); err != nil {
					t.Fatal(err)
				}
			})
		}
	}
}

func TestExtensionDetachDoesNotEraseConfirmedReply(t *testing.T) {
	lifetime, cancel := context.WithCancelCause(t.Context())
	defer cancel(nil)
	source, _ := browserHostFixture(t, func(w http.ResponseWriter, r *http.Request) {
		var request struct{ ID string }
		_ = json.NewDecoder(r.Body).Decode(&request)
		cancel(&computerSourceDisconnectedError{reason: "target_closed"})
		_ = json.NewEncoder(w).Encode(map[string]any{"id": request.ID, "result": map[string]any{"result": map[string]any{"action_executed": true}}})
	})
	executor := &extensionTargetExecutor{sourceHost: source, targetID: "confirmed", pipe: &extensionSourcePipe{ctx: lifetime}}
	result, err := executor.ExecuteTargetTool(t.Context(), TargetToolCall{TargetID: "confirmed", ToolName: "computer_press_key", Arguments: json.RawMessage(`{"key":"Enter"}`)})
	if err != nil || result.Result.(map[string]any)["action_executed"] != true || result.Result.(map[string]any)["connection_diagnostic"] != nil {
		t.Fatalf("confirmed response reclassified: %#v %v", result, err)
	}
	result, err = executor.ExecuteTargetTool(t.Context(), TargetToolCall{TargetID: "another", ToolName: "computer_press_key"})
	if err == nil || result.Result != nil {
		t.Fatalf("diagnostic crossed target identity: %#v %v", result, err)
	}
}
