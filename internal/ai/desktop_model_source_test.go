package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	flprovider "github.com/floegence/floret/v7/provider"

	contextmodel "github.com/floegence/redeven/internal/ai/context/model"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/runtimeservice"
	"github.com/floegence/redeven/internal/settings"
	"github.com/gorilla/websocket"
)

func TestDesktopModelSourceConnectionErrorRetryability(t *testing.T) {
	t.Parallel()

	for _, status := range []int{http.StatusRequestTimeout, http.StatusTooEarly, http.StatusTooManyRequests, http.StatusInternalServerError, http.StatusServiceUnavailable} {
		if !desktopModelSourceConnectionErrorRetryable(&desktopModelSourceHTTPError{StatusCode: status}) {
			t.Fatalf("HTTP %d should be retryable", status)
		}
	}
	for _, status := range []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound} {
		if desktopModelSourceConnectionErrorRetryable(&desktopModelSourceHTTPError{StatusCode: status}) {
			t.Fatalf("HTTP %d should fail immediately", status)
		}
	}
	if desktopModelSourceConnectionErrorRetryable(fmt.Errorf("%w: mismatched version", errDesktopModelSourceProtocol)) {
		t.Fatal("protocol errors must fail immediately")
	}
}

func TestDesktopModelSourceOverflowDoesNotDisconnectOtherRequests(t *testing.T) {
	conn := newDesktopModelSourceRuntimeConn(nil)
	slow := make(chan DesktopModelSourceRPCFrame, 1)
	other := make(chan DesktopModelSourceRPCFrame, 1)
	if err := conn.addPending("slow", slow); err != nil {
		t.Fatal(err)
	}
	if err := conn.addPending("other", other); err != nil {
		t.Fatal(err)
	}
	event := DesktopModelSourceRPCFrame{Type: "part", ID: "slow", Part: []byte("x")}
	conn.dispatch(event)
	conn.dispatch(event)
	conn.dispatch(DesktopModelSourceRPCFrame{Type: "part", ID: "other", Part: []byte("{}"), Final: true})
	select {
	case frame, ok := <-other:
		if !ok || frame.Type != "part" {
			t.Fatalf("other request lost its result: open=%v frame=%+v", ok, frame)
		}
	default:
		t.Fatal("other request did not receive its result")
	}
}

func TestDesktopModelSourceRejectsIncompatibleFramesWithoutWaiting(t *testing.T) {
	for _, peer := range []string{"runtime", "executor"} {
		for _, version := range []string{"", "redeven-desktop-model-source-rpc-v1", "redeven-desktop-model-source-rpc-v2", "redeven-desktop-model-source-rpc-v3", "redeven-desktop-model-source-rpc-v4", "redeven-desktop-model-source-rpc-v5", "redeven-desktop-model-source-rpc-v6", "redeven-desktop-model-source-rpc-v7", "redeven-desktop-model-source-rpc-v8"} {
			t.Run(peer+"/"+version, func(t *testing.T) {
				served := make(chan error, 1)
				ready := make(chan struct{})
				pending := make(chan DesktopModelSourceRPCFrame, 1)
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					conn, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
					if err != nil {
						served <- err
						return
					}
					defer conn.Close()
					if peer == "runtime" {
						runtimeConn := newDesktopModelSourceRuntimeConn(conn)
						if err := runtimeConn.addPending("waiting", pending); err != nil {
							served <- err
							return
						}
						close(ready)
						served <- runtimeConn.readLoop(t.Context())
					} else {
						close(ready)
						served <- (&desktopModelSourceExecutor{}).serve(t.Context(), conn)
					}
				}))
				defer server.Close()
				conn, _, err := websocket.DefaultDialer.Dial(strings.Replace(server.URL, "http://", "ws://", 1), nil)
				if err != nil {
					t.Fatal(err)
				}
				defer conn.Close()
				<-ready
				if err := conn.WriteJSON(DesktopModelSourceRPCFrame{ProtocolVersion: version, Type: "pong", ID: "waiting"}); err != nil {
					t.Fatal(err)
				}
				select {
				case err := <-served:
					if !errors.Is(err, errDesktopModelSourceProtocol) {
						t.Fatalf("protocol failure=%v", err)
					}
				case <-time.After(time.Second):
					t.Fatal("incompatible peer left the connection waiting")
				}
				if peer == "runtime" {
					if frame, open := <-pending; open {
						t.Fatalf("incompatible frame reached pending request: %+v", frame)
					}
				}
			})
		}
	}
}

func TestRunDesktopModelSourceConnectorRetriesInitialTemporaryFailure(t *testing.T) {
	var connectAttempts atomic.Int32
	connected := make(chan struct{}, 1)
	upgrader := websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v2/desktop-model-source/connect":
			if connectAttempts.Add(1) == 1 {
				http.Error(w, `{"ok":false}`, http.StatusServiceUnavailable)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true}`))
		case "/v2/desktop-model-source/rpc":
			if r.Header.Get("X-Redeven-Desktop-Model-Source-Protocol") != DesktopModelSourceProtocolVersion {
				http.Error(w, "missing protocol", http.StatusBadRequest)
				return
			}
			ws, err := upgrader.Upgrade(w, r, nil)
			if err != nil {
				return
			}
			connected <- struct{}{}
			defer ws.Close()
			for {
				if _, _, err := ws.ReadMessage(); err != nil {
					return
				}
			}
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	tempDir := t.TempDir()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- RunDesktopModelSourceConnector(ctx, DesktopModelSourceConnectorOptions{
			ConfigPath:            filepath.Join(tempDir, "missing-config.yaml"),
			SecretsPath:           filepath.Join(tempDir, "secrets.json"),
			RuntimeControlBaseURL: server.URL + "/",
			RuntimeControlToken:   "runtime-token",
			SessionID:             "desktop-session-retry",
			ExpiresAtUnixMS:       time.Now().Add(time.Hour).UnixMilli(),
			StartupReportFile:     filepath.Join(tempDir, "startup.json"),
		})
	}()
	select {
	case <-connected:
	case <-time.After(3 * time.Second):
		cancel()
		t.Fatal("connector did not retry the initial temporary failure")
	}
	if connectAttempts.Load() != 2 {
		t.Fatalf("connect attempts = %d, want 2", connectAttempts.Load())
	}
	reportPath := filepath.Join(tempDir, "startup.json")
	reportDeadline := time.Now().Add(time.Second)
	for {
		if _, err := os.Stat(reportPath); err == nil {
			break
		} else if time.Now().After(reportDeadline) {
			t.Fatalf("startup report was not written after retry: %v", err)
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("connector exit error = %v, want context cancellation", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("connector did not stop after cancellation")
	}
}

func TestDesktopModelSourceModelSnapshotFiltersMissingKeysAndUsesOpaqueIDs(t *testing.T) {
	t.Parallel()

	secretStore := settings.NewSecretsStore(filepath.Join(t.TempDir(), "secrets.json"))
	if err := secretStore.SetAIProviderAPIKey("openai", "sk-local"); err != nil {
		t.Fatalf("SetAIProviderAPIKey: %v", err)
	}
	snapshot, registry, err := buildDesktopModelSourceModelSnapshot(&config.AIConfig{
		CurrentModelID: "openai/gpt-5-mini",
		Providers: []config.AIProvider{
			{
				ID:      "openai",
				Name:    "OpenAI",
				Type:    "openai",
				BaseURL: "https://api.openai.com/v1",
				Models:  []config.AIProviderModel{{ModelName: "gpt-5-mini", InputModalities: []string{config.AIInputModalityText, config.AIInputModalityImage}}},
			},
			{
				ID:      "anthropic",
				Name:    "Anthropic",
				Type:    "anthropic",
				BaseURL: "https://api.anthropic.com",
				Models:  []config.AIProviderModel{{ModelName: "claude-sonnet-4-5"}},
			},
		},
	}, secretStore)
	if err != nil {
		t.Fatalf("buildDesktopModelSourceModelSnapshot: %v", err)
	}
	if snapshot == nil {
		t.Fatalf("snapshot is nil")
	}
	if got, want := len(snapshot.Models), 1; got != want {
		t.Fatalf("len(Models)=%d, want %d", got, want)
	}
	modelID := snapshot.Models[0].ID
	if !strings.HasPrefix(modelID, "desktop:model_") {
		t.Fatalf("model ID=%q, want desktop:model_ prefix", modelID)
	}
	if strings.Contains(modelID, "openai") || strings.Contains(modelID, "gpt-5-mini") {
		t.Fatalf("model ID leaks provider details: %q", modelID)
	}
	if !snapshot.Models[0].SupportsImageInput {
		t.Fatalf("SupportsImageInput=false, want true")
	}
	if !reflect.DeepEqual(snapshot.Models[0].InputModalities, []string{config.AIInputModalityText, config.AIInputModalityImage}) {
		t.Fatalf("InputModalities=%v", snapshot.Models[0].InputModalities)
	}
	if snapshot.CurrentModel != modelID {
		t.Fatalf("CurrentModel=%q, want %q", snapshot.CurrentModel, modelID)
	}
	if !reflect.DeepEqual(snapshot.MissingKeyProviderIDs, []string{"anthropic"}) {
		t.Fatalf("MissingKeyProviderIDs=%v", snapshot.MissingKeyProviderIDs)
	}
	entry, ok := registry[modelID]
	if !ok {
		t.Fatalf("registry missing model %q", modelID)
	}
	if entry.ProviderID != "openai" || entry.WireModelName != "gpt-5-mini" {
		t.Fatalf("registry entry=%#v", entry)
	}
	capability := snapshot.Models[0].Capability
	if capability == nil {
		t.Fatalf("Capability=nil, want sanitized Desktop capability")
	}
	if capability.ProviderID != DesktopModelSourceProviderType || capability.ProviderType != DesktopModelSourceProviderType {
		t.Fatalf("capability provider identity=(%q,%q), want Desktop model source", capability.ProviderID, capability.ProviderType)
	}
	if capability.ModelName != modelID || capability.WireModelName != modelID {
		t.Fatalf("capability model identity=(%q,%q), want opaque model id %q", capability.ModelName, capability.WireModelName, modelID)
	}
}

func TestDesktopModelSourceModelSnapshotPublishesSanitizedDeepSeekCapability(t *testing.T) {
	t.Parallel()

	secretStore := settings.NewSecretsStore(filepath.Join(t.TempDir(), "secrets.json"))
	providerID := "prov_private_deepseek"
	if err := secretStore.SetAIProviderAPIKey(providerID, "sk-local"); err != nil {
		t.Fatalf("SetAIProviderAPIKey: %v", err)
	}
	baseURL := "https://private.deepseek.example/v1"
	internalWireModel := "private-routing/deepseek-v4-pro"
	snapshot, _, err := buildDesktopModelSourceModelSnapshot(&config.AIConfig{
		CurrentModelID: providerID + "/deepseek-v4-pro",
		Providers: []config.AIProvider{{
			ID:      providerID,
			Name:    "DeepSeek",
			Type:    "deepseek",
			BaseURL: baseURL,
			Models: []config.AIProviderModel{{
				ModelName:           "deepseek-v4-pro",
				WireModelName:       internalWireModel,
				ContextWindow:       1_000_000,
				MaxOutputTokens:     384_000,
				InputModalities:     []string{config.AIInputModalityText},
				ReasoningCapability: config.AIReasoningCapabilityForModel("deepseek", "deepseek-v4-pro"),
			}},
		}},
	}, secretStore)
	if err != nil {
		t.Fatalf("buildDesktopModelSourceModelSnapshot: %v", err)
	}
	if len(snapshot.Models) != 1 || snapshot.Models[0].Capability == nil {
		t.Fatalf("Models=%#v, want one model with capability", snapshot.Models)
	}
	model := snapshot.Models[0]
	capability := contextmodel.NormalizeCapability(*model.Capability)
	if capability.ProviderID != DesktopModelSourceProviderType || capability.ProviderType != DesktopModelSourceProviderType {
		t.Fatalf("capability provider identity=(%q,%q), want sanitized Desktop identity", capability.ProviderID, capability.ProviderType)
	}
	if capability.ModelName != model.ID || capability.WireModelName != model.ID {
		t.Fatalf("capability model identity=(%q,%q), want opaque model id %q", capability.ModelName, capability.WireModelName, model.ID)
	}
	if capability.MaxContextTokens != 950_000 || capability.MaxOutputTokens != 384_000 {
		t.Fatalf("capability limits=(%d,%d), want (950000,384000)", capability.MaxContextTokens, capability.MaxOutputTokens)
	}
	if capability.SupportsStrictJSONSchema || capability.PreferredToolSchemaMode != "relaxed_json" {
		t.Fatalf("capability tool schema=(strict=%v, mode=%q), want relaxed", capability.SupportsStrictJSONSchema, capability.PreferredToolSchemaMode)
	}
	if capability.ReasoningCapability.DefaultLevel != "high" || !capability.ReasoningCapability.SupportsLevel(config.AIReasoningLevelMax) {
		t.Fatalf("ReasoningCapability=%+v, want DeepSeek high/max", capability.ReasoningCapability)
	}
	raw, err := json.Marshal(snapshot)
	if err != nil {
		t.Fatalf("Marshal snapshot: %v", err)
	}
	if strings.Contains(string(raw), providerID) ||
		strings.Contains(string(raw), baseURL) ||
		strings.Contains(string(raw), internalWireModel) ||
		strings.Contains(string(raw), "sk-local") {
		t.Fatalf("sanitized capability leaked provider configuration: %s", raw)
	}
}

func TestDesktopModelSourcePreservesOutputControlDeclaration(t *testing.T) {
	for _, control := range []string{"client", "server", ""} {
		t.Run(control, func(t *testing.T) {
			capability := sanitizeDesktopModelSourceCapability("desktop:model", contextmodel.ModelCapability{OutputControl: control})
			raw, err := json.Marshal(DesktopModelSourceModel{ID: "desktop:model", Capability: &capability})
			if err != nil {
				t.Fatal(err)
			}
			var snapshot DesktopModelSourceModel
			if err := json.Unmarshal(raw, &snapshot); err != nil {
				t.Fatal(err)
			}
			if got := desktopModelSourceModelCapability(snapshot).OutputControl; got != control {
				t.Fatalf("remote output control = %q, want %q", got, control)
			}
		})
	}
}

func TestDesktopModelSourceModelCapabilityFallsBackToLegacyV1Fields(t *testing.T) {
	t.Parallel()

	modelID := "desktop:model_legacy"
	reasoning := config.AIReasoningCapabilityForModel("deepseek", "deepseek-v4-pro")
	raw, err := json.Marshal(DesktopModelSourceModel{
		ID:                            modelID,
		ContextWindow:                 1_000_000,
		MaxOutputTokens:               384_000,
		EffectiveContextWindowPercent: 80,
		InputModalities:               []string{config.AIInputModalityText, config.AIInputModalityImage},
		ReasoningCapability:           reasoning,
	})
	if err != nil {
		t.Fatalf("Marshal legacy model: %v", err)
	}
	var legacyModel DesktopModelSourceModel
	if err := json.Unmarshal(raw, &legacyModel); err != nil {
		t.Fatalf("Unmarshal legacy model: %v", err)
	}
	if legacyModel.Capability != nil {
		t.Fatalf("Capability=%+v, want omitted v1 field", legacyModel.Capability)
	}
	capability := desktopModelSourceModelCapability(legacyModel)
	if capability.OutputControl != "" {
		t.Fatal("legacy snapshot must not invent output control")
	}
	if capability.MaxContextTokens != 800_000 || capability.MaxOutputTokens != 384_000 {
		t.Fatalf("capability limits=(%d,%d), want legacy values", capability.MaxContextTokens, capability.MaxOutputTokens)
	}
	if !capability.SupportsImageInput {
		t.Fatalf("SupportsImageInput=false, want true from legacy modalities")
	}
	if capability.ReasoningCapability.WireShape != reasoning.WireShape {
		t.Fatalf("ReasoningCapability=%+v, want legacy reasoning capability", capability.ReasoningCapability)
	}
	if capability.ProviderID != DesktopModelSourceProviderType || capability.ModelName != modelID {
		t.Fatalf("capability identity=%+v, want sanitized Desktop identity", capability)
	}
}

func TestDesktopModelSourceModelSnapshotDoesNotFallbackToFirstModel(t *testing.T) {
	t.Parallel()

	secretStore := settings.NewSecretsStore(filepath.Join(t.TempDir(), "secrets.json"))
	if err := secretStore.SetAIProviderAPIKey("openai", "sk-local"); err != nil {
		t.Fatalf("SetAIProviderAPIKey: %v", err)
	}
	snapshot, _, err := buildDesktopModelSourceModelSnapshot(&config.AIConfig{
		CurrentModelID: "openai/missing",
		Providers: []config.AIProvider{{
			ID:      "openai",
			Name:    "OpenAI",
			Type:    "openai",
			BaseURL: "https://api.openai.com/v1",
			Models: []config.AIProviderModel{
				{ModelName: "gpt-5-mini"},
				{ModelName: "gpt-5"},
			},
		}},
	}, secretStore)
	if err != nil {
		t.Fatalf("buildDesktopModelSourceModelSnapshot: %v", err)
	}
	if got, want := len(snapshot.Models), 2; got != want {
		t.Fatalf("len(Models)=%d, want %d", got, want)
	}
	if snapshot.CurrentModel != "" {
		t.Fatalf("CurrentModel=%q, want empty for invalid current_model_id", snapshot.CurrentModel)
	}
}

func TestServiceListModelsUsesDesktopModelSourceWithoutRemoteConfig(t *testing.T) {
	t.Parallel()

	for _, reasoning := range []config.AIReasoningCapability{
		config.AIReasoningCapabilityForModel("deepseek", "deepseek-v4-pro"),
		{Kind: "effort", SupportedLevels: []string{"low", "medium", "xhigh"}, DefaultLevel: "default", DisableSupported: true, WireShape: "ollama_model_family_think", ResponseReasoningFields: []string{"reasoning"}, HistoryReplayRequirements: []string{"reasoning"}},
		{Kind: "toggle", SupportedLevels: []string{"on"}, DefaultLevel: "default", DisableSupported: true, WireShape: "ollama_model_family_think"},
	} {
		t.Run(reasoning.WireShape+"/"+reasoning.Kind, func(t *testing.T) {
			modelID := "desktop:model_test"
			modelSource, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
				switch frame.Method {
				case "ai.status.get":
					return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceStatus{
						BindingState:    string(runtimeservice.BindingStateBound),
						Connected:       true,
						Configured:      true,
						Available:       true,
						ModelSource:     DesktopModelSourceDefaultSource,
						SessionID:       "desktop-session",
						ModelCount:      1,
						ExpiresAtUnixMS: time.Now().Add(time.Hour).UnixMilli(),
					})
				case "ai.models.list":
					return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceModelSnapshot{
						Configured:   true,
						CurrentModel: modelID,
						Models: []DesktopModelSourceModel{{
							ID:                            modelID,
							Label:                         "DeepSeek / deepseek-v4-pro",
							Provider:                      "DeepSeek",
							ContextWindow:                 1_000_000,
							MaxOutputTokens:               384_000,
							EffectiveContextWindowPercent: 95,
							InputModalities:               []string{config.AIInputModalityText, config.AIInputModalityImage},
							SupportsImageInput:            true,
							ReasoningCapability:           reasoning,
						}},
					})
				default:
					return testDesktopModelSourceError(frame.ID, "METHOD_NOT_FOUND", "unexpected method")
				}
			})
			defer cleanup()
			if _, err := modelSource.ListModels(t.Context()); err != nil {
				t.Fatal(err)
			}

			svc := &Service{
				cfg:                &config.AIConfig{PermissionType: config.AIPermissionReadonly},
				desktopModelSource: modelSource,
			}
			if !svc.Enabled() {
				t.Fatalf("Enabled=false, want true")
			}
			out, err := svc.ListModels()
			if err != nil {
				t.Fatalf("ListModels: %v", err)
			}
			if out.CurrentModel != modelID {
				t.Fatalf("CurrentModel=%q", out.CurrentModel)
			}
			if got, want := len(out.Models), 1; got != want {
				t.Fatalf("len(Models)=%d, want %d", got, want)
			}
			model := out.Models[0]
			if model.ID != modelID {
				t.Fatalf("model.ID=%q", model.ID)
			}
			ids, err := svc.ProjectRediModels(t.Context(), nil)
			if err != nil || !reflect.DeepEqual(ids, []string{modelID}) {
				t.Fatalf("Project Redi models=%v, want [%s], err=%v", ids, modelID, err)
			}
			if model.Source != "desktop_model_source" || model.SourceLabel != "Desktop" {
				t.Fatalf("model source=(%q,%q), want desktop model source", model.Source, model.SourceLabel)
			}
			if !model.SupportsImageInput {
				t.Fatalf("model.SupportsImageInput=false, want true")
			}
			if model.ContextWindow != 950_000 || model.MaxOutputTokens != 384_000 {
				t.Fatalf("model limits=(%d,%d), want effective Desktop limits", model.ContextWindow, model.MaxOutputTokens)
			}
			if !reflect.DeepEqual(model.ReasoningCapability, reasoning.Normalize()) {
				t.Fatalf("ReasoningCapability=%+v, want %+v", model.ReasoningCapability, reasoning)
			}
			if out.Runtime == nil || out.Runtime.RemoteConfigured {
				t.Fatalf("Runtime=%#v, want model-source-only runtime status", out.Runtime)
			}
			if out.Runtime.DesktopModelSource == nil || !out.Runtime.DesktopModelSource.Connected {
				t.Fatalf("DesktopModelSource=%#v, want connected", out.Runtime.DesktopModelSource)
			}
			if !out.Runtime.DesktopModelSource.Configured {
				t.Fatalf("DesktopModelSource.Configured=false, want true")
			}
		})
	}
}

func TestServiceRuntimeStatusReportsDesktopProviderNotConfigured(t *testing.T) {
	t.Parallel()

	modelSource, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
		if frame.Method == "ai.status.get" {
			return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceStatus{
				BindingState: string(runtimeservice.BindingStateBound),
				Connected:    true,
				Configured:   false,
				ModelSource:  DesktopModelSourceDefaultSource,
				SessionID:    "desktop-session",
			})
		}
		return testDesktopModelSourceError(frame.ID, "METHOD_NOT_FOUND", "unexpected method")
	})
	defer cleanup()

	svc := &Service{desktopModelSource: modelSource}
	status := svc.RuntimeStatus(context.Background())
	if status == nil || status.DesktopModelSource == nil {
		t.Fatalf("RuntimeStatus=%#v, want Desktop model source", status)
	}
	if status.DesktopModelSource.Configured {
		t.Fatalf("Configured=true, want false: %#v", status.DesktopModelSource)
	}
	raw, err := json.Marshal(status)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	if !strings.Contains(string(raw), `"configured":false`) {
		t.Fatalf("RuntimeStatus JSON=%s, want configured=false", raw)
	}
}

func TestServiceListModelsDoesNotFallbackToFirstDesktopModel(t *testing.T) {
	t.Parallel()

	modelID := "desktop:model_test"
	modelSource, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
		switch frame.Method {
		case "ai.status.get":
			return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceStatus{
				BindingState:    string(runtimeservice.BindingStateBound),
				Connected:       true,
				Available:       true,
				ModelSource:     DesktopModelSourceDefaultSource,
				SessionID:       "desktop-session",
				ModelCount:      1,
				ExpiresAtUnixMS: time.Now().Add(time.Hour).UnixMilli(),
			})
		case "ai.models.list":
			return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceModelSnapshot{
				Configured:   true,
				CurrentModel: "desktop:model_missing",
				Models: []DesktopModelSourceModel{{
					ID:       modelID,
					Label:    "OpenAI / gpt-5-mini",
					Provider: "OpenAI",
				}},
			})
		default:
			return testDesktopModelSourceError(frame.ID, "METHOD_NOT_FOUND", "unexpected method")
		}
	})
	defer cleanup()
	if _, err := modelSource.ListModels(t.Context()); err != nil {
		t.Fatal(err)
	}

	svc := &Service{desktopModelSource: modelSource}
	out, err := svc.ListModels()
	if err != nil {
		t.Fatalf("ListModels: %v", err)
	}
	if out.CurrentModel != "" {
		t.Fatalf("CurrentModel=%q, want empty when Desktop source current is invalid", out.CurrentModel)
	}
	if got, want := len(out.Models), 1; got != want {
		t.Fatalf("len(Models)=%d, want %d", got, want)
	}
}

func TestServiceListModelsWithDesktopModelSourceEmptyListUsesEmptyModelsArray(t *testing.T) {
	t.Parallel()

	modelSource, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
		switch frame.Method {
		case "ai.status.get":
			return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceStatus{
				BindingState:    string(runtimeservice.BindingStateBound),
				Connected:       true,
				Available:       false,
				ModelSource:     DesktopModelSourceDefaultSource,
				SessionID:       "desktop-session",
				ModelCount:      0,
				ExpiresAtUnixMS: time.Now().Add(time.Hour).UnixMilli(),
			})
		case "ai.models.list":
			return testDesktopModelSourceResult(t, frame.ID, DesktopModelSourceModelSnapshot{
				Configured: true,
			})
		default:
			return testDesktopModelSourceError(frame.ID, "METHOD_NOT_FOUND", "unexpected method")
		}
	})
	defer cleanup()
	if _, err := modelSource.ListModels(t.Context()); err != nil {
		t.Fatal(err)
	}

	svc := &Service{desktopModelSource: modelSource}
	out, err := svc.ListModels()
	if err != nil {
		t.Fatalf("ListModels: %v", err)
	}
	if out == nil {
		t.Fatalf("ListModels returned nil")
	}
	if out.Models == nil {
		t.Fatalf("Models is nil, want empty slice")
	}
	if got := len(out.Models); got != 0 {
		t.Fatalf("len(Models)=%d, want 0", got)
	}
	body, err := json.Marshal(out)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	if !strings.Contains(string(body), `"models":[]`) {
		t.Fatalf("ListModels JSON=%s, want models empty array", string(body))
	}
}

func TestServicePrepareDesktopModelSourceReportsRuntimeBinding(t *testing.T) {
	t.Parallel()

	svc, err := NewService(Options{
		StateDir:     t.TempDir(),
		AgentHomeDir: t.TempDir(),
		Shell:        "/bin/sh",
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	t.Cleanup(func() {
		_ = svc.Close()
	})

	expiresAt := time.Now().Add(time.Hour).UnixMilli()
	status, err := svc.PrepareDesktopModelSource(DesktopModelSourceSession{
		SessionID:       "desktop-session",
		Source:          DesktopModelSourceDefaultSource,
		ProtocolVersion: DesktopModelSourceProtocolVersion,
		ExpiresAtUnixMS: expiresAt,
	})
	if err != nil {
		t.Fatalf("PrepareDesktopModelSource: %v", err)
	}
	if status.DesktopModelSource == nil || status.DesktopModelSource.BindingState != string(runtimeservice.BindingStateConnecting) {
		t.Fatalf("DesktopModelSource status=%#v, want connecting", status.DesktopModelSource)
	}
	binding := svc.DesktopModelSourceBindingStatus(context.Background())
	if binding.State != runtimeservice.BindingStateConnecting {
		t.Fatalf("binding.State=%q, want %q", binding.State, runtimeservice.BindingStateConnecting)
	}
	if binding.SessionID != "desktop-session" || binding.ExpiresAtUnixMS != expiresAt {
		t.Fatalf("binding identity not propagated: %#v", binding)
	}
	raw, err := json.Marshal(status)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	if strings.Contains(string(raw), "runtime-control-token") {
		t.Fatalf("runtime status leaked connector secrets: %s", raw)
	}
}

func TestDesktopModelSourceProviderStreamsAndMapsErrors(t *testing.T) {
	t.Parallel()

	modelID := "desktop:model_test"
	requests := 0
	modelSource, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
		switch frame.Method {
		case "ai.turn.stream":
			requests++
			var body desktopModelSourceStreamRequest
			if err := json.Unmarshal(frame.Params, &body); err != nil {
				return testDesktopModelSourceError(frame.ID, "DECODE_FAILED", err.Error())
			}
			if len(body.Request.Tools) != 1 || !body.Request.Tools[0].Strict || string(body.Request.Tools[0].InputSchema) != string(strictFixtureTool().InputSchema) {
				t.Fatal("Desktop model source lost strict tool intent or canonical schema")
			}
			if body.Request.ReusePolicy == nil || *body.Request.ReusePolicy != (flprovider.RequestReusePolicy{}) {
				t.Error("Desktop RPC lost supplemental reuse isolation")
			}
			if body.Request.Model != modelID {
				return testDesktopModelSourceError(frame.ID, "MODEL_MISMATCH", "unexpected model")
			}
			return testDesktopModelSourceResult(t, frame.ID, ModelGatewayResult{FinishReason: "stop", Text: "hi"})
		default:
			return testDesktopModelSourceError(frame.ID, "METHOD_NOT_FOUND", "unexpected method")
		}
	})
	defer cleanup()

	gateway := modelSource.ModelGateway(modelID)
	var events []StreamEvent
	result, err := gateway.StreamTurn(context.Background(), ModelGatewayRequest{
		ReusePolicy: &flprovider.RequestReusePolicy{},
		Model:       modelID,
		Tools:       []ToolDef{strictFixtureTool()},
	}, func(ev StreamEvent) {
		events = append(events, ev)
	})
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if requests != 1 {
		t.Fatalf("requests=%d, want 1", requests)
	}
	if result.Text != "hi" || result.FinishReason != "stop" {
		t.Fatalf("result=%#v", result)
	}
	if len(events) != 1 || events[0].Text != "hi" {
		t.Fatalf("events=%#v", events)
	}
}

func TestDesktopModelSourceProviderPreservesEmptyToolArguments(t *testing.T) {
	t.Parallel()

	modelID := "desktop:model_test"
	modelSource, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
		switch frame.Method {
		case "ai.turn.stream":
			return testDesktopModelSourceResult(t, frame.ID, ModelGatewayResult{
				FinishReason: "tool_calls",
				Usage: TurnUsage{
					InputTokens: 30, OutputTokens: 5, CacheReadTokens: 60, CacheWriteTokens: 10,
				},
				ToolCalls: []ToolCall{{
					ID:   "call_okf_index",
					Name: "okf_get_index",
					Args: map[string]any{},
				}},
			})
		default:
			return testDesktopModelSourceError(frame.ID, "METHOD_NOT_FOUND", "unexpected method")
		}
	})
	defer cleanup()

	result, err := modelSource.ModelGateway(modelID).StreamTurn(context.Background(), ModelGatewayRequest{Model: modelID}, nil)
	if err != nil {
		t.Fatalf("StreamTurn: %v", err)
	}
	if len(result.ToolCalls) != 1 {
		t.Fatalf("tool calls=%d, want 1", len(result.ToolCalls))
	}
	if result.ToolCalls[0].Args == nil {
		t.Fatal("empty tool arguments became nil after Desktop model-source RPC")
	}
	if result.Usage != (TurnUsage{InputTokens: 30, OutputTokens: 5, CacheReadTokens: 60, CacheWriteTokens: 10}) {
		t.Fatalf("usage=%#v, want cache buckets preserved", result.Usage)
	}
	toolCalls, err := floretToolCallsFromFlower(result.ToolCalls)
	if err != nil {
		t.Fatalf("floretToolCallsFromFlower: %v", err)
	}
	if len(toolCalls) != 1 || toolCalls[0].Args != "{}" {
		t.Fatalf("Floret tool calls=%#v, want one call with empty JSON object arguments", toolCalls)
	}
}

func TestDesktopModelSourcePreservesMalformedArgumentsForFloret(t *testing.T) {
	const arguments = `{"required_from_user": restart permission}`
	modelSource, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
		if frame.Method != "ai.turn.stream" {
			return testDesktopModelSourceError(frame.ID, "METHOD_NOT_FOUND", "unexpected method")
		}
		var request desktopModelSourceStreamRequest
		if err := json.Unmarshal(frame.Params, &request); err != nil {
			t.Fatal(err)
		}
		found := false
		for _, message := range request.Request.Messages {
			for _, part := range message.Content {
				if part.Type == "tool_call" && part.ToolCallID == "rejected" {
					found = part.ArgsJSON == arguments
				}
			}
		}
		if !found {
			t.Error("Desktop RPC lost rejected argument history")
		}
		return testDesktopModelSourceResult(t, frame.ID, ModelGatewayResult{
			FinishReason: "tool_calls",
			ToolCalls:    []ToolCall{{ID: "ask", Name: "user_ask", ArgsJSON: arguments}},
		})
	})
	defer cleanup()
	adapter := newFloretProviderAdapter(modelSource.ModelGateway("desktop:model_test"), "desktop_model_source", "desktop:model_test", ProviderControls{}, TurnBudgets{}, "")
	stream, err := adapter.Stream(t.Context(), flprovider.Request{Messages: []flprovider.Message{
		{Role: flprovider.RoleUser, Text: "Ask about restart."},
		{Role: flprovider.RoleAssistant, ToolCalls: []flprovider.ToolCall{{ID: "rejected", Name: "user_ask", Args: arguments}}},
		{Role: flprovider.RoleTool, ToolResult: &flprovider.ToolResult{CallID: "rejected", ToolName: "user_ask", Text: "Invalid JSON; call did not execute."}},
	}})
	if err != nil {
		t.Fatal(err)
	}
	var calls []flprovider.ToolCall
	for event := range stream {
		if event.Err != nil {
			t.Fatal(event.Err)
		}
		calls = append(calls, event.ToolCalls...)
	}
	if len(calls) != 1 || calls[0].ID != "ask" || calls[0].Name != "user_ask" || calls[0].Args != arguments {
		t.Fatalf("RPC lost original rejected arguments: %+v", calls)
	}
}

func TestDesktopModelSourceIdleRPCStopsWhenGenerationContextIsCanceled(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	client := newDesktopModelSourceClient(nil)
	session := DesktopModelSourceSession{SessionID: "idle-desktop-session", Source: DesktopModelSourceDefaultSource, ProtocolVersion: DesktopModelSourceProtocolVersion}
	attached, done := make(chan struct{}), make(chan error, 1)
	upgrader := websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			done <- err
			return
		}
		done <- client.ServeRPC(ctx, session, conn, func() {
			if client.isConnected() {
				close(attached)
			}
		})
	}))
	defer server.Close()
	ws, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	select {
	case <-attached:
	case <-time.After(time.Second):
		t.Fatal("RPC did not attach")
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("canceled RPC: %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("idle RPC retained its service generation after cancellation")
	}
	if client.isConnected() {
		t.Fatal("canceled RPC still advertises a connection")
	}
}

func startTestDesktopModelSource(t *testing.T, handle func(DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame) (*desktopModelSourceClient, func()) {
	t.Helper()

	ctx, cancel := context.WithCancel(context.Background())
	client := newDesktopModelSourceClient(nil)
	session := DesktopModelSourceSession{
		SessionID:       "desktop-session",
		Source:          DesktopModelSourceDefaultSource,
		ProtocolVersion: DesktopModelSourceProtocolVersion,
		ExpiresAtUnixMS: time.Now().Add(time.Hour).UnixMilli(),
	}
	if _, err := client.Prepare(session); err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	upgrader := websocket.Upgrader{CheckOrigin: func(*http.Request) bool { return true }}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		_ = client.ServeRPC(ctx, session, conn, nil)
	}))

	u, err := url.Parse(server.URL)
	if err != nil {
		t.Fatalf("Parse server URL: %v", err)
	}
	u.Scheme = "ws"
	ws, _, err := websocket.DefaultDialer.DialContext(ctx, u.String(), nil)
	if err != nil {
		t.Fatalf("DialContext: %v", err)
	}
	go func() {
		credits := map[string]chan struct{}{}
		var writeMu sync.Mutex
		for {
			var frame DesktopModelSourceRPCFrame
			if err := ws.ReadJSON(&frame); err != nil {
				return
			}
			if frame.Type == "credit" {
				if ch := credits[frame.ID]; ch != nil {
					ch <- struct{}{}
				}
				continue
			}
			if frame.Type != "request" {
				continue
			}
			credit := make(chan struct{}, 1)
			credit <- struct{}{}
			credits[frame.ID] = credit
			go func(frame DesktopModelSourceRPCFrame) {
				write := func(response DesktopModelSourceRPCFrame) {
					raw, _ := json.Marshal(response)
					for len(raw) > 0 {
						<-credit
						n := min(len(raw), desktopModelSourcePartBytes)
						writeMu.Lock()
						err := ws.WriteJSON(DesktopModelSourceRPCFrame{ProtocolVersion: DesktopModelSourceProtocolVersion, Type: "part", ID: frame.ID, Part: raw[:n], Final: n == len(raw)})
						writeMu.Unlock()
						if err != nil {
							return
						}
						raw = raw[n:]
					}
				}
				if frame.Method == "ai.turn.stream" {
					write(DesktopModelSourceRPCFrame{Type: "event", ID: frame.ID, Event: &StreamEvent{Type: StreamEventTextDelta, Text: "hi"}})
				}
				write(handle(frame))
			}(frame)
		}
	}()

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if client.isConnected() {
			return client, func() {
				cancel()
				_ = ws.Close()
				server.Close()
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	_ = ws.Close()
	server.Close()
	t.Fatalf("desktop model source did not connect")
	return nil, nil
}

func testDesktopModelSourceResult(t *testing.T, id string, v any) DesktopModelSourceRPCFrame {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	return DesktopModelSourceRPCFrame{
		Type:   "result",
		ID:     id,
		Result: raw,
	}
}

func testDesktopModelSourceError(id string, code string, message string) DesktopModelSourceRPCFrame {
	return DesktopModelSourceRPCFrame{
		Type:  "error",
		ID:    id,
		Error: &DesktopModelSourceRPCError{Code: code, Message: message},
	}
}

func TestDesktopModelSourceExecutesCatalogWireNameWithOptionalEndpointKey(t *testing.T) {
	for _, kind := range []string{"openrouter", "ollama", "openai_compatible"} {
		t.Run(kind, func(t *testing.T) {
			const wireModel = "vendor/agent:latest"
			var sent bool
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				switch r.URL.Path {
				case "/api/tags":
					_, _ = w.Write([]byte(`{"models":[{"name":"vendor/agent:latest"}]}`))
				case "/api/ps":
					_, _ = w.Write([]byte(`{"models":[]}`))
				case "/api/show":
					_, _ = w.Write([]byte(`{"capabilities":["tools"],"parameters":"num_ctx 32768"}`))
				case "/v1/chat/completions":
					var body map[string]any
					if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
						t.Error(err)
						return
					}
					if body["model"] != wireModel {
						t.Errorf("wire model: %v", body["model"])
					}
					if kind == "openrouter" && r.Header.Get("Authorization") != "Bearer test-key" {
						t.Error("missing key")
					}
					sent = true
					w.Header().Set("Content-Type", "text/event-stream")
					writeOpenAISSEJSON(w, w.(http.Flusher), map[string]any{"id": "result", "object": "chat.completion.chunk", "model": wireModel, "choices": []any{map[string]any{"index": 0, "delta": map[string]any{"content": "ok"}, "finish_reason": "stop"}}})
				default:
					t.Errorf("unexpected path: %s", r.URL)
				}
			}))
			defer server.Close()
			localModel := config.AIModelLocalName(wireModel)
			p := config.AIProvider{ID: "provider", Type: kind, BaseURL: server.URL + "/v1", Models: []config.AIProviderModel{{ModelName: localModel, WireModelName: wireModel, ContextWindow: 32768}}}
			if kind == "ollama" {
				p.Models = nil
				p.ModelSelection = &config.AIModelSelection{SelectedModels: []string{localModel}}
			}
			path := filepath.Join(t.TempDir(), "config.json")
			if err := config.Save(path, &config.Config{AI: &config.AIConfig{CurrentModelID: "provider/" + localModel, Providers: []config.AIProvider{p}}}); err != nil {
				t.Fatal(err)
			}
			secretPath := filepath.Join(t.TempDir(), "secrets.json")
			if kind == "openrouter" {
				if err := settings.NewSecretsStore(secretPath).SetAIProviderAPIKey("provider", "test-key"); err != nil {
					t.Fatal(err)
				}
			}

			if kind == "ollama" {
				models, err := discoverModelCatalog(t.Context(), providerCatalogRequest(p, ""), server.Client())
				if err != nil {
					t.Fatal(err)
				}
				if err := config.WriteModelCatalogSnapshot(filepath.Join(filepath.Dir(path), "runtime", "model-catalog"), config.ModelCatalogIdentity(p, ""), models); err != nil {
					t.Fatal(err)
				}
			}
			executor := &desktopModelSourceExecutor{configPath: path, secretsPath: secretPath}
			snapshot, _, _, _, err := executor.snapshot()
			if err != nil {
				t.Fatal(err)
			}
			raw, _ := json.Marshal(desktopModelSourceStreamRequest{Request: ModelGatewayRequest{Model: snapshot.CurrentModel, Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "hello"}}}}}})
			result, err := executor.streamTurn(context.Background(), DesktopModelSourceRPCFrame{ID: "request", Params: raw}, func(DesktopModelSourceRPCFrame) error { return nil })
			if err != nil || !sent || result.Text != "ok" {
				t.Fatalf("Desktop route: %+v, %v", result, err)
			}
			compaction := ModelGatewayRequest{
				Model: snapshot.CurrentModel, Compaction: true, Protocol: "openai-responses",
				WebSearchMode: providerWebSearchModeOpenAIResponsesBuiltin, Tools: []ToolDef{{Name: "inspect"}},
				PreviousState: &ModelGatewayState{ID: "old"}, ReusePolicy: &flprovider.RequestReusePolicy{ProviderStateAllowed: true},
				CompactionConsumed: []Message{{Role: "user"}}, CompactionFragmented: []Message{{Role: "tool"}},
			}
			if _, _, _, err := executor.resolveTurn(t.Context(), compaction); err == nil {
				t.Fatal("Desktop accepted an unauthorized hosted declaration")
			}
			compaction.WebSearchMode = providerWebSearchModeDisabled
			compaction.PreviousState = nil
			compaction.CompactionConsumed, compaction.CompactionFragmented = nil, nil
			_, resolved, _, err := executor.resolveTurn(t.Context(), compaction)
			if err != nil || resolved.Protocol != "" || len(resolved.Tools) != 1 || resolved.Tools[0].Name != "inspect" || !resolved.Compaction {
				t.Fatalf("Desktop lost its read-only catalog: %v", err)
			}
			compaction.ReusePolicy.PreferContinuation = true
			if _, _, _, err := executor.resolveTurn(t.Context(), compaction); err == nil {
				t.Fatal("Desktop allowed continuation for a summary")
			}
		})
	}
}

func TestDesktopModelSourceRetryAdviceRoundTrip(t *testing.T) {
	at := time.Date(2026, 10, 18, 15, 0, 0, 0, time.UTC)
	for _, advice := range []flprovider.RetryAdvice{{}, {Category: flprovider.RetryStreamInterrupted}, {Category: flprovider.RetryRateLimit, NotBefore: at, Forbidden: true}} {
		cause := providerRequestFailure(flprovider.WithRetryAdvice(io.EOF, advice), nil, "chatgpt")
		source, cleanup := startTestDesktopModelSource(t, func(frame DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
			return DesktopModelSourceRPCFrame{Type: "error", ID: frame.ID, Error: &DesktopModelSourceRPCError{Code: "TURN_STREAM_FAILED", Message: cause.Error(), RetryAdvice: &advice}}
		})
		_, err := source.StreamTurn(t.Context(), ModelGatewayRequest{Model: "desktop:model_test"}, nil)
		normalized := providerTransportFailure(err, DesktopModelSourceProviderType)
		d, ok := parseProviderFailure(normalized.Error())
		if !ok || d.Provider != "chatgpt" || flprovider.RetryAdviceForError(normalized) != advice {
			t.Fatalf("diagnostic=%#v advice=%#v err=%v", d, flprovider.RetryAdviceForError(normalized), err)
		}
		cleanup()
	}
}
func TestDesktopModelSourceRejectsMalformedTerminals(t *testing.T) {
	for _, frame := range []DesktopModelSourceRPCFrame{
		{Type: "error"},
		{Type: "error", Error: &DesktopModelSourceRPCError{Code: "TURN_STREAM_FAILED", Message: "unsafe error"}},
		{Type: "error", Error: &DesktopModelSourceRPCError{Code: "TURN_STREAM_FAILED", Message: "failure", RetryAdvice: &flprovider.RetryAdvice{Category: "invalid"}}},
		{Type: "result"}, {Type: "result", Result: json.RawMessage("null")}, {Type: "result", Result: json.RawMessage("{}")},
	} {
		source, cleanup := startTestDesktopModelSource(t, func(request DesktopModelSourceRPCFrame) DesktopModelSourceRPCFrame {
			// Catalog observation starts when RPC connects. Keep that exchange
			// valid so only the requested turn receives the malformed terminal.
			if request.Method == "ai.models.list" {
				return testDesktopModelSourceResult(t, request.ID, DesktopModelSourceModelSnapshot{})
			}
			frame.ID = request.ID
			return frame
		})
		ctx, cancel := context.WithTimeout(t.Context(), time.Second)
		_, err := source.StreamTurn(ctx, ModelGatewayRequest{Model: "desktop:model_test"}, nil)
		cancel()
		cleanup()
		if !errors.Is(err, errDesktopModelSourceProtocol) {
			t.Fatalf("frame=%#v error=%v", frame, err)
		}
	}
}
func TestDesktopModelSourceQueueOverflowIsRequestScoped(t *testing.T) {
	c := newDesktopModelSourceRuntimeConn(nil)
	ch := make(chan DesktopModelSourceRPCFrame, 1)
	if err := c.addPending("request", ch); err != nil {
		t.Fatal(err)
	}
	c.dispatch(DesktopModelSourceRPCFrame{ID: "request", Type: "event"})
	c.dispatch(DesktopModelSourceRPCFrame{ID: "request", Type: "result"})
	if c.closed || c.failed["request"] == nil {
		t.Fatalf("closed=%v err=%v", c.closed, c.closeErr)
	}
	if err := c.addPending("later", make(chan DesktopModelSourceRPCFrame)); err != nil {
		t.Fatalf("other request rejected: %v", err)
	}
	<-ch
	if _, open := <-ch; open {
		t.Fatal("pending call left open")
	}
}
func TestDesktopModelSourceReconnectReadinessAdvice(t *testing.T) {
	for _, tc := range []struct {
		name    string
		session DesktopModelSourceSession
		cause   error
		want    flprovider.RetryCategory
	}{
		{"valid reconnect", DesktopModelSourceSession{SessionID: "valid"}, nil, flprovider.RetryTransient},
		{"explicit disconnect", DesktopModelSourceSession{}, nil, flprovider.RetryPermanent},
		{"expired", DesktopModelSourceSession{SessionID: "expired", ExpiresAtUnixMS: 1}, nil, flprovider.RetryPermanent},
		{"protocol", DesktopModelSourceSession{SessionID: "valid"}, desktopModelSourceTransportError(errDesktopModelSourceProtocol), flprovider.RetryPermanent},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := &desktopModelSourceClient{session: tc.session, connectionErr: tc.cause}
			_, err := c.StreamTurn(t.Context(), ModelGatewayRequest{}, nil)
			if a := flprovider.RetryAdviceForError(err); a.Category != tc.want {
				t.Fatalf("advice=%#v", a)
			}
		})
	}
}

func TestDesktopModelSourceCanceledWriteDoesNotWaitForWriter(t *testing.T) {
	ready := make(chan *desktopModelSourceRuntimeConn, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer ws.Close()
		c := newDesktopModelSourceRuntimeConn(ws)
		c.writeGate <- struct{}{}
		ready <- c
		_, _, _ = ws.ReadMessage()
	}))
	defer server.Close()
	ws, _, err := websocket.DefaultDialer.Dial(strings.Replace(server.URL, "http://", "ws://", 1), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	c := <-ready
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	start := time.Now()
	err = c.writeFrame(ctx, DesktopModelSourceRPCFrame{Type: "cancel"})
	if !errors.Is(err, context.Canceled) || time.Since(start) > time.Second {
		t.Fatalf("cancel blocked: %v", err)
	}
}
func TestLiveProviderClassificationDoesNotGuessProse(t *testing.T) {
	for _, message := range []string{"unexpected EOF", "rate limit", "missing api key for provider", "POST https://private.invalid 503"} {
		err := errors.New(message)
		if got := classifyRunFailureCode(err, runErrorCodeProviderRequestFailed); got != runErrorCodeProviderRequestFailed {
			t.Fatalf("prose classified: %s", got)
		}
		if a := flprovider.RetryAdviceForError(providerRequestFailure(err, nil, "openai")); a.Category != "" {
			t.Fatalf("prose granted retry: %#v", a)
		}
	}
}

func TestDesktopModelSourceRejectsInvalidRetryTime(t *testing.T) {
	var frame DesktopModelSourceRPCFrame
	if err := json.Unmarshal([]byte("{\"type\":\"error\",\"error\":{\"code\":\"TURN_STREAM_FAILED\",\"message\":\"failed\",\"retry_advice\":{\"category\":\"rate_limit\",\"not_before\":\"tomorrow\"}}}"), &frame); err == nil {
		t.Fatal("invalid absolute deadline accepted")
	}
}

func TestDesktopModelSourceRPCErrorRetainsContractAndAccountCodes(t *testing.T) {
	for _, code := range []string{"MODEL_RESULT_INVALID", "CHATGPT_AUTHORIZATION_REQUIRED", "CHATGPT_STORAGE_UNAVAILABLE"} {
		advice := flprovider.RetryAdvice{Category: flprovider.RetryPermanent}
		rpc := &DesktopModelSourceRPCError{Code: code, Message: (&providerFailure{diagnostic: providerFailureDiagnostic{Provider: "chatgpt", Code: "authorization_required", Shape: "unknown"}}).Error(), RetryAdvice: &advice}
		normalized := providerTransportFailure(rpc, DesktopModelSourceProviderType)
		if code == "MODEL_RESULT_INVALID" {
			var contract *modelGatewayContractError
			if !errors.As(normalized, &contract) {
				t.Fatal("remote contract was lost")
			}
		}
		var original *DesktopModelSourceRPCError
		if !errors.As(normalized, &original) || original.Code != code || flprovider.RetryAdviceForError(normalized).Category != flprovider.RetryPermanent {
			t.Fatal("remote code or advice lost")
		}
	}
}

func TestDesktopModelSourceTruncatedJSONIsPermanentProtocolFailure(t *testing.T) {
	ready := make(chan *desktopModelSourceRuntimeConn, 1)
	served := make(chan error, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer ws.Close()
		conn := newDesktopModelSourceRuntimeConn(ws)
		ready <- conn
		served <- conn.readLoop(t.Context())
	}))
	defer server.Close()
	ws, _, err := websocket.DefaultDialer.Dial(strings.Replace(server.URL, "http://", "ws://", 1), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	conn := <-ready
	if err := ws.WriteMessage(websocket.TextMessage, []byte("{")); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-served:
		if !errors.Is(err, errDesktopModelSourceProtocol) || flprovider.RetryAdviceForError(err).Category != flprovider.RetryPermanent {
			t.Fatalf("error=%v", err)
		}
		if !errors.Is(conn.closeErr, errDesktopModelSourceProtocol) {
			t.Fatal("connection cause lost")
		}
	case <-time.After(time.Second):
		t.Fatal("malformed frame left read pending")
	}
}

func TestDesktopModelSourceStopBoundsOccupiedCancelWriter(t *testing.T) {
	ready := make(chan *desktopModelSourceRuntimeConn, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ws, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer ws.Close()
		conn := newDesktopModelSourceRuntimeConn(ws)
		ready <- conn
		_ = conn.readLoop(t.Context())
	}))
	defer server.Close()
	ws, _, err := websocket.DefaultDialer.Dial(strings.Replace(server.URL, "http://", "ws://", 1), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	conn := <-ready
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- conn.call(ctx, "ai.turn.stream", nil, nil, &ModelGatewayResult{}) }()
	var request DesktopModelSourceRPCFrame
	if err := ws.ReadJSON(&request); err != nil {
		t.Fatal(err)
	}
	conn.writeGate <- struct{}{}
	started := time.Now()
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) || time.Since(started) > 1500*time.Millisecond {
			t.Fatalf("cancel=%v elapsed=%s", err, time.Since(started))
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Stop blocked behind writer")
	}
	conn.mu.Lock()
	closed := conn.closed
	conn.mu.Unlock()
	if closed {
		t.Fatal("canceling one request closed the shared connection")
	}
}
