package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

const exampleModels = `{"version":1,"current_model_id":"gateway/fast","providers":[{"id":"gateway","type":"openai_compatible","base_url":"https://gateway.example/v1","models":[{"model_name":"fast","wire_model_name":"mag/fast","context_window":65536,"max_output_tokens":4096,"supports_tools":true}]}]}`

func TestPortableModelsReplaceRestoreAndMigrate(t *testing.T) {
	file, err := DecodeModelFile([]byte(exampleModels))
	if err != nil {
		t.Fatal(err)
	}
	original := file.Providers[0].local()
	original.ID = "local"
	original.BaseURL = "https://local.example/v1"
	path := filepath.Join(t.TempDir(), "config.json")
	if err := Save(path, &Config{AI: &AIConfig{Providers: []AIProvider{original}, CurrentModelID: "local/fast", PermissionType: "readonly"}}); err != nil {
		t.Fatal(err)
	}
	cfg, err := LoadForStartup(path)
	if err != nil || cfg.AI.ModelSources != SourcesConnected {
		t.Fatalf("migration: %v", err)
	}
	first, _ := os.ReadFile(path)
	if _, err := LoadForStartup(path); err != nil {
		t.Fatal(err)
	}
	second, _ := os.ReadFile(path)
	if !bytes.Equal(first, second) {
		t.Fatal("migration was repeated")
	}
	change := ModelChange{Mode: "replace", File: json.RawMessage(exampleModels)}
	next, result, err := change.Plan(cfg.AI)
	if err != nil || !result.Changed || !reflect.DeepEqual(result.Removed, []string{"local/fast"}) || next.PermissionType != "readonly" || !next.ConfiguredModelsOnly() {
		t.Fatalf("replace: %+v %v", result, err)
	}
	if cfg.AI.CurrentModelID != "local/fast" || next.CurrentModelID != "gateway/fast" {
		t.Fatal("preview mutated original or lost default")
	}
	change.Revision = result.Revision
	for _, changed := range []ModelChange{{Mode: "add", File: change.File}, {Mode: "replace", File: json.RawMessage(strings.ReplaceAll(exampleModels, "65536", "32768"))}, {Mode: "replace", File: change.File, Target: "other-runtime"}} {
		changed.Revision = result.Revision
		if _, _, err := changed.Plan(cfg.AI); !errors.Is(err, ErrModelRevision) {
			t.Fatal("preview authorized another operation, document or target")
		}
	}
	if _, _, err := change.Plan(&next); !errors.Is(err, ErrModelRevision) {
		t.Fatal("accepted stale preview")
	}
	change.Revision = ""
	if _, repeat, err := change.Plan(&next); err != nil || repeat.Changed {
		t.Fatal("repeat not idempotent", err)
	}
	exported, err := next.ExportModels("")
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(exported)
	again, err := DecodeModelFile(raw)
	if err != nil || !reflect.DeepEqual(again, file) {
		t.Fatalf("round trip: %s %v", raw, err)
	}
	restored, _, err := (ModelChange{Mode: "restore"}).Plan(&next)
	if err != nil || !reflect.DeepEqual(&restored, cfg.AI) {
		t.Fatalf("restore: %+v %v", restored, err)
	}
	merged, _, err := (ModelChange{Mode: "add", File: change.File}).Plan(cfg.AI)
	if err != nil || merged.CurrentModelID != "local/fast" || len(merged.Providers) != 2 {
		t.Fatal("add lost existing configuration", err)
	}
	change.File = json.RawMessage(strings.ReplaceAll(exampleModels, "gateway.example", "elsewhere.example"))
	if _, _, err := change.Plan(&next); err == nil {
		t.Fatal("credential identity rebound")
	}
}

func TestPortableModelsSecretsStayLocal(t *testing.T) {
	for _, bad := range []string{strings.Replace(exampleModels, `"id":"gateway"`, `"id":"ignored","id":"gateway"`, 1), strings.ReplaceAll(exampleModels, "gateway", "desktop:model_reserved"), strings.Replace(exampleModels, "openai_compatible", " REDEVEN_PLATFORM ", 1)} {
		if _, err := DecodeModelFile([]byte(bad)); err == nil {
			t.Fatal("ambiguous or reserved identity accepted")
		}
	}
	for _, bad := range []string{strings.Replace(exampleModels, `"models":`, `"api_key":"secret","models":`, 1), strings.Replace(exampleModels, "gateway.example", "user:secret@gateway.example", 1), strings.Replace(exampleModels, "/v1\"", "/v1?token=secret\"", 1), strings.Replace(exampleModels, `"models":`, `"web_search":{"enabled":false,"source":"native","Authorization":"secret"},"models":`, 1), strings.Replace(exampleModels, `"version":1`, `"version":2`, 1), exampleModels + "{}"} {
		if _, err := DecodeModelFile([]byte(bad)); err == nil || strings.Contains(err.Error(), "secret") {
			t.Fatal("accepted or echoed an unsafe document")
		}
	}
	cfg := &AIConfig{Providers: []AIProvider{{ID: "account", Type: "openai", AuthMethod: AIAuthChatGPT, AccountID: "private-registration", ModelSelection: &AIModelSelection{SelectedModels: []string{}}}}}
	file, err := cfg.ExportModels("account")
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(file)
	if bytes.Contains(raw, []byte("private-registration")) || bytes.Contains(raw, []byte("account_id")) {
		t.Fatal("export disclosed account registration")
	}
	if _, _, err := (ModelChange{Mode: "add", File: raw}).Plan(nil); err == nil {
		t.Fatal("import invented an account registration")
	}
}
