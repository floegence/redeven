package localui

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"testing"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
)

func TestPlacementBridgeRejectsInvalidAuthority(t *testing.T) {
	runtime := newDesktopBridgeTestServer(t, nil)
	bridge := desktopBridgeEndpointForServer(t, runtime)
	for _, probe := range []struct {
		name       string
		authorized bool
		values     []string
		status     int
	}{
		{"missing credential", false, []string{"127.0.0.1:12345"}, http.StatusUnauthorized},
		{"wrong endpoint", true, []string{"127.0.0.1:12346"}, http.StatusForbidden},
		{"duplicate endpoints", true, []string{"127.0.0.1:12345", "127.0.0.1:12345"}, http.StatusForbidden},
	} {
		t.Run(probe.name, func(t *testing.T) {
			request, err := http.NewRequestWithContext(t.Context(), http.MethodGet, bridge.URL+flowersec.WebSocketDirectPath, nil)
			if err != nil {
				t.Fatal(err)
			}
			request.Host = "127.0.0.1:12345"
			request.Header[localBridgeAuthorityHeader] = probe.values
			client := http.DefaultClient
			if probe.authorized {
				client = bridge.Client()
			}
			response, err := client.Do(request)
			if err != nil {
				t.Fatal(err)
			}
			defer response.Body.Close()
			if response.StatusCode != probe.status {
				t.Fatalf("status = %d, want %d", response.StatusCode, probe.status)
			}
		})
	}
}

func TestPlacementBridgeBrowserOpensEnvironment(t *testing.T) {
	if os.Getenv("REDEVEN_PLACEMENT_BRIDGE_BROWSER") != "1" {
		t.Skip("requires built Env App assets and a Playwright browser")
	}
	runtime := newDesktopBridgeTestServer(t, nil)
	runtime.appServer = runtime.a.CodeAppServer()
	backend, err := url.Parse(runtime.localUIBridgeURL)
	if err != nil {
		t.Fatal(err)
	}
	frontend := httptest.NewUnstartedServer(nil)
	defer frontend.Close()
	authority := frontend.Listener.Addr().String()
	if backend.Host == authority {
		t.Fatal("placement fixture must use two distinct loopback ports")
	}
	frontend.Config.Handler = &httputil.ReverseProxy{Rewrite: func(request *httputil.ProxyRequest) {
		request.SetURL(backend)
		request.Out.Host = request.In.Host
		request.Out.Header.Set(localDesktopBridgeTokenHeader, runtime.localUIBridgeToken)
		request.Out.Header.Del(localBridgeAuthorityHeader)
		if request.In.URL.Path == flowersec.WebSocketDirectPath {
			request.Out.Header.Set(localBridgeAuthorityHeader, authority)
		}
	}}
	frontend.Start()
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	command := exec.CommandContext(ctx, "node", "../envapp/ui_src/scripts/checkPlacementBridgeOpen.mjs", frontend.URL)
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("open through placement bridge: %v\n%s", err, output)
	}
}
