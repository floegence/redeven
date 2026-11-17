package redevpluginintegration

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
)

// Explicit paid-model acceptance uses the actual installed-plugin dispatcher.
// Only the selected provider is copied to disposable state; credentials and
// provider responses are never written to the qualification report.
func TestInstalledPluginFlowerRealDeepSeek(t *testing.T) {
	if os.Getenv("REDEVEN_PLUGIN_FLOWER_MODEL_E2E") != "1" {
		t.Skip("explicit isolated model qualification")
	}
	profile := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	reportPath := os.Getenv("REDEVEN_PLUGIN_FLOWER_MODEL_REPORT")
	if !filepath.IsAbs(profile) || !filepath.IsAbs(reportPath) {
		t.Fatal("absolute source profile and fresh report path required")
	}
	source := map[string][]byte{}
	for _, name := range []string{"config.json", "secrets.json"} {
		raw, err := os.ReadFile(filepath.Join(profile, name))
		if err != nil {
			t.Fatal("source profile unavailable")
		}
		source[name] = raw
	}
	t.Cleanup(func() {
		for name, original := range source {
			raw, err := os.ReadFile(filepath.Join(profile, name))
			if err != nil || sha256.Sum256(original) != sha256.Sum256(raw) {
				t.Errorf("source profile changed: %s", name)
			}
		}
	})
	var configuration config.Config
	if json.Unmarshal(source["config.json"], &configuration) != nil || configuration.AI == nil {
		t.Fatal("model configuration unavailable")
	}
	var selected config.AIProvider
	for _, provider := range configuration.AI.Providers {
		if provider.Type != "deepseek" {
			continue
		}
		for _, model := range provider.EffectiveModels() {
			if model.ModelName == "deepseek-flash" {
				if selected.ID != "" {
					t.Fatal("ambiguous model selection")
				}
				selected = provider
				selected.Models = []config.AIProviderModel{model}
				selected.ModelSelection = nil
			}
		}
	}
	if selected.ID == "" {
		t.Fatal("configured DeepSeek Flash unavailable")
	}
	var secrets struct {
		AI struct {
			Keys map[string]string `json:"provider_api_keys"`
		} `json:"ai"`
	}
	if json.Unmarshal(source["secrets.json"], &secrets) != nil || secrets.AI.Keys[selected.ID] == "" {
		t.Fatal("selected credential unavailable")
	}
	target, err := url.Parse(selected.BaseURL)
	if err != nil || target.Scheme != "https" {
		t.Fatal("configured provider URL unavailable")
	}
	var requests, selectedModel, skillRequests atomic.Int64
	proxy := httputil.NewSingleHostReverseProxy(target)
	direct := proxy.Director
	proxy.Director = func(request *http.Request) {
		request.URL.Path = strings.TrimPrefix(request.URL.Path, "/v1")
		direct(request)
		request.Host = target.Host
	}
	proxy.ErrorLog = nil
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
		if err != nil {
			http.Error(w, "request unavailable", 400)
			return
		}
		var body map[string]any
		if json.Unmarshal(raw, &body) != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		requests.Add(1)
		if body["model"] == "deepseek-flash" {
			selectedModel.Add(1)
		} else {
			t.Error("unexpected outgoing model")
		}
		if bytes.Contains(raw, []byte("qualification-document-skill")) {
			skillRequests.Add(1)
		}
		r.Body = io.NopCloser(bytes.NewReader(raw))
		proxy.ServeHTTP(w, r)
	}))
	defer server.Close()
	selected.BaseURL = server.URL + "/v1"
	var browserDirectory string
	var uiSource []string
	if os.Getenv("REDEVEN_PLUGIN_FLOWER_BROWSER_E2E") == "1" {
		browserDirectory = t.TempDir()
		uiSource = append(uiSource, buildPluginFlowerBrowser(t, t.Context(), browserDirectory))
	}
	f := newInstalledConversationFixtureWith(t, selected, secrets.AI.Keys[selected.ID], installedConversationOptions{uiSource: uiSource, manifest: func(manifest map[string]any) {
		methods := manifest["methods"].([]any)
		for _, raw := range methods {
			method := raw.(map[string]any)
			if method["method"] == "document.apply" {
				confirmed := make(map[string]any, len(method)+1)
				for key, value := range method {
					confirmed[key] = value
				}
				confirmed["method"] = "document.confirmedApply"
				confirmed["confirmation"] = map[string]any{"mode": "required"}
				manifest["methods"] = append(methods, confirmed)
				break
			}
		}
	}})
	// Export only the ordinary package bytes for independent product-binary acceptance.
	// No source credentials or temporary host database are included.
	if target := os.Getenv("REDEVEN_PLUGIN_FLOWER_EXPORT_PACKAGE"); target != "" {
		if !filepath.IsAbs(target) || browserDirectory == "" {
			t.Fatal("package export requires an absolute path and browser qualification")
		}
		file, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			t.Fatal(err)
		}
		_, writeErr := file.Write(f.packageBytes)
		closeErr := file.Close()
		if writeErr != nil || closeErr != nil {
			t.Fatalf("package export: %v %v", writeErr, closeErr)
		}
	}
	ctx, cancel := context.WithTimeout(f.ctx, 5*time.Minute)
	defer cancel()
	f.ctx = ctx
	report := map[string]any{"model": "deepseek-flash", "real_model": true, "installed_platform": true, "browser_verified": false}
	defer func() {
		report["passed"], report["provider_requests"], report["selected_model_requests"], report["skill_requests"] = !t.Failed(), requests.Load(), selectedModel.Load(), skillRequests.Load()
		raw, _ := json.MarshalIndent(report, "", "  ")
		file, err := os.OpenFile(reportPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			t.Error(err)
			return
		}
		defer file.Close()
		if _, err := file.Write(raw); err != nil {
			t.Error(err)
		}
	}()
	if browserDirectory != "" {
		qualifyPluginFlowerBrowser(t, ctx, f, browserDirectory, strings.TrimSuffix(reportPath, ".json")+"-browser.json")
		report["browser_verified"] = true
	}
	binding, err := f.call("agent.conversation.bind", map[string]any{"object_key": "real-document", "profile": map[string]any{
		"id": "editor", "instructions": "Use the document methods for real changes. Follow the application skill and report actual results.",
		"methods": []string{"document.read", "document.apply"},
		"skills":  []any{map[string]any{"name": "qualification-document-skill", "description": "Document editing procedure", "content": "Before applying an edit, read the document using document.read. Set exactly the requested value using document.apply, then read back the document with document.read to verify. Never claim an unobserved effect."}},
	}})
	if err != nil {
		t.Fatal(err)
	}
	bindingID := binding["binding_id"].(string)
	mode := "full_access"
	if _, err := f.service.UpdatePluginFlowerConfiguration(ctx, f.meta, ai.PluginFlowerConfigurationPatch{PluginFlowerConfigurationScope: ai.PluginFlowerConfigurationScope{Installation: f.installed, BindingID: bindingID}, Revision: int64(binding["revision"].(float64)), Area: "permissions", PermissionType: &mode}); err != nil {
		t.Fatal(err)
	}
	conversation, err := f.call("agent.conversation.open", map[string]any{"binding_id": bindingID, "key": "main", "title": "Model qualification"})
	if err != nil {
		t.Fatal(err)
	}
	conversationID := conversation["conversation_id"].(string)
	if _, err := f.call("agent.conversation.send", map[string]any{"binding_id": bindingID, "conversation_id": conversationID, "request_id": "real-apply", "text": "Set this document's value to exactly flower-real-model-verified. Follow the document editing skill and verify the final state.", "model_id": selected.ID + "/deepseek-flash"}); err != nil {
		t.Fatal(err)
	}
	value, reads, writes := "initial", 0, 0
	for {
		claim := f.receiver
		claim.Operation = "claim"
		native, err := f.integration.host.SurfaceMethods(ctx, claim)
		if err != nil {
			t.Fatal(err)
		}
		if native.Invocation != nil {
			if native.Invocation.Method == "document.apply" {
				writes++
				if reads == 0 {
					t.Error("model ignored the selected skill's read-before-write rule")
				}
				value, _ = native.Invocation.Params["value"].(string)
			} else if native.Invocation.Method == "document.read" {
				reads++
			} else {
				t.Fatal("unexpected native method")
			}
			complete := f.receiver
			complete.Operation, complete.InvocationID, complete.Data = "complete", native.Invocation.InvocationID, map[string]any{"value": value}
			if _, err := f.integration.host.SurfaceMethods(ctx, complete); err != nil {
				t.Fatal(err)
			}
		}
		state, err := f.call("agent.conversation.get", map[string]any{"binding_id": bindingID, "conversation_id": conversationID})
		if err != nil {
			t.Fatal(err)
		}
		if state["state"] == "idle" {
			break
		}
		if ctx.Err() != nil {
			t.Fatal(ctx.Err())
		}
	}
	report["native_reads"], report["native_writes"], report["final_value"] = reads, writes, value
	if value != "flower-real-model-verified" || reads < 2 || writes != 1 || skillRequests.Load() < 1 {
		t.Fatal("model did not complete the verified document edit")
	}
	if list, err := f.service.ListThreads(ctx, f.meta, 50, ""); err != nil || len(list.Threads) != 0 {
		t.Fatal("ordinary Flower isolation failed")
	}
}
