package localui

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/testutil/cloudfixture"
)

func TestFlowerWorkspaceAccessRequiresHostAndStrictBody(t *testing.T) {
	server := &runtimeControlServer{token: "owner-token"}
	for _, tc := range []struct {
		method, token, origin, body string
		want                        int
	}{
		{"GET", "", "", "", 401},
		{"POST", "application-login", "", "{}", 401},
		{"POST", "owner-token", "https://browser.example", "{}", 403},
		{"POST", "owner-token", "", `{"mode":"off"}`, 400},
		{"POST", "owner-token", "", `{"expected_version":"version","mode":"read","binding":{}}`, 400},
		{"POST", "owner-token", "", `{} {}`, 400},
		{"DELETE", "owner-token", "", "", 405},
	} {
		req := httptest.NewRequest(tc.method, "http://127.0.0.1:1234/v2/cloud/flower-workspace", strings.NewReader(tc.body))
		req.RemoteAddr = "127.0.0.1:2000"
		req.Header.Set("Authorization", "Bearer "+tc.token)
		req.Header.Set("Origin", tc.origin)
		response := httptest.NewRecorder()
		server.routes().ServeHTTP(response, req)
		if response.Code != tc.want {
			t.Fatalf("%s: got %d, want %d", tc.method, response.Code, tc.want)
		}
	}
}

func TestFlowerWorkspaceAccessOnRunningHost(t *testing.T) {
	path := writeTestConfig(t)
	association := cloudfixture.Association("runtime_local_ui_test", "cloud-env")
	_, err := config.Update(path, func(cfg *config.Config) error {
		cfg.LocalEnvironmentPublicID, cfg.CloudAssociation = association.RuntimePublicID, association
		cfg.CloudOrigin, cfg.CloudID, cfg.AccessPointOrigin = association.CloudOrigin, association.CloudID, association.RegionOrigin
		cfg.EnvironmentID, cfg.BindingGeneration = association.Binding.EnvPublicID, association.Binding.Generation
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	runtime := newRuntimeHealthTestAgent(t, path, accessgate.New(accessgate.Options{}))
	control, err := newRuntimeControlServer(runtime, nil, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := control.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = control.Close() })
	endpoint := control.Endpoint()
	client := http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	call := func(method string, update *config.FlowerAccessUpdate, status int) config.FlowerWorkspaceAccess {
		t.Helper()
		var body io.Reader
		if update != nil {
			raw, err := json.Marshal(update)
			if err != nil {
				t.Fatal(err)
			}
			body = bytes.NewReader(raw)
		}
		req, err := http.NewRequestWithContext(t.Context(), method, endpoint.BaseURL+"/v2/cloud/flower-workspace", body)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+endpoint.Token)
		resp, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var result struct {
			OK   bool                         `json:"ok"`
			Data config.FlowerWorkspaceAccess `json:"data"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&result); err != nil || resp.StatusCode != status || result.OK != (status == 200) || resp.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: status %d, ok %t, err %v", method, resp.StatusCode, result.OK, err)
		}
		return result.Data
	}
	initial := call("GET", nil, 200)
	meta := &session.Meta{ChannelID: "member", UserPublicID: "alice", CanRead: true, CanWrite: true, CanExecute: true, EndpointID: association.Binding.EnvPublicID, NamespacePublicID: association.NamespacePublicID, CloudBinding: association.Binding.BindingFence}
	previous := initial
	for _, mode := range []config.FlowerAccessMode{config.FlowerAccessRead, config.FlowerAccessCollaborate, config.FlowerAccessOff} {
		updated := call("POST", &config.FlowerAccessUpdate{Mode: mode, ExpectedVersion: previous.Version}, 200)
		if current := call("GET", nil, 200); current != updated || current.Mode != mode || current.Version == previous.Version || current.Binding != association.Binding.BindingFence {
			t.Fatalf("failed to read back %s", mode)
		}
		cfg, err := config.Load(path)
		if err != nil || cfg.CanReadLocalFlowerHistory(meta) != (mode != config.FlowerAccessOff) || cfg.CanWriteSharedFlowerWorkspace(meta) != (mode == config.FlowerAccessCollaborate) {
			t.Fatalf("effective access after %s: %v", mode, err)
		}
		previous = updated
	}
	call("POST", &config.FlowerAccessUpdate{Mode: config.FlowerAccessCollaborate, ExpectedVersion: initial.Version}, 409)
	if current := call("GET", nil, 200); current != previous {
		t.Fatal("stale owner request changed current access")
	}
}
