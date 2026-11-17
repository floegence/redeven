package ai

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

func TestPluginCommentImagesReachProviderAndRetainOriginalsAfterRestart(t *testing.T) {
	for _, schema := range []int{1, 2, 3} {
		t.Run(fmt.Sprint(schema), func(t *testing.T) { testPluginCommentImagesReachProvider(t, schema) })
	}
}

func testPluginCommentImagesReachProvider(t *testing.T, schema int) {
	// Different pixels make image order and original/annotation confusion observable.
	sources := make([][]byte, 2)
	prepared := make([]string, 2)
	for index := range sources {
		frame := image.NewRGBA(image.Rect(0, 0, 640, 360))
		for y := 0; y < 360; y++ {
			for x := 0; x < 640; x++ {
				frame.SetRGBA(x, y, color.RGBA{R: 25, G: 51, B: 76, A: 255})
			}
		}
		if index == 0 {
			for y := 70; y < 90; y++ {
				for x := 70; x < 90; x++ {
					frame.SetRGBA(x, y, color.RGBA{R: 255, G: 200, A: 255})
				}
			}
		}
		var encoded bytes.Buffer
		if err := png.Encode(&encoded, frame); err != nil {
			t.Fatal(err)
		}
		sources[index] = encoded.Bytes()
		part, _, err := prepareModelImage(t.Context(), ContentPart{Type: "image", MimeType: "image/png", FileURI: "data:image/png;base64," + base64.StdEncoding.EncodeToString(sources[index])})
		if err != nil {
			t.Fatal(err)
		}
		body, err := modelImageBytes(part)
		if err != nil {
			t.Fatal(err)
		}
		prepared[index] = base64.StdEncoding.EncodeToString(body)
	}
	visual := map[string]any{"schema": schema, "artifact_id": "village-build-7", "version": "0.1.7", "width": 640, "height": 360, "annotation": map[string]any{"kind": "point", "x": 80, "y": 80}, "annotated_name": "comment.png", "original_name": "comment-original.png", "annotated_sha256": fmt.Sprintf("%x", sha256.Sum256(sources[0])), "original_sha256": fmt.Sprintf("%x", sha256.Sum256(sources[1]))}
	if schema == 2 {
		delete(visual, "annotation")
		visual["coordinate_system"] = "original-image-pixels"
		visual["comments"] = []map[string]any{
			{"marker": 1, "text": "Refine the button", "annotation": map[string]any{"kind": "point", "x": 80, "y": 80}, "dom_target": map[string]any{"tag": "button", "text": "Save", "selector": "button:nth-of-type(1)"}},
			{"marker": 2, "text": "Increase the spacing", "annotation": map[string]any{"kind": "rectangle", "x": 200, "y": 120, "width": 80, "height": 40}},
		}
	}
	if schema == 3 {
		delete(visual, "annotation")
		visual["coordinate_system"] = "original-image-pixels"
		visual["comments"] = []map[string]any{{"text": "Refine both regions together", "regions": []map[string]any{
			{"marker": 1, "annotation": map[string]any{"kind": "point", "x": 80, "y": 80}, "dom_target": map[string]any{"tag": "button", "text": "Save"}},
			{"marker": 2, "annotation": map[string]any{"kind": "rectangle", "x": 200, "y": 120, "width": 80, "height": 40}},
		}}}
	}
	metadata, err := json.Marshal(map[string]any{"visual_comment": visual})
	if err != nil {
		t.Fatal(err)
	}
	var requests atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		tools, _ := body["tools"].([]any)
		if len(tools) > 0 {
			raw, _ := json.Marshal(body["input"])
			if !bytes.Contains(raw, []byte(`"type":"input_image"`)) {
				t.Error("provider omitted native screenshot content")
			}
			first, second := bytes.Index(raw, []byte(prepared[0])), bytes.Index(raw, []byte(prepared[1]))
			if first < 0 || second <= first {
				t.Error("provider lost or reordered the annotated and original screenshots")
			}
			if !bytes.Contains(raw, []byte("Fix marker 1 at (80, 80)")) {
				t.Error("provider omitted comment")
			}
			for _, fact := range []string{"village-build-7", "original_sha256", fmt.Sprintf("%x", sha256.Sum256(sources[0]))} {
				if !bytes.Contains(raw, []byte(fact)) {
					t.Errorf("provider omitted screenshot fact: %s", fact)
				}
			}
			if schema == 2 {
				for _, fact := range []string{"Refine the button", "Increase the spacing", "dom_target", "original-image-pixels"} {
					if !bytes.Contains(raw, []byte(fact)) {
						t.Errorf("provider omitted numbered comment fact: %s", fact)
					}
				}
			}
			if schema == 3 {
				for _, fact := range []string{"Refine both regions together", "regions", "dom_target", "original-image-pixels"} {
					if !bytes.Contains(raw, []byte(fact)) {
						t.Errorf("provider omitted grouped comment fact: %s", fact)
					}
				}
			}
			requests.Add(1)
		}
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "snapshot-answer", "The marked frame is available.")
	}))
	defer server.Close()
	state := t.TempDir()
	open := func() *Service {
		svc := openRealtimeTestService(t, state, server.URL)
		svc.cfg.Providers[0].Models[0] = config.AIProviderModel{ModelName: "gpt-5-mini", InputModalities: []string{"text", "image"}}
		return svc
	}
	svc := open()
	defer func() { _ = svc.Close() }()
	meta := testSendTurnMeta()
	thread, err := svc.CreateThread(t.Context(), meta, "Frozen village", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	scope, err := svc.CreateUploadStagingScope(t.Context(), owner, thread.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	inputs := make([]RunAttachmentIn, 0, 2)
	for index, name := range []string{"comment.png", "comment-original.png"} {
		body := sources[index]
		upload, err := svc.SaveUpload(t.Context(), SaveUploadRequest{Owner: owner, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Reader: bytes.NewReader(body), DisplayName: name, DeclaredMediaType: "image/png", UploadRequestID: name, ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256(body)), ExpectedSizeBytes: int64(len(body)), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
		if err != nil {
			t.Fatal(err)
		}
		inputs = append(inputs, RunAttachmentIn{AttachmentID: upload.AttachmentID})
	}
	action := &ContextActionEnvelope{SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider,
		Target: ContextActionTarget{TargetID: "current", Locality: contextActionLocalityAuto}, Source: ContextActionSource{Surface: "flower_composer"},
		Context: []ContextActionContextItem{{Kind: contextActionKindText, Title: "Comment", Content: string(metadata)}}, Presentation: ContextActionPresentation{Label: "Comment", Priority: 100}}
	request := SendUserTurnRequest{ClientRequestID: "frozen-comment", ThreadID: thread.ThreadID, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Input: RunInput{Text: "Fix marker 1 at (80, 80)", Attachments: inputs, ContextAction: action}}
	sent, err := svc.SendUserTurn(t.Context(), meta, request)
	if err != nil {
		t.Fatal(err)
	}
	waitForAskUserIntegrationThread(t, svc, meta, thread.ThreadID, func(view *ThreadView) bool { return view.RunStatus == "success" || view.RunStatus == "failed" })
	retry, err := svc.SendUserTurn(t.Context(), meta, request)
	if err != nil || retry.TurnID != sent.TurnID {
		t.Fatalf("receipt retry duplicated comment: %+v %v", retry, err)
	}
	if requests.Load() != 1 {
		t.Fatalf("provider requests=%d", requests.Load())
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	svc = open()
	canonical, found, err := svc.threadRuntime.(flruntime.ThreadSendReader).LookupSend(t.Context(), flruntime.LookupSendInput{ThreadID: identity.ThreadID(thread.ThreadID), RequestKey: "frozen-comment"})
	if err != nil || !found || len(canonical.References) != 1 || canonical.References[0].Text != string(metadata) || len(canonical.Attachments) != 2 {
		t.Fatalf("restart lost comment identity or references: %+v %v", canonical, err)
	}
	for index, input := range inputs {
		opened, err := svc.OpenCanonicalLiveAttachmentForTurn(t.Context(), owner, thread.ThreadID, sent.TurnID, input.AttachmentID)
		if err != nil {
			t.Fatal(err)
		}
		body, err := os.ReadFile(opened.FilePath)
		if err != nil || !bytes.Equal(body, sources[index]) {
			t.Fatalf("original changed after restart: %+v", opened)
		}
	}
}
