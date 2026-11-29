package appserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestExtensionOperationUsesPersistentRuntimeTarget(t *testing.T) {
	server := &Server{configPath: writeTestConfig(t)}
	cfg, err := config.Load(server.configPath)
	if err != nil {
		t.Fatal(err)
	}
	service, err := ai.NewService(ai.Options{StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", Config: appserverTestAIConfig()})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = service.Close() })
	for _, scenario := range []struct {
		name, endpoint, namespace, target string
		local                             bool
		status                            int
	}{
		{"direct", localEnvPublicID, localNamespacePublicID, "le_123", true, 200},
		{"runtime channel", localEnvPublicID, localNamespacePublicID, "le_123", false, 200},
		{"cloud", "env_123", "namespace_fixture", "le_123", false, 200},
		{"cloud endpoint as target", "env_123", "namespace_fixture", "env_123", false, 409},
		{"foreign runtime", "env_123", "namespace_fixture", "le_other", false, 409},
		{"foreign endpoint", "env_other", "namespace_fixture", "le_123", false, 403},
		{"foreign namespace", "env_123", "other", "le_123", false, 403},
		{"local route alias", localEnvPublicID, localNamespacePublicID, localEnvPublicID, true, 409},
		{"unattributed local identifiers", localEnvPublicID, localNamespacePublicID, "le_123", false, 403},
		{"previous binding generation", "env_123", "namespace_fixture", "le_123", false, 403},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"action":"list","kind":"plugin"}`))
			request.Header.Set("X-Redeven-Extension-Target", scenario.target)
			meta := &session.Meta{EndpointID: scenario.endpoint, NamespacePublicID: scenario.namespace, FloeApp: localFloeAppAgent, ChannelID: "active", UserPublicID: "member", CanRead: true}
			if scenario.endpoint == localEnvPublicID {
				meta.UserPublicID = localUserPublicID
				meta.LocalAppSession = scenario.name != "unattributed local identifiers"
			} else {
				meta.CloudBinding = cfg.CloudAssociation.Binding.BindingFence
				if scenario.name == "previous binding generation" {
					meta.CloudBinding.Generation++
				}
			}
			if scenario.local {
				meta.ChannelID = LocalUIChannelID
				request = WithLocalUIEnvRoute(request)
			}
			response := httptest.NewRecorder()
			server.handleExtensionOperation(response, request, service, meta, "query")
			if response.Code != scenario.status {
				t.Fatalf("status = %d, want %d: %s", response.Code, scenario.status, response.Body.String())
			}
			if response.Code == http.StatusOK {
				var receipt struct {
					Data struct{ Schema, Action, Target string }
				}
				if err := json.Unmarshal(response.Body.Bytes(), &receipt); err != nil || receipt.Data.Target != "le_123" || receipt.Data.Schema != ai.ExtensionProtocol || receipt.Data.Action != "list" {
					t.Fatalf("unexpected extension receipt: %s", response.Body.String())
				}
			}
		})
	}
}
