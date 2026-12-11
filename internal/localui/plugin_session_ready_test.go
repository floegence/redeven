package localui

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionhop"
)

func newPluginSessionReadyTestServer(credential string, timeout time.Duration) *Server {
	return &Server{
		pluginAccess: map[string]*pluginAccessSession{
			"access": {state: pluginAccessActive, pending: make(map[string]struct{})},
		},
		activePluginSession: map[string]activePluginSessionBinding{
			"channel": {
				accessSessionID: "access",
				credentialHash:  sha256.Sum256([]byte(credential)),
				state:           pluginSessionBindingInitializing,
				settled:         make(chan struct{}),
			},
		},
		pluginSessionReadyTimeout: timeout,
	}
}

func newPendingPluginSessionReadyTestServer(credential string, timeout time.Duration) *Server {
	settled := make(chan struct{})
	return &Server{
		pending: map[string]pendingDirect{
			"channel": {
				accessSessionID:      "access",
				pluginCredentialHash: sha256.Sum256([]byte(credential)),
				settled:              settled,
			},
		},
		pluginAccess: map[string]*pluginAccessSession{
			"access": {
				state:   pluginAccessActive,
				pending: map[string]struct{}{"channel": {}},
			},
		},
		activePluginSession:       make(map[string]activePluginSessionBinding),
		pluginSessionReadyTimeout: timeout,
	}
}

func newPluginSessionReadyHTTPRequest(credential string) *http.Request {
	request := httptest.NewRequest(http.MethodPost, "http://localhost/api/local/app/session/ready", bytes.NewBufferString(`{"channel_id":"channel"}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set(sessionhop.HeaderAppSessionCredential, credential)
	return request
}

func TestInFlightIssuanceSurvivesChannelReleaseButHonorsLogout(t *testing.T) {
	server := newPendingPluginSessionReadyTestServer("credential", time.Second)
	access := server.pluginAccess["access"]
	access.issuing++
	server.releaseAcceptedSession("channel")
	if server.pluginAccess["access"] != access || access.state != pluginAccessActive {
		t.Fatal("closing the previous channel interrupted an in-flight acquisition")
	}
	server.closePluginAccessSession("access")
	if server.pluginAccess["access"] != access || access.state != pluginAccessClosing {
		t.Fatal("logout did not invalidate the in-flight acquisition")
	}
	access.issuing--
	server.removePluginAccessIfUnusedLocked("access")
	if server.pluginAccess["access"] != nil {
		t.Fatal("finished acquisition retained the logged-out access session")
	}
}

func TestHostActivationWaitersReleaseWhenBindingsEnd(t *testing.T) {
	for _, outcome := range []string{"pending_release", "active_release", "shutdown", "expired"} {
		t.Run(outcome, func(t *testing.T) {
			server := newPendingPluginSessionReadyTestServer("credential", time.Second)
			activation := session.NewLocalActivation()
			pending := server.pending["channel"]
			pending.activation = activation
			pending.initExpireAtUnixS = time.Now().Add(-time.Minute).Unix()
			server.pending["channel"] = pending
			switch outcome {
			case "pending_release":
				server.releaseAcceptedSession("channel")
			case "active_release":
				delete(server.pending, "channel")
				server.activePluginSession["channel"] = activePluginSessionBinding{accessSessionID: "access", activation: activation}
				server.releaseAcceptedSession("channel")
			case "shutdown":
				server.beginDirectShutdown()
			case "expired":
				server.sweepExpiredAt(time.Now())
			}
			select {
			case <-activation.Done():
			default:
				t.Fatal("closed binding retained a host activation waiter")
			}
			activation.Settle(true)
			if activation.Wait(t.Context()) {
				t.Fatal("late activation admitted a closed binding")
			}
		})
	}
}

func TestPluginSessionReadyWaitsForExactBinding(t *testing.T) {
	server := newPluginSessionReadyTestServer("credential", time.Second)
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		response := httptest.NewRecorder()
		server.handlePluginSessionReady(response, newPluginSessionReadyHTTPRequest("credential"))
		done <- response
	}()

	select {
	case <-done:
		t.Fatal("readiness request completed before the plugin session became ready")
	case <-time.After(20 * time.Millisecond):
	}
	server.markAcceptedPluginSessionReady("channel", "access", sha256.Sum256([]byte("credential")))

	select {
	case response := <-done:
		if response.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want 204; body=%q", response.Code, response.Body.String())
		}
	case <-time.After(time.Second):
		t.Fatal("readiness request did not complete after activation")
	}
}

func TestPluginSessionReadyWaitsWhileBindingIsPending(t *testing.T) {
	server := newPendingPluginSessionReadyTestServer("credential", time.Second)
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		response := httptest.NewRecorder()
		server.handlePluginSessionReady(response, newPluginSessionReadyHTTPRequest("credential"))
		done <- response
	}()

	select {
	case response := <-done:
		t.Fatalf("readiness request completed before pending promotion: status=%d body=%q", response.Code, response.Body.String())
	case <-time.After(20 * time.Millisecond):
	}

	server.pendingMu.Lock()
	server.directMu.Lock()
	pending := server.pending["channel"]
	delete(server.pending, "channel")
	delete(server.pluginAccess["access"].pending, "channel")
	server.activePluginSession["channel"] = activePluginSessionBinding{
		accessSessionID: "access",
		credentialHash:  pending.pluginCredentialHash,
		state:           pluginSessionBindingInitializing,
		settled:         pending.settled,
	}
	server.directMu.Unlock()
	server.pendingMu.Unlock()
	server.markAcceptedPluginSessionReady("channel", "access", sha256.Sum256([]byte("credential")))

	select {
	case response := <-done:
		if response.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want 204; body=%q", response.Code, response.Body.String())
		}
	case <-time.After(time.Second):
		t.Fatal("readiness request did not complete after pending promotion")
	}
}

func TestPluginSessionReadyIgnoresSupersededActivationCallback(t *testing.T) {
	server := newPluginSessionReadyTestServer("credential", 10*time.Millisecond)
	server.markAcceptedPluginSessionReady("channel", "old-access", sha256.Sum256([]byte("old-credential")))

	response := httptest.NewRecorder()
	server.handlePluginSessionReady(response, newPluginSessionReadyHTTPRequest("credential"))
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503; body=%q", response.Code, response.Body.String())
	}
}

func TestPluginSessionReadyRejectsWrongCredentialImmediately(t *testing.T) {
	server := newPluginSessionReadyTestServer("credential", time.Second)
	response := httptest.NewRecorder()
	server.handlePluginSessionReady(response, newPluginSessionReadyHTTPRequest("wrong"))
	if response.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403; body=%q", response.Code, response.Body.String())
	}
}

func TestAppSessionReadyDoesNotAcceptRetiredCredentialHeader(t *testing.T) {
	server := newPluginSessionReadyTestServer("credential", time.Second)
	request := newPluginSessionReadyHTTPRequest("")
	request.Header.Del(sessionhop.HeaderAppSessionCredential)
	request.Header.Set("X-Redeven-Plugin-Session", "credential")
	response := httptest.NewRecorder()
	server.handlePluginSessionReady(response, request)
	if response.Code != http.StatusForbidden {
		t.Fatalf("obsolete credential header returned %d, want 403", response.Code)
	}
}

func TestPluginSessionReadyWakesWhenBindingCloses(t *testing.T) {
	server := newPluginSessionReadyTestServer("credential", time.Second)
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		response := httptest.NewRecorder()
		server.handlePluginSessionReady(response, newPluginSessionReadyHTTPRequest("credential"))
		done <- response
	}()
	time.Sleep(20 * time.Millisecond)
	server.removeActivePluginSessionBinding("channel")

	select {
	case response := <-done:
		if response.Code != http.StatusGone {
			t.Fatalf("status = %d, want 410; body=%q", response.Code, response.Body.String())
		}
	case <-time.After(time.Second):
		t.Fatal("readiness request remained blocked after session close")
	}
}

func TestPluginSessionReadyTimesOutAsRetryableServiceFailure(t *testing.T) {
	server := newPluginSessionReadyTestServer("credential", 10*time.Millisecond)
	response := httptest.NewRecorder()
	server.handlePluginSessionReady(response, newPluginSessionReadyHTTPRequest("credential"))
	if response.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503; body=%q", response.Code, response.Body.String())
	}
	var body apiResp
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Error == nil || !body.Error.Retryable {
		t.Fatalf("timeout error = %#v, want retryable", body.Error)
	}
}
