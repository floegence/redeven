package redevpluginintegration

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/redevpluginintegration/authorreference"
	"github.com/floegence/redevplugin/v3/pkg/authorguide"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/version"
)

func TestAuthorCapabilitiesInspectUnprivilegedPreviewWithoutRunningFlower(t *testing.T) {
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { calls.Add(1); w.WriteHeader(500) }))
	defer provider.Close()
	f := authorConversationFixture(t, config.AIProvider{ID: "fixture", Type: "deepseek", BaseURL: provider.URL, Models: []config.AIProviderModel{{ModelName: "deepseek-flash"}}})
	a := f.integration.author
	for _, declared := range []bool{false, true} {
		t.Run(map[bool]string{false: "binding_without_methods", true: "declared_without_grants"}[declared], func(t *testing.T) {
			d, ctx, owner, artifact := stageAuthorConversation(t, f, t.Name(), func(source map[string]any) {
				if !declared {
					source["methods"] = []any{}
				}
			})
			env, err := a.environment(ctx, owner, d.WorkspaceID, f.meta)
			if err != nil {
				t.Fatal(err)
			}
			if unapplied := a.inspectAuthorPreview(ctx, f.meta, d.WorkspaceID); unapplied.State != "not_applied" || unapplied.Preview != nil && unapplied.Preview.Capabilities != nil {
				t.Fatalf("unapplied artifact was treated as an active preview: %+v", unapplied)
			}
			if err = env.Apply(ctx, artifact.ID); err != nil {
				t.Fatal(err)
			}
			before, err := env.Host().ListPermissionGrants(ctx, host.ListPermissionGrantsRequest{PluginInstanceID: env.Snapshot().PluginInstanceID})
			if err != nil {
				t.Fatal(err)
			}
			result, err := a.AuthorOperation(ctx, f.meta, d.WorkspaceID, "status", map[string]any{"binding_id": "flower", "method": "agent.conversation.configure"})
			if err != nil {
				t.Fatal(err)
			}
			status := result.(map[string]any)
			inspection := status["preview_inspection"].(authorCapabilityInspection)
			if inspection.State != "observed" || inspection.Preview.ArtifactID != artifact.ID || inspection.Preview.WorkspaceID != d.WorkspaceID || inspection.Preview.Capabilities.PluginInstanceID != env.Snapshot().PluginInstanceID || inspection.Preview.Capabilities.PluginInstanceID == f.installed {
				t.Fatalf("inspection lost exact preview: %+v", inspection)
			}
			bindings := inspection.Preview.Capabilities.Bindings
			if len(bindings) != 1 || !bindings[0].AdapterRegistered || !bindings[0].OfficialView || len(bindings[0].Methods) != 1 {
				t.Fatalf("binding: %+v", bindings)
			}
			method := bindings[0].Methods[0]
			if method.Declared != declared || !method.ConfirmationRequired {
				t.Fatalf("method: %+v", method)
			}
			if !declared && (!reflect.DeepEqual(method.Blockers, []string{"method_not_declared"}) || len(method.MissingPermissions) != 0) {
				t.Fatalf("missing declaration misdiagnosed: %+v", method)
			}
			if declared && (len(method.MissingPermissions) != 0 || len(method.Blockers) != 0) {
				t.Fatalf("declared development method blocked: %+v", method)
			}
			if !reflect.DeepEqual(status["documentation"], authorguide.Catalog()) {
				t.Fatal("unreleased documentation catalog")
			}
			after, err := env.Host().ListPermissionGrants(ctx, host.ListPermissionGrantsRequest{PluginInstanceID: env.Snapshot().PluginInstanceID})
			if err != nil || len(before) != 0 || !reflect.DeepEqual(before, after) {
				t.Fatal("inspection changed grants", err)
			}
			conversations, err := f.store.InstallationBindings(ctx, f.meta.EndpointID, env.Snapshot().PluginInstanceID)
			if err != nil || len(conversations) != 0 {
				t.Fatal("inspection created Flower state", err)
			}
			request := authenticatedRequest(http.MethodGet, "/_redevplugin/api/plugins/author/workspaces/"+d.WorkspaceID+"/capabilities", f.meta.ChannelID)
			request.Host = "env.example.test"
			request.Header.Set("Origin", "https://env.example.test")
			request = WithRouteRole(request, RouteRoleEnvTrusted)
			request, err = WithTrustedOrigin(request, "https://env.example.test")
			if err != nil {
				t.Fatal(err)
			}
			response := httptest.NewRecorder()
			f.integration.Handler().ServeHTTP(response, request)
			if response.Code != 200 || !strings.Contains(response.Body.String(), inspection.Preview.Capabilities.PluginInstanceID) || strings.Contains(response.Body.String(), "settings_target") {
				t.Fatalf("UI inspection: %d %s", response.Code, response.Body.String())
			}
			for _, secret := range []string{"csrf_token", "asset_ticket", "gateway_token", "surface_instance_id"} {
				if strings.Contains(response.Body.String(), secret) {
					t.Fatal("inspection leaks browser credentials", secret)
				}
			}
			for _, ref := range status["documentation"].([]authorguide.Reference) {
				document, err := a.AuthorOperation(ctx, f.meta, d.WorkspaceID, "read_guide", map[string]any{"document_id": ref.ID})
				if err != nil {
					t.Fatal(err)
				}
				if raw, err := json.Marshal(document); err != nil || len(raw) > 11800 {
					t.Fatalf("actual %s guide exceeds model budget: %d, %v", ref.ID, len(raw), err)
				}
				result := document.(map[string]any)
				guide := result["reference"].(authorguide.Document)
				if guide.Reference != ref || guide.PlatformVersion != version.CurrentPlatformVersion() {
					t.Fatal("guide and catalog differ", ref)
				}
				if ref.ID == "agent-conversation" {
					if result["sdk_section"] != "sdk" || !strings.Contains(guide.Content, "temporary.reply") || !strings.Contains(guide.Content, "createAgentClient") || !strings.Contains(guide.Content, "thread.findSend(requestId).result()") {
						t.Fatal("missing host-specific lifetime and error guidance")
					}
					if guide.Binding == nil || guide.Binding.Contract != bindings[0].Contract {
						t.Fatal("guide and runtime contract differ")
					}
					if result["next_section"] != "methods" || len(guide.Methods) != 0 {
						t.Fatal("missing method section link")
					}
					page, err := a.AuthorOperation(ctx, f.meta, d.WorkspaceID, "read_guide", map[string]any{"document_id": ref.ID, "section": "methods"})
					if err != nil {
						t.Fatal(err)
					}
					if raw, err := json.Marshal(page); err != nil || len(raw) > 11800 {
						t.Fatalf("methods budget: %d, %v", len(raw), err)
					}
					methods := page.(map[string]any)["reference"].(authorguide.Document)
					contracts, err := authorreference.FlowerContracts()
					if err != nil {
						t.Fatal(err)
					}
					names := page.(map[string]any)["methods"].([]string)
					if methods.Binding.Contract != bindings[0].Contract || len(methods.Methods) != 0 || len(names) != len(contracts[0].Contract.Methods) {
						t.Fatal("method section not bound to host registration")
					}
					for index, method := range contracts[0].Contract.Methods {
						if names[index] != method.Name {
							t.Fatalf("incorrect method index: %v", names)
						}
						entry, err := a.AuthorOperation(ctx, f.meta, d.WorkspaceID, "read_guide", map[string]any{"document_id": ref.ID, "method": method.Name})
						if err != nil {
							t.Fatal(err)
						}
						example := entry.(map[string]any)["method"].(authorguide.Method)
						if example.Declaration.Route.TargetMethod != method.Name || example.Effect != method.Effect || !reflect.DeepEqual(example.RequiredPermissions, method.RequiredPermissions) || example.ConfirmationRequired != (method.Confirmation != nil && method.Confirmation.Mode == "required") {
							t.Fatal("incorrect method example", method.Name)
						}
					}
				}
			}
			if _, err = a.AuthorOperation(ctx, f.meta, d.WorkspaceID, "read_guide", map[string]any{"document_id": "../../secrets"}); err == nil {
				t.Fatal("guide accepted a path")
			}
			foreign := *f.meta
			foreign.UserPublicID = "someone-else"
			if _, err = a.AuthorOperation(ctx, &foreign, d.WorkspaceID, "status", nil); err == nil {
				t.Fatal("foreign source access")
			}
			disconnected := *f.meta
			disconnected.ChannelID = "gone"
			result, err = a.AuthorOperation(ctx, &disconnected, d.WorkspaceID, "status", nil)
			if err != nil {
				t.Fatal(err)
			}
			unknown := result.(map[string]any)["preview_inspection"].(authorCapabilityInspection)
			if unknown.State != "unavailable" || unknown.Preview != nil {
				t.Fatalf("disconnected is not unknown: %+v", unknown)
			}
			filterAuthorInspection(&inspection, "missing-binding", "agent.conversation.configure")
			if inspection.Filter["matching_bindings"] != 0 || inspection.Filter["matching_methods"] != 0 {
				t.Fatal("empty filter was silently replaced")
			}
		})
	}
	if calls.Load() != 0 {
		t.Fatal("inspection invoked a provider")
	}
}
