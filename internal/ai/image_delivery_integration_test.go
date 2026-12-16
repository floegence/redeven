package ai

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/config"
)

// Exercise the actual Responses payload, including image parts and the result
// consumed by the next request. Never derive the locator from test-side state.
func TestFlowerImageCropAndDeliveryProviderContract(t *testing.T) {
	root := canonicalTempDir(t)
	state, work := filepath.Join(root, "state"), filepath.Join(root, "work")
	if err := os.Mkdir(work, 0700); err != nil {
		t.Fatal(err)
	}
	updated, _, _ := screenshotPreparationFixture(t)
	// The browser uses the same Activity errors as the provider round trip.
	fixture, err := os.ReadFile("testdata/image-delivery-errors.json")
	if err != nil {
		t.Fatal(err)
	}
	var diagnostics map[string]fltools.ActivityError
	if err := json.Unmarshal(fixture, &diagnostics); err != nil {
		t.Fatal(err)
	}
	strict := true
	var calls atomic.Int32
	var path, scratch, internal string
	final := filepath.Join(work, "report.pdf")
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var body struct {
			Input json.RawMessage
			Tools []struct {
				Name, Description string
				Strict            bool
				Parameters        json.RawMessage
			}
		}
		if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
			t.Error(err)
			http.Error(w, "request", 400)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		finish := func() { writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "done", "Review complete.") }
		if len(body.Tools) == 0 {
			finish()
			return
		}
		call := func(tool, id string, args map[string]any) {
			// Simulate strict Responses calls using the exact schema on the wire.
			var schema map[string]any
			for _, def := range body.Tools {
				if def.Name != tool {
					continue
				}
				if !def.Strict || json.Unmarshal(def.Parameters, &schema) != nil {
					t.Errorf("invalid strict definition for %s: %s", tool, def.Parameters)
				}
				break
			}
			fields, ok := schema["properties"].(map[string]any)
			if !ok || checkStrictWireSchema(schema) != nil {
				t.Errorf("missing or invalid strict schema for %s: %v", tool, schema)
			}
			for field := range fields {
				if _, present := args[field]; !present {
					args[field] = nil
				}
			}
			validator, err := compileArgumentSchema(schema)
			if err == nil {
				err = validator.Validate(args)
			}
			if err != nil {
				t.Errorf("%s does not accept %v: %v", tool, args, err)
			}
			b, _ := json.Marshal(args)
			writeEncodingIntegrationCall(w, tool, id, string(b))
		}
		crop := map[string]any{"x": 2, "y": 3, "width": 3, "height": 2}
		image := func(id string) imageReadResult {
			var result struct{ Data imageReadResult }
			text := imageDeliveryOutput(t, body.Input, id, true)
			if err := json.NewDecoder(strings.NewReader(text)).Decode(&result); err != nil {
				t.Errorf("%s: %.300s: %v", id, text, err)
			}
			return result.Data
		}
		checkError := func(id, code, reason string) {
			var result struct {
				Error struct {
					Code, Message string
					Retryable     bool
					Meta          struct{ Reason string }
				}
			}
			text := strings.TrimPrefix(imageDeliveryOutput(t, body.Input, id, false), "ERROR: ")
			if json.Unmarshal([]byte(text), &result) != nil || result.Error.Code != code || result.Error.Meta.Reason != reason || result.Error.Message != diagnostics[reason].Message || result.Error.Retryable || strings.Contains(text, "automation") {
				t.Errorf("%s: %s", id, text)
			}
		}
		switch calls.Add(1) {
		case 1:
			tools := map[string]string{}
			for _, d := range body.Tools {
				tools[d.Name] = d.Description + string(d.Parameters)
			}
			if !strings.Contains(tools["image_read"], "both sources") || strings.Contains(tools["image_read"], "Locator mode only") || !strings.Contains(tools["image_read"], "returns a media:v1 locator") {
				t.Errorf("image contract: %s", tools["image_read"])
			}
			if strings.Contains(tools["file_present"], "automation") || strings.Count(tools["file_present"], "scratch") < 2 || !bytes.Contains(body.Input, []byte("cannot be presented with file_present")) {
				t.Errorf("delivery contract: %s", tools["file_present"])
			}
			call("image_read", "whole", map[string]any{"file_path": path})
		case 2:
			result := image("whole")
			if !bytes.Contains(body.Input, []byte("image_read can crop a current file_path or a saved media:v1 locator")) {
				t.Error("image preparation did not describe the two crop sources")
			}
			if !canonicalMediaLocatorPattern.MatchString(result.Locator) || result.Width != 8 || result.Height != 6 {
				t.Errorf("whole image: %+v", result)
			}
			if err := os.WriteFile(path, []byte("replaced"), 0600); err != nil {
				t.Error(err)
			}
			call("image_read", "frozen", map[string]any{"locator": result.Locator, "crop": crop})
		case 3:
			result := image("frozen")
			if !canonicalMediaLocatorPattern.MatchString(result.Locator) || result.Width != 3 || result.Height != 2 || result.SourceCrop == nil || result.SourceCrop.X != 2 {
				t.Errorf("snapshot crop: %+v", result)
			}
			if err := os.WriteFile(path, updated, 0600); err != nil {
				t.Error(err)
			}
			// This rectangle fits the new file but cannot exist on the 8x6 snapshot.
			crop["x"] = 509
			call("image_read", "current", map[string]any{"file_path": path, "crop": crop})
		case 4:
			result := image("current")
			if result.Width != 3 || result.Height != 2 || result.FilePath != path || result.MIMEType != "image/png" || result.SourceCrop == nil || result.SourceCrop.X != 509 || result.SourceCrop.Y != 3 || result.Locator != "" {
				t.Errorf("file crop: %+v", result)
			}
			crop["x"] = 510
			call("image_read", "bounds", map[string]any{"file_path": path, "crop": crop})
		case 5:
			checkError("bounds", "INVALID_ARGUMENTS", "invalid_image_crop")
			call("file_present", "draft", map[string]any{"file_path": scratch})
		case 6:
			checkError("draft", "INVALID_PATH", "scratch_not_deliverable")
			call("file_present", "internal", map[string]any{"file_path": internal})
		case 7:
			checkError("internal", "INVALID_PATH", "state_not_deliverable")
			call("file_present", "final", map[string]any{"file_path": final})
		default:
			if !strings.Contains(imageDeliveryOutput(t, body.Input, "final", false), final) {
				t.Error("external receipt missing")
			}
			finish()
		}
	}))
	defer provider.Close()
	vision, ok := config.AIModelCatalogEntry("openai", "gpt-6.2-sol")
	if !ok {
		t.Fatal("missing vision model")
	}
	model := "openai/" + vision.ModelName
	svc, err := NewService(Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: state, AgentHomeDir: work, Shell: "/bin/sh",
		Config:                &config.AIConfig{CurrentModelID: model, Providers: []config.AIProvider{{ID: "openai", Name: "Test", Type: "openai", StrictToolSchema: &strict, BaseURL: provider.URL + "/v1", Models: []config.AIProviderModel{vision}}}},
		ResolveProviderAPIKey: func(string) (string, bool, error) { return "test", true, nil }})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	svc.skillManager.userHome = work
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Files", model, config.AIPermissionFullAccess, work)
	if err != nil {
		t.Fatal(err)
	}
	space, err := taskFiles(state, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	path = filepath.Join(space.Scratch, "page.png")
	scratch = filepath.Join(space.Scratch, "report.pdf")
	internal = filepath.Join(space.Root, "report.md")
	for name, data := range map[string][]byte{path: imageReadFixture(t, "png"), scratch: []byte("draft"), internal: []byte("retained"), final: []byte("final")} {
		if err := os.WriteFile(name, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	terminal, err := runTypedTurnForTest(t, t.Context(), svc, meta, "review-files", RunStartRequest{ThreadID: thread.ThreadID, Model: model, Input: RunInput{Text: "Review the image and present the report."}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess}})
	if err != nil || terminal.Failure != nil || calls.Load() != 8 {
		t.Fatalf("requests=%d failure=%+v err=%v", calls.Load(), terminal.Failure, err)
	}
	files, err := svc.GetTaskFiles(t.Context(), meta, thread.ThreadID, "")
	if err != nil || len(files.Files) != 1 || files.Files[0].FilePath != final || files.Files[0].Status != "available" {
		t.Fatalf("deliveries: %+v %v", files, err)
	}
	detail, err := svc.GetFlowerThreadDetail(t.Context(), meta, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}

	for _, item := range detail.Current.Items {
		if item.Activity == nil || item.Activity.Presentation == nil {
			continue
		}
		payload, ok := item.Activity.Presentation.Payload.(fltools.StructuredActivityPayload)
		if ok && payload.Error != nil {
			expected, found := diagnostics[payload.Error.Code]
			if !found || expected.Code != payload.Error.Code || expected.Message != payload.Error.Message || !payload.RowsProvided {
				t.Fatalf("unexpected Activity error: %+v", payload.Error)
			}
			delete(diagnostics, payload.Error.Code)
		}
	}
	if len(diagnostics) != 0 {
		t.Fatalf("missing Activity diagnostics: %v", diagnostics)
	}
}

func imageDeliveryOutput(t *testing.T, input json.RawMessage, id string, withImage bool) string {
	t.Helper()
	var items []struct {
		CallID string `json:"call_id"`
		Output json.RawMessage
	}
	if err := json.Unmarshal(input, &items); err != nil {
		t.Error(err)
		return ""
	}
	for _, item := range items {
		if item.CallID != id || len(item.Output) == 0 {
			continue
		}
		var text string
		if !withImage && json.Unmarshal(item.Output, &text) == nil {
			return text
		}
		var parts []struct {
			Type, Text string
			Image      string `json:"image_url"`
		}
		if json.Unmarshal(item.Output, &parts) == nil {
			hasImage := false
			for _, p := range parts {
				if p.Type == "input_text" {
					text = p.Text
				}
				if p.Type == "input_image" && strings.HasPrefix(p.Image, "data:image/") {
					hasImage = true
				}
			}
			if text != "" && hasImage == withImage {
				return text
			}
		}
		t.Errorf("%s: unexpected tool output %.300s", id, item.Output)
		return ""
	}
	t.Errorf("missing tool output: %s", id)
	return ""
}
