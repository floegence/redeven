package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestPlatformOutagePreservesLocalModels(t *testing.T) {
	edge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusServiceUnavailable) }))
	defer edge.Close()
	cfg := &config.AIConfig{CurrentModelID: "local/local-model", Providers: []config.AIProvider{{ID: "local", Type: "openai_compatible", BaseURL: "http://127.0.0.1:19001/v1", Models: []config.AIProviderModel{{ModelName: "local-model", ContextWindow: 32000, MaxOutputTokens: 1024}}}}}
	svc := &Service{cfg: cfg}
	meta := &session.Meta{EndpointID: "env", UserPublicID: "user"}
	before, err := svc.ListModelsForSession(t.Context(), meta)
	if err != nil || len(before.Models) != 1 {
		t.Fatalf("local baseline failed: %+v %v", before, err)
	}
	baseline, err := svc.resolveRunModel(t.Context(), cfg, "local/local-model", "", &run{cfg: cfg, sessionMeta: meta})
	if err != nil || baseline.ID != "local/local-model" {
		t.Fatalf("local run baseline failed: %+v %v", baseline, err)
	}
	meta.PlatformAIGrant = "grant"
	meta.PlatformAIGatewayURL = edge.URL
	meta.PlatformAIEntitlementVersion = 1
	after, err := svc.ListModelsForSession(t.Context(), meta)
	t.Logf("local model catalog before platform metadata: %d models; with unavailable platform: models=%v error=%v", len(before.Models), after, err)
	if err != nil || after == nil || len(after.Models) != 1 || after.Runtime.PlatformError != "" {
		t.Fatalf("local catalog unavailable: %+v %v", after, err)
	}
	_, err = svc.resolveRunModel(t.Context(), cfg, "local/local-model", "", &run{cfg: cfg, sessionMeta: meta})
	t.Logf("explicit local model run with unavailable platform: %v", err)
	if err != nil {
		t.Fatalf("local model blocked: %v", err)
	}
	if _, err = svc.resolveRunModel(t.Context(), cfg, "platform/test", "", &run{cfg: cfg, sessionMeta: meta}); err == nil {
		t.Fatal("unavailable platform accepted")
	}
}

func TestPlatformPreferenceCannotOverrideExplicitLocalSelection(t *testing.T) {
	var revoked atomic.Bool
	edge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if revoked.Load() {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		if r.URL.Path == "/api/ai/v1/leases/renew" {
			_ = json.NewEncoder(w).Encode(platformGatewayLease{Token: "token", RenewalToken: "renewal", ExpiresAtUnix: time.Now().Add(time.Minute).Unix(), EntitlementVersion: 1})
		} else {
			_ = json.NewEncoder(w).Encode(platformModelCatalog{Models: []platformCatalogModel{{ModelID: "test", DisplayName: "Test", Available: true, Capabilities: []string{"text", "chat"}, ContextWindow: 32000, MaxOutputTokens: 1024}}})
		}
	}))
	t.Cleanup(edge.Close)
	cfg := &config.AIConfig{CurrentModelID: "local/local-model", Providers: []config.AIProvider{{ID: "local", Type: "openai_compatible", BaseURL: "http://127.0.0.1:19001/v1", Models: []config.AIProviderModel{{ModelName: "local-model", ContextWindow: 32000, MaxOutputTokens: 1024}}}}}
	svc := &Service{cfg: cfg}
	meta := &session.Meta{EndpointID: "env", UserPublicID: "user", PlatformAIGrant: "grant", PlatformAIGatewayURL: edge.URL, PlatformAIEntitlementVersion: 1}
	if _, err := svc.refreshPlatformCatalog(t.Context(), meta); err != nil {
		t.Fatal(err)
	}
	if err := svc.SetCurrentModelForSession(t.Context(), meta, "platform/test", nil); err != nil {
		t.Fatal(err)
	}
	revoked.Store(true)
	resolved, err := svc.resolveRunModel(t.Context(), cfg, "", "", &run{cfg: cfg, sessionMeta: meta})
	if err != nil || resolved.ID != "platform/test" {
		t.Fatal("cached selection silently changed source")
	}
	gateway, err := newPlatformGatewayProvider(edge.URL, meta.PlatformAIGrant, "test", 1)
	if err != nil {
		t.Fatal(err)
	}
	if err = gateway.(*platformGatewayProvider).renew(t.Context()); err == nil {
		t.Fatal("cached metadata bypassed revocation")
	}

	if err := svc.SetCurrentModelForSession(t.Context(), meta, "local/local-model", func(*config.AIConfig) error { return nil }); err != nil {
		t.Fatal(err)
	}
	revoked.Store(false)
	listed, err := svc.ListModelsForSession(t.Context(), meta)
	if err != nil || listed.CurrentModel != "local/local-model" {
		t.Fatalf("platform preference reclaimed selection: %+v %v", listed, err)
	}
}

func TestExplicitLocalModelOperationsDoNotContactPlatform(t *testing.T) {
	var calls atomic.Int32
	edge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { calls.Add(1); w.WriteHeader(503) }))
	t.Cleanup(edge.Close)
	cfg := &config.AIConfig{CurrentModelID: "local/local-model", Providers: []config.AIProvider{{ID: "local", Type: "openai_compatible", BaseURL: "http://127.0.0.1:19001/v1", Models: []config.AIProviderModel{{ModelName: "local-model", ContextWindow: 32000, MaxOutputTokens: 1024}}}}}
	svc := &Service{cfg: cfg}
	meta := &session.Meta{EndpointID: "env", UserPublicID: "user", PlatformAIGrant: "grant", PlatformAIGatewayURL: edge.URL, PlatformAIEntitlementVersion: 1}
	if _, err := svc.resolveRunModel(t.Context(), cfg, "local/local-model", "", &run{cfg: cfg, sessionMeta: meta}); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := svc.threadReasoningDefaults(t.Context(), meta, "local/local-model"); err != nil {
		t.Fatal(err)
	}
	_ = svc.AttachmentCapabilitiesForSession(t.Context(), meta, "local/local-model")
	if calls.Load() != 0 {
		t.Fatalf("local operations contacted platform %d times", calls.Load())
	}
}

func TestExplicitModelThreadOperationsStayIndependentOfPlatform(t *testing.T) {
	for _, outage := range []string{"unavailable", "revoked", "timeout"} {
		t.Run(outage, func(t *testing.T) {
			var calls atomic.Int32
			edge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				switch outage {
				case "revoked":
					w.WriteHeader(http.StatusForbidden)
				case "timeout":
					<-r.Context().Done()
				default:
					w.WriteHeader(http.StatusServiceUnavailable)
				}
			}))
			t.Cleanup(edge.Close)
			cfg := &config.AIConfig{CurrentModelID: "local/first", Providers: []config.AIProvider{{
				ID: "local", Type: "openai_compatible", BaseURL: "http://127.0.0.1:19001/v1",
				Models: []config.AIProviderModel{
					{ModelName: "first", ContextWindow: 32000, MaxOutputTokens: 1024, InputModalities: []string{"text", "image"}},
					{ModelName: "second", ContextWindow: 32000, MaxOutputTokens: 1024, InputModalities: []string{"text", "image"}},
				},
			}}}
			svc := newTestService(t, cfg)
			meta := testSendTurnMeta()
			meta.PlatformAIGrant, meta.PlatformAIGatewayURL, meta.PlatformAIEntitlementVersion = "grant", edge.URL, 1
			// Explicit selections must override even a previously selected platform model.
			svc.platformModelPreferences = map[string]platformModelPreference{platformPreferenceScope(meta): {model: "platform/unavailable", used: time.Now()}}
			desktopIDs := []string{desktopModelSourceModelIDPrefix + "first", desktopModelSourceModelIDPrefix + "second"}
			source, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
				if frame.Method != "ai.models.list" {
					return testDesktopModelSourceError(frame.ID, "METHOD_NOT_FOUND", "unexpected method")
				}
				return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceModelSnapshot{
					Configured: true, CurrentModel: desktopIDs[0],
					Models: []DesktopModelSourceModel{
						{ID: desktopIDs[0], ContextWindow: 32000, MaxOutputTokens: 1024, InputModalities: []string{"text", "image"}, SupportsImageInput: true},
						{ID: desktopIDs[1], ContextWindow: 32000, MaxOutputTokens: 1024, InputModalities: []string{"text", "image"}, SupportsImageInput: true},
					},
				})
			})
			t.Cleanup(cleanup)
			// Transport connection precedes the first observed model catalog.
			// This test starts after Desktop has offered these selectable models.
			if _, err := source.ListModels(t.Context()); err != nil {
				t.Fatalf("prepare desktop model catalog: %v", err)
			}
			svc.desktopModelSource = source
			for _, models := range [][]string{{"local/first", "local/second"}, desktopIDs} {
				ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
				thread, err := svc.CreateThread(ctx, meta, "Independent model", models[0], "", "")
				if err != nil {
					cancel()
					t.Fatalf("create %s: %v", models[0], err)
				}
				if err := svc.SetThreadModel(ctx, meta, thread.ThreadID, models[1]); err != nil {
					cancel()
					t.Fatalf("switch to %s: %v", models[1], err)
				}
				stored, err := svc.GetThread(ctx, meta, thread.ThreadID)
				if err != nil || stored.ModelID != models[1] {
					cancel()
					t.Fatalf("persisted selection: %+v %v", stored, err)
				}
				resolved, err := svc.resolveRunModel(ctx, cfg, models[1], models[1], &run{cfg: cfg, sessionMeta: meta})
				if err != nil || resolved.ID != models[1] {
					cancel()
					t.Fatalf("resolve %s: %+v %v", models[1], resolved, err)
				}
				if _, _, known, err := svc.threadReasoningDefaults(ctx, meta, models[1]); err != nil || !known {
					cancel()
					t.Fatalf("reasoning for %s: known=%v error=%v", models[1], known, err)
				}
				capabilities := svc.AttachmentCapabilitiesForSession(ctx, meta, models[1])
				cancel()
				if !capabilities.Enabled {
					t.Fatalf("image attachment capability lost for %s: %+v", models[1], capabilities)
				}
			}
			if calls.Load() != 0 {
				t.Fatalf("explicit model operations contacted platform %d times", calls.Load())
			}
		})
	}
}

func TestRemovedPlatformSelectionRequiresExplicitReplacement(t *testing.T) {
	for _, local := range []bool{false, true} {
		for _, replacement := range []bool{false, true} {
			t.Run(fmt.Sprintf("local=%v/replacement=%v", local, replacement), func(t *testing.T) {
				var removed atomic.Bool
				edge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if r.URL.Path == "/api/ai/v1/leases/renew" {
						_ = json.NewEncoder(w).Encode(platformGatewayLease{Token: "token", RenewalToken: "renewal", ExpiresAtUnix: time.Now().Add(time.Minute).Unix(), EntitlementVersion: 1})
						return
					}
					catalog := platformModelCatalog{Models: []platformCatalogModel{}}
					aliases := []string{"selected"}
					if removed.Load() {
						aliases = nil
					}
					if replacement {
						aliases = append(aliases, "replacement")
					}
					for _, alias := range aliases {
						catalog.Models = append(catalog.Models, platformCatalogModel{ModelID: alias, Available: true, Capabilities: []string{"text", "chat"}, ContextWindow: 32000, MaxOutputTokens: 1024})
					}
					_ = json.NewEncoder(w).Encode(catalog)
				}))
				t.Cleanup(edge.Close)
				var cfg *config.AIConfig
				if local {
					cfg = &config.AIConfig{CurrentModelID: "local/local-model", Providers: []config.AIProvider{{ID: "local", Type: "openai_compatible", BaseURL: "http://127.0.0.1:19001/v1", Models: []config.AIProviderModel{{ModelName: "local-model", ContextWindow: 32000, MaxOutputTokens: 1024}}}}}
				}
				svc := newTestService(t, cfg)
				meta := testSendTurnMeta()
				meta.PlatformAIGrant, meta.PlatformAIGatewayURL, meta.PlatformAIEntitlementVersion = "grant", edge.URL, 1
				if _, err := svc.refreshPlatformCatalog(t.Context(), meta); err != nil {
					t.Fatal(err)
				}
				if err := svc.SetCurrentModelForSession(t.Context(), meta, "platform/selected", nil); err != nil {
					t.Fatal(err)
				}
				thread, err := svc.CreateThread(t.Context(), meta, "Original selection", "", "", "")
				if err != nil || thread.ModelID != "platform/selected" {
					t.Fatalf("create baseline: %+v %v", thread, err)
				}
				removed.Store(true)
				if _, err := svc.refreshPlatformCatalog(t.Context(), meta); err != nil {
					t.Fatal(err)
				}
				listed, err := svc.ListModelsForSession(t.Context(), meta)
				if err != nil || listed.CurrentModel != "platform/selected" || !slices.ContainsFunc(listed.Directory.Models, func(m ModelDirectoryModel) bool { return m.ID == "platform/selected" && m.State == "unavailable" }) {
					t.Fatalf("unavailable selection was lost: %+v %v", listed, err)
				}
				if replacement && !slices.ContainsFunc(listed.Models, func(m Model) bool { return m.ID == "platform/replacement" }) {
					t.Fatal("replacement missing from catalog")
				}
				for _, threadModel := range []string{"", thread.ModelID} {
					if got, err := svc.resolveRunModel(t.Context(), cfg, "", threadModel, &run{cfg: cfg, sessionMeta: meta}); err == nil {
						t.Fatalf("unavailable selection resolved to %+v", got)
					}
				}
				if created, err := svc.CreateThread(t.Context(), meta, "Unavailable default", "", "", ""); err == nil {
					t.Fatalf("created with unavailable default: %+v", created)
				}
				next := ""
				if local {
					next = "local/local-model"
				}
				if replacement {
					next = "platform/replacement"
				}
				if next != "" {
					if err := svc.SetCurrentModelForSession(t.Context(), meta, next, func(*config.AIConfig) error { return nil }); err != nil {
						t.Fatal(err)
					}
					listed, err = svc.ListModelsForSession(t.Context(), meta)
					if err != nil || listed.CurrentModel != next || listed.Runtime.PlatformError != "" {
						t.Fatalf("explicit replacement failed: %+v %v", listed, err)
					}
					created, err := svc.CreateThread(t.Context(), meta, "New selection", "", "", "")
					if err != nil || created.ModelID != next {
						t.Fatalf("create with replacement: %+v %v", created, err)
					}
					if got, err := svc.resolveRunModel(t.Context(), cfg, "", "", &run{cfg: cfg, sessionMeta: meta}); err != nil || got.ID != next {
						t.Fatalf("replacement resolution: %+v %v", got, err)
					}
				}
			})
		}
	}
}

func TestPlatformPreferenceTakesPrecedenceOverDesktopDefault(t *testing.T) {
	var removed atomic.Bool
	edge := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/ai/v1/leases/renew" {
			_ = json.NewEncoder(w).Encode(platformGatewayLease{Token: "token", RenewalToken: "renewal", ExpiresAtUnix: time.Now().Add(time.Minute).Unix(), EntitlementVersion: 1})
			return
		}
		catalog := platformModelCatalog{Models: []platformCatalogModel{}}
		if !removed.Load() {
			catalog.Models = []platformCatalogModel{{ModelID: "selected", Available: true, Capabilities: []string{"text", "chat"}, ContextWindow: 32000, MaxOutputTokens: 1024}}
		}
		_ = json.NewEncoder(w).Encode(catalog)
	}))
	t.Cleanup(edge.Close)
	svc := newTestService(t, nil)
	meta := testSendTurnMeta()
	meta.PlatformAIGrant, meta.PlatformAIGatewayURL, meta.PlatformAIEntitlementVersion = "grant", edge.URL, 1
	desktopID := desktopModelSourceModelIDPrefix + "default"
	source, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
		return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceModelSnapshot{Configured: true, CurrentModel: desktopID, Models: []DesktopModelSourceModel{{ID: desktopID, ContextWindow: 32000, MaxOutputTokens: 1024}}})
	})
	t.Cleanup(cleanup)
	source.SetCurrentModelID(desktopID)
	svc.desktopModelSource = source
	if _, err := svc.refreshPlatformCatalog(t.Context(), meta); err != nil {
		t.Fatal(err)
	}
	if err := svc.SetCurrentModelForSession(t.Context(), meta, "platform/selected", nil); err != nil {
		t.Fatal(err)
	}
	thread, err := svc.CreateThread(t.Context(), meta, "Platform preference", "", "", "")
	if err != nil || thread.ModelID != "platform/selected" {
		t.Fatalf("desktop overrode platform preference: %+v %v", thread, err)
	}
	if got, err := svc.resolveRunModel(t.Context(), nil, "", "", &run{sessionMeta: meta}); err != nil || got.ID != "platform/selected" {
		t.Fatalf("desktop overrode platform run: %+v %v", got, err)
	}
	removed.Store(true)
	if _, err := svc.refreshPlatformCatalog(t.Context(), meta); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateThread(t.Context(), meta, "Unavailable preference", "", "", ""); err == nil {
		t.Fatal("unavailable platform selection silently switched to Desktop")
	}
	if _, err := svc.resolveRunModel(t.Context(), nil, "", "", &run{sessionMeta: meta}); err == nil {
		t.Fatal("unavailable platform run silently switched to Desktop")
	}
	if err := svc.SetCurrentModelForSession(t.Context(), meta, desktopID, func(*config.AIConfig) error { return nil }); err != nil {
		t.Fatal(err)
	}
	if got, err := svc.resolveRunModel(t.Context(), nil, "", "", &run{sessionMeta: meta}); err != nil || got.ID != desktopID {
		t.Fatalf("explicit Desktop switch did not recover: %+v %v", got, err)
	}
}
