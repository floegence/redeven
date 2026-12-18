package ai

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/browserbridge"
)

// With net.Pipe, the first write cannot complete until the peer reads it.
type stalledReady struct {
	net.Conn
	entered chan struct{}
}

func (s stalledReady) Write(b []byte) (int, error) { close(s.entered); return s.Conn.Write(b) }

func startExtensionHandshake(t *testing.T, hub *computerExtensionHub, stall bool) (net.Conn, chan struct{}) {
	t.Helper()
	server, peer := net.Pipe()
	t.Cleanup(func() { _ = peer.Close() })
	entered := make(chan struct{})
	if stall {
		server = stalledReady{server, entered}
	}
	hub.wait.Go(func() { hub.admit(server, "fixture") })
	for _, msg := range []map[string]any{
		{"type": "native_host", "protocol_version": browserbridge.ProtocolVersion, "extension_id": browserbridge.ExtensionID},
		{"type": "hello", "protocol_version": browserbridge.ProtocolVersion, "profile_id": "12345678-1234-1234-1234-123456789abc", "profile_name": "Work"},
	} {
		if err := browserbridge.WriteMessage(peer, msg, 1<<20); err != nil {
			t.Fatal(err)
		}
	}
	return peer, entered
}

func TestExtensionStalledReadyDoesNotBlockAnotherHandshake(t *testing.T) {
	hub := &computerExtensionHub{profiles: make(map[string]*computerExtensionClient)}
	t.Cleanup(hub.close)
	_, entered := startExtensionHandshake(t, hub, true)
	<-entered
	other, _ := startExtensionHandshake(t, hub, false)
	_ = other.SetReadDeadline(time.Now().Add(time.Second))
	raw, err := browserbridge.ReadMessage(other, 1<<20)
	var reply struct{ Type string }
	if err != nil || json.Unmarshal(raw, &reply) != nil || reply.Type != "ready" {
		t.Fatalf("second handshake blocked behind unread ready: %s %v", raw, err)
	}
}

func TestExtensionPressureKeepsStatusAndHealthyProfilesAvailable(t *testing.T) {
	hub := &computerExtensionHub{profiles: make(map[string]*computerExtensionClient)}
	t.Cleanup(hub.close)
	rt := &ComputerUseRuntime{extension: hub}
	for range 8 {
		_, entered := startExtensionHandshake(t, hub, true)
		<-entered
	}
	// The other half of the slots all complete while these peers never read.
	ready := make(chan error, 8)
	for range 8 {
		peer, _ := startExtensionHandshake(t, hub, false)
		go func() {
			_ = peer.SetReadDeadline(time.Now().Add(time.Second))
			body, err := browserbridge.ReadMessage(peer, 1<<20)
			var ack struct{ Type string }
			if err == nil && (json.Unmarshal(body, &ack) != nil || ack.Type != "ready") {
				err = errors.New("missing ready response")
			}
			ready <- err
		}()
	}
	for range 8 {
		if err := <-ready; err != nil {
			t.Fatal(err)
		}
	}
	deadline := time.Now().Add(time.Second)
	for {
		profiles := rt.extensionStatus().Profiles
		if len(profiles) == 8 && time.Now().Before(deadline) {
			return
		}
		if len(profiles) > 8 || !time.Now().Before(deadline) {
			t.Fatalf("expected exactly eight healthy connections, got %d", len(profiles))
		}
		time.Sleep(time.Millisecond)
	}
}

func TestExtensionRejectsInvalidPackagedBridge(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("the separate relay is bundled on macOS")
	}
	root := t.TempDir()
	executor := &PlaywrightTargetExecutor{HelperPath: filepath.Join(root, "helper.mjs")}
	relay := filepath.Join(root, "redeven-browser-bridge")
	rejected := func() {
		t.Helper()
		path, err := computerExtensionBridge(executor)
		if path != "" || err == nil || ComputerExtensionDiagnosticForError(err, "prepare").Reason != "browser_resources_missing" {
			t.Fatalf("expected missing browser resources, got %q %v", path, err)
		}
	}
	rejected()
	if err := os.WriteFile(relay, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	rejected()
	if err := os.Remove(relay); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(os.Args[0], relay); err != nil {
		t.Fatal(err)
	}
	rejected()
}

func TestExtensionInventoryDoesNotQueueBehindDesktop(t *testing.T) {
	host, _, _, _ := computerBindingFixture(t)
	hub, _, peer := extensionFixture(t, host)
	host.extension = hub
	ctx := computerPermissionContext(t, "full_access")
	host.connectMu.Lock()
	defer host.connectMu.Unlock()
	done := make(chan error, 1)
	go func() {
		inventory, err := host.ComputerTargets(ctx, TargetToolCall{ThreadID: "thread-first", ToolName: "computer_list_targets", Arguments: json.RawMessage("{\"browser_source\":\"system\"}")}, ToolTargetPolicy{})
		if err == nil && (len(inventory.Candidates) != 2 || inventory.BrowserSource != "system") {
			t.Errorf("expected connected tab and new tab, got %+v", inventory)
		}
		done <- err
	}()
	_ = peer.SetReadDeadline(time.Now().Add(time.Second))
	raw, err := browserbridge.ReadMessage(peer, 1<<20)
	var request struct{ ID, Command string }
	if err != nil || json.Unmarshal(raw, &request) != nil || request.Command != "inventory" {
		t.Fatalf("missing inventory request: %v %s", err, raw)
	}
	if err := browserbridge.WriteMessage(peer, map[string]any{"id": request.ID, "result": []ComputerBrowserTab{{ID: "7", Title: "Work", URL: "https://fixture.test/"}}}, 1<<20); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("system inventory blocked on unrelated desktop operation")
	}
}

func TestExtensionPendingHandshakesAreBoundedPrivateAndCancellable(t *testing.T) {
	hub := &computerExtensionHub{profiles: make(map[string]*computerExtensionClient)}
	rt := &ComputerUseRuntime{extension: hub}
	for range 16 {
		_, entered := startExtensionHandshake(t, hub, true)
		<-entered
	}
	overflow, _ := startExtensionHandshake(t, hub, false)
	_ = overflow.SetReadDeadline(time.Now().Add(time.Second))
	if raw, err := browserbridge.ReadMessage(overflow, 1<<20); !errors.Is(err, io.EOF) {
		t.Fatalf("over-capacity handshake: %s %v", raw, err)
	}
	if profiles := rt.extensionProfiles(); len(profiles) != 0 {
		t.Fatal("published pending handshakes")
	}
	done := make(chan struct{})
	go func() { hub.close(); close(done) }()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("shutdown did not interrupt pending ready writes")
	}
	if len(hub.profiles)+len(hub.admitting) != 0 {
		t.Fatal("leaked profile reservation")
	}
}

func TestExtensionSnapshotRejectsChangedPrivacyOwner(t *testing.T) {
	rt := &ComputerUseRuntime{}
	source, _ := browserHostFixture(t, func(w http.ResponseWriter, req *http.Request) {
		var cmd struct{ ID string }
		_ = json.NewDecoder(req.Body).Decode(&cmd)
		rt.connectMu.Lock()
		rt.mu.Lock()
		rt.browserHost = nil
		rt.mu.Unlock()
		rt.connectMu.Unlock()
		_ = json.NewEncoder(w).Encode(map[string]any{"id": cmd.ID, "result": []ComputerBrowserTab{{ID: "7"}}})
	})
	rt.browserHost = source
	tabs, err := rt.personalInventoryPrivacy(t.Context(), "extension:fixture", []ComputerBrowserTab{{ID: "7"}})
	if !errors.Is(err, errBrowserHostFailed) || len(tabs) > 0 {
		t.Fatalf("published a stale privacy decision: %v %v", tabs, err)
	}
}
