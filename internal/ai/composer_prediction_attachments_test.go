package ai

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
)

func TestComposerPredictionHistoricalAttachments(t *testing.T) {
	for _, tc := range []struct {
		name                                  string
		upload, textOnly, corrupt, otherOwner bool
	}{
		{name: "image_read"},
		{name: "image_read_and_upload", upload: true},
		{name: "text_model_manifests", upload: true, textOnly: true},
		{name: "corrupt_tool_snapshot", corrupt: true},
		{name: "foreign_upload", upload: true, otherOwner: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, meta := t.Context(), testSendTurnMeta()
			workspace := t.TempDir()
			source := filepath.Join(workspace, "source.jpg")
			jpeg, png := imageReadFixture(t, "jpeg"), imageReadFixture(t, "png")
			if err := os.WriteFile(source, jpeg, 0600); err != nil {
				t.Fatal(err)
			}
			modelImage := func(mime string, data []byte) string {
				t.Helper()
				part, _, err := prepareModelImage(ctx, ContentPart{Type: "image", MimeType: mime, FileURI: "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)})
				if err != nil {
					t.Fatal(err)
				}
				return part.FileURI
			}
			toolImage, uploadImage := modelImage("image/jpeg", jpeg), modelImage("image/png", png)
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var request struct {
					Input      json.RawMessage
					Model      string
					Tools      []json.RawMessage
					ToolChoice string `json:"tool_choice"`
					Previous   string `json:"previous_response_id"`
				}
				if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
					t.Error(err)
					return
				}
				input := string(request.Input)
				switch calls.Add(1) {
				case 1:
					w.Header().Set("Content-Type", "text/event-stream")
					args, _ := json.Marshal(map[string]string{"file_path": source})
					writeEncodingIntegrationCall(w, "image_read", "read-source", string(args))
				case 2:
					if !strings.Contains(input, toolImage) {
						t.Error("ordinary turn did not read the JPEG")
					}
					writeOpenAIResponsesSSE(w, r, request.Model, "resp_source", "The chart is ready.")
				case 3:
					if tc.textOnly && len(request.Tools) != 0 || !tc.textOnly && (len(request.Tools) == 0 || request.ToolChoice != "none") {
						t.Error("expected disabled declarations only for a matching vision model")
					}
					if request.Previous != "" || !strings.Contains(input, "The chart is ready.") ||
						!strings.Contains(input, "read-source") || strings.Contains(input, "image://") || strings.Contains(input, floretUploadResourcePrefix) {
						t.Error("prediction must retain the tool exchange without continuation or internal references")
					}
					if tc.textOnly {
						if request.Model != "text-only" || strings.Contains(input, "data:image/") || strings.Count(input, "content_included: false") != 2 ||
							!strings.Contains(input, "media:v1:") || !strings.Contains(input, "receipt.png") {
							t.Error("expected both attachment manifests for the text model")
						}
					} else if !strings.Contains(input, toolImage) || tc.upload && !strings.Contains(input, uploadImage) {
						t.Error("prediction lost a prepared image")
					}
					writeOpenAIResponsesSSE(w, r, request.Model, "resp_sample", `{"suggestion":"Compare the charts."}`)
				default:
					t.Error("unexpected provider request")
					http.Error(w, "unexpected", 500)
				}
			}))
			defer server.Close()
			vision, ok := config.AIModelCatalogEntry("openai", "gpt-6.2-sol")
			if !ok {
				t.Fatal("missing vision model")
			}
			textOnly := config.AIProviderModel{ModelName: "text-only", ContextWindow: 128000, MaxOutputTokens: 4096, InputModalities: []string{"text"}}
			provider := config.AIProvider{ID: "openai", Type: "openai", BaseURL: server.URL, Models: []config.AIProviderModel{vision, textOnly}}
			svc, err := NewService(Options{
				StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh",
				Logger:                slog.New(slog.NewTextHandler(io.Discard, nil)),
				Config:                &config.AIConfig{CurrentModelID: "openai/" + vision.ModelName, Providers: []config.AIProvider{provider}},
				ResolveProviderAPIKey: func(string) (string, bool, error) { return "fixture", true, nil },
			})
			if err != nil {
				t.Fatal(err)
			}
			defer svc.Close()
			th, err := svc.CreateThread(ctx, meta, "Charts", "openai/"+vision.ModelName, config.AIPermissionReadonly, workspace)
			if err != nil {
				t.Fatal(err)
			}
			send := SendUserTurnRequest{ThreadID: th.ThreadID, ClientRequestID: "image", Input: RunInput{Text: "Read source.jpg."}}
			if tc.upload {
				owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
				if err != nil {
					t.Fatal(err)
				}
				scope, err := svc.CreateUploadStagingScope(ctx, owner, th.ThreadID)
				if err != nil {
					t.Fatal(err)
				}
				send.StagingScopeID, send.StagingCapability = scope.StagingScopeID, scope.Capability
				const name = "receipt.png"
				upload, err := svc.SaveUpload(ctx, SaveUploadRequest{
					Owner: owner, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability,
					Reader: bytes.NewReader(png), DisplayName: name, UploadRequestID: "upload",
					ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256(png)), ExpectedSizeBytes: int64(len(png)),
					DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name))),
				})
				if err != nil {
					t.Fatal(err)
				}
				send.Input.Attachments = []RunAttachmentIn{{AttachmentID: upload.AttachmentID}}
			}
			sent, err := svc.SendUserTurn(ctx, meta, send)
			if err != nil {
				t.Fatal(err)
			}
			d := waitForDeepSeekAskUserDetail(t, ctx, svc, meta, th.ThreadID, func(d *FlowerThreadDetail) bool {
				return d.Current.TurnID.String() == sent.TurnID && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
			})
			if *d.Current.LastOutcome != flruntime.TurnOutcomeCompleted || calls.Load() != 2 {
				t.Fatalf("unexpected turn: %v, calls=%d", d.Current.Failure, calls.Load())
			}
			if err := os.Remove(source); err != nil {
				t.Fatal(err)
			}
			if tc.textOnly {
				if err := svc.SetThreadModel(ctx, meta, th.ThreadID, "openai/text-only"); err != nil {
					t.Fatal(err)
				}
				d, err = svc.GetFlowerThreadDetail(ctx, meta, th.ThreadID)
				if err != nil {
					t.Fatal(err)
				}
			}
			if tc.corrupt {
				image, _, _, err := imageSnapshot(jpeg, "source.jpg")
				if err != nil {
					t.Fatal(err)
				}
				path, err := svc.toolMedia.path(image.ResourceRef)
				if err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte("corrupt"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			principal := *meta
			if tc.otherOwner {
				principal.UserPublicID = "another-user"
			}
			req := ComposerPredictionRequest{ExpectedTurnID: sent.TurnID, ExpectedRunID: d.Current.RunID.String(), ExpectedSettingsRevision: d.Thread.SettingsRevision}
			if tc.upload && !tc.textOnly {
				req.Trigger = "manual"
				req.RequestID = "manual-image"
				req.Draft = &ComposerPredictionDraft{BeforeCursor: "Next, "}
			}
			pred, err := svc.PredictComposer(ctx, &principal, th.ThreadID, req)
			if tc.corrupt || tc.otherOwner {
				if err == nil || pred.Suggestion != nil || calls.Load() != 2 {
					t.Fatalf("unreadable attachment: err=%v calls=%d", err, calls.Load())
				}
				if tc.otherOwner && !errors.Is(err, sql.ErrNoRows) {
					t.Fatalf("unexpected ownership error: %v", err)
				}
				if tc.corrupt && !strings.Contains(err.Error(), "image snapshot content changed") {
					t.Fatalf("unexpected snapshot error: %v", err)
				}
				return
			}
			if err != nil || pred.Suggestion == nil || *pred.Suggestion != "Compare the charts." || calls.Load() != 3 {
				t.Fatalf("prediction: err=%v calls=%d", err, calls.Load())
			}
		})
	}
}
