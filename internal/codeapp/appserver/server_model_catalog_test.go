package appserver

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func TestModelDirectoryBaselineDoesNotContactDynamicProvider(t *testing.T) {
	var requests atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		<-r.Context().Done()
	}))
	defer provider.Close()
	cfg := &config.AIConfig{CurrentModelID: "static/agent", Providers: []config.AIProvider{
		{ID: "static", Type: "openai_compatible", Models: []config.AIProviderModel{{ModelName: "agent"}}},
		{ID: "offline", Type: "ollama", BaseURL: provider.URL, ModelSelection: &config.AIModelSelection{SelectedModels: []string{"missing"}}},
	}}
	svc, err := ai.NewService(ai.Options{Config: cfg, StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	channel := "ch_model_baseline"
	srv, err := New(Options{Backend: &stubBackend{}, DistFS: fstest.MapFS{"env/index.html": {Data: []byte("env")}, "inject.js": {Data: []byte("")}}, ListenAddr: "127.0.0.1:0", ConfigPath: writeTestConfigWithAI(t), AIServiceProvider: newStaticAIServiceProvider(svc), ResolveSessionMeta: resolveMetaForTest(channel, session.Meta{CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true})})
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		query string
		want  int
	}{
		{"?mode=baseline", http.StatusOK},
		{"?mode=unknown", http.StatusBadRequest},
		{"?mode=baseline&mode=baseline", http.StatusBadRequest},
		{"?unexpected=1", http.StatusBadRequest},
	} {
		ctx, cancel := context.WithTimeout(t.Context(), 200*time.Millisecond)
		req := httptest.NewRequest(http.MethodGet, "/_redeven_proxy/api/ai/models"+tc.query, nil).WithContext(ctx)
		req.Header.Set("Origin", envOriginWithChannel(channel))
		rr := httptest.NewRecorder()
		srv.serveHTTP(rr, req)
		cancel()
		if rr.Code != tc.want {
			t.Fatalf("%s: status %d, want %d: %s", tc.query, rr.Code, tc.want, rr.Body.String())
		}
		if tc.want == http.StatusOK {
			var response struct {
				Data struct {
					Current   string `json:"current_model"`
					Directory struct {
						Defaults map[string][]ai.ModelCatalogModel `json:"provider_defaults"`
						Models   []struct {
							ID    string `json:"id"`
							State string `json:"state"`
						} `json:"models"`
					} `json:"directory"`
				} `json:"data"`
			}
			if err := json.Unmarshal(rr.Body.Bytes(), &response); err != nil {
				t.Fatal(err)
			}
			if response.Data.Current != cfg.CurrentModelID || len(response.Data.Directory.Models) != 2 {
				t.Fatalf("missing baseline directory: %s", rr.Body.String())
			}
			for _, expected := range []struct {
				provider, model string
				context, output int
			}{
				{"openai", "gpt-6.1-terra", 1050000, 128000},
				{"openai", "gpt-6.2-sol", 1050000, 128000},
				{"openai", "gpt-6.2-astra", 1050000, 128000},
				{"openai", "gpt-6.3-astra", 1050000, 128000},
				{"anthropic", "claude-fable-5-2", 1000000, 128000},
				{"google", "gemini-4-carbon", 1048576, 32768},
				{"google", "gemini-4-neon", 1048576, 65536},
				{"google", "gemini-4-hydrogen", 1048576, 65536},
				{"deepseek", "deepseek-flash", 1048576, 393216},
				{"chatglm", "glm-5.4", 1000000, 131072},
				{"chatglm", "glm-5.3-flashx-legal", 1000000, 131072},
				{"qwen", "qwen4-max", 1000000, 262144},
				{"qwen", "qwen4-35b-a3b", 1000000, 262144},
			} {
				found := false
				for _, model := range response.Data.Directory.Defaults[expected.provider] {
					if model.ModelName != expected.model {
						continue
					}
					found = true
					if model.ModelName == "deepseek-flash" && (model.DisplayName != "DeepSeek V4.1 Flash 1214" || !slices.Contains(model.InputModalities, "image") || model.WebSearch.Status != "available") {
						t.Errorf("missing Flash revision or capability: %+v", model)
					}
					if int(model.ContextWindow) != expected.context || int(model.MaxOutputTokens) != expected.output || model.ReasoningCapability.SourceCheckedAt != "2026-12-15" {
						t.Errorf("wrong user-visible model facts: %+v", model)
					}
				}
				if !found {
					t.Errorf("model missing at HTTP boundary: %s/%s", expected.provider, expected.model)
				}
			}
		}
	}
	if requests.Load() != 0 {
		t.Fatalf("baseline contacted the dynamic provider %d times", requests.Load())
	}
}

func TestModelCatalogEndpointRequiresAdminAndLeavesConfigurationUnchanged(t *testing.T) {
	inventory := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"id":"deepseek-v4-flash-vision-exp"}]}`))
	}))
	defer inventory.Close()
	cfgPath := writeTestConfigWithAI(t)
	before, err := os.ReadFile(cfgPath)
	if err != nil {
		t.Fatal(err)
	}
	svc, err := ai.NewService(ai.Options{StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	for _, tc := range []struct {
		name  string
		admin bool
		body  string
		want  int
	}{
		{"admin synchronizes catalog before AI configured", true, `{"type":"deepseek","base_url":"` + inventory.URL + `"}`, http.StatusOK},
		{"reader", false, `{"type":"deepseek"}`, http.StatusForbidden},
		{"unknown field", true, `{"type":"deepseek","unexpected":true}`, http.StatusBadRequest},
		{"trailing body", true, `{"type":"deepseek"} {}`, http.StatusBadRequest},
		{"oversized body", true, `{"type":"deepseek","api_key":"` + strings.Repeat("x", 65536) + `"}`, http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			channel := "ch_model_catalog"
			srv, err := New(Options{Backend: &stubBackend{}, DistFS: fstest.MapFS{"env/index.html": {Data: []byte("env")}, "inject.js": {Data: []byte("")}}, ListenAddr: "127.0.0.1:0", ConfigPath: cfgPath, AIServiceProvider: newStaticAIServiceProvider(svc), ResolveSessionMeta: resolveMetaForTest(channel, session.Meta{CanRead: true, CanAdmin: tc.admin})})
			if err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest(http.MethodPost, "/_redeven_proxy/api/ai/model_catalog", strings.NewReader(tc.body))
			req.Header.Set("Origin", envOriginWithChannel(channel))
			rr := httptest.NewRecorder()
			srv.serveHTTP(rr, req)
			if rr.Code != tc.want {
				t.Fatalf("status %d, want %d: %s", rr.Code, tc.want, rr.Body.String())
			}
			if tc.want == http.StatusOK && (!strings.Contains(rr.Body.String(), "deepseek-v4-flash-vision-exp") || !strings.Contains(rr.Body.String(), `"image"`)) {
				t.Fatalf("missing model image capability: %s", rr.Body.String())
			}
		})
	}
	after, err := os.ReadFile(cfgPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, after) {
		t.Fatal("read-only catalog query rewrote configuration")
	}
}
