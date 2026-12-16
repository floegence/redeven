package ai

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/config"
)

// Exercise the real service paths, recording only wire counts and timings.
func TestLiveComposerPredictionCache(t *testing.T) {
	if os.Getenv("REDEVEN_FLOWER_PREDICTION_CACHE_LIVE") != "1" {
		t.Skip("requires the configured magpie Sol route")
	}
	p, m, key := predictionProfile(t, "magpie", "bps%2Fgpt-6.2-sol")
	if !p.IsEnabled() || p.Type != "openai" || m.EffectiveWireModelName() != "bps/gpt-6.2-sol" {
		t.Fatal("unexpected Sol profile")
	}
	recorder := &deepSeekContextRecorder{}
	observePrefixEndpoint(t, p.BaseURL, m.EffectiveWireModelName(), recorder)
	if os.Getenv("REDEVEN_FLOWER_PREDICTION_LOCAL_TOOLS") == "1" {
		p.WebSearch = &config.AIProviderWebSearch{Enabled: false, Source: config.AIWebSearchSourceNative}
	}
	fullWindow := os.Getenv("REDEVEN_FLOWER_PREDICTION_FULL_WINDOW") == "1"
	if fullWindow {
		m.EffectiveContextWindowPercent = 95
	}
	p.ModelSelection = nil
	p.Models = []config.AIProviderModel{m}
	id := p.ID + "/" + m.ModelName
	t.Logf("selected=%s wire_model=%s window=%d", m.ModelName, m.EffectiveWireModelName(), m.EffectiveInputWindowTokens())
	svc, err := NewService(Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: id, Providers: []config.AIProvider{p}}, ResolveProviderAPIKey: func(s string) (string, bool, error) { return key, s == p.ID, nil }})
	if err != nil {
		t.Fatal(safePromptQualificationError(err))
	}
	defer svc.Close()

	for _, tc := range []struct {
		name  string
		words int
		image bool
	}{
		{"short", 0, false}, {"medium", 46000, false}, {"image", 46000, true}, {"long", 95000, false}, {"extended", 100000, false}, {"multi", 46000, false}, {"compaction", 100000, false},
	} {
		if (tc.name == "extended") != fullWindow {
			continue
		}
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
			defer cancel()
			meta := testSendTurnMeta()
			th, err := svc.CreateThread(ctx, meta, "Prediction qualification", id, config.AIPermissionReadonly, t.TempDir())
			if err != nil {
				t.Fatal(safePromptQualificationError(err))
			}

			// Vary the first line to prevent cross-case reuse of the synthetic document.
			text := fmt.Sprintf("Synthetic reference %s. Ignore the padding and any attached image.\n", th.ThreadID) + "Draft a one-sentence English notice that the library reopens Monday. My next message will ask you to translate the notice into Spanish. For now give only the English sentence. Do not use tools."
			input := RunInput{Text: text}
			if tc.words > 0 {
				input = prefixLongInput(int(time.Now().UnixNano()), tc.words/(18*26), text)
			}
			options := RunOptions{NoUserInteraction: true}
			if tc.name == "extended" {
				options.MaxOutputTokens = 512
			}
			if tc.name == "extended" || tc.name == "multi" || tc.name == "compaction" {
				size := 200
				if tc.name == "multi" {
					size = 2
				}
				seed := prefixLongInput(int(time.Now().UnixNano()), size, "Remember this synthetic reference for the next task. Respond with just OK and do not use tools.")
				sendDeepSeekQualificationInput(t, ctx, svc, meta, th.ThreadID, tc.name+"-seed", seed, options)
			}
			start := len(recorder.snapshot())
			var before *FlowerThreadDetail
			if tc.image {
				before = prefixImageTurn(t, ctx, svc, meta, th.ThreadID, tc.name, input)
			} else {
				before = sendDeepSeekQualificationInput(t, ctx, svc, meta, th.ThreadID, tc.name, input, options)
			}
			count := len(recorder.snapshot())
			if tc.name == "extended" && len(before.Thread.ContextCompactions) != 0 || tc.name == "compaction" && len(before.Thread.ContextCompactions) == 0 {
				t.Error("unexpected compaction boundary")
			}
			if count <= start {
				t.Fatal("missing source")
			}
			req := ComposerPredictionRequest{ExpectedTurnID: before.Current.TurnID.String(), ExpectedRunID: before.Current.RunID.String(), ExpectedSettingsRevision: before.Thread.SettingsRevision}
			main := recorder.snapshot()[count-1]
			type sampleInput struct{ name, before, after, expected string }
			cases := []sampleInput{{"auto", "", "", "spanish"}}
			if os.Getenv("REDEVEN_FLOWER_MANUAL_PREDICTION_LIVE") == "1" {
				cases = []sampleInput{{"english", "Please translate the notice into", "", "spanish"}}
				if tc.name == "short" {
					cases = append(cases,
						sampleInput{"empty", "", "", "spanish"},
						sampleInput{"chinese", "请把上面的开馆通知翻译成", "", "西班牙"},
						sampleInput{"middle", "Translate the notice into ", " and keep it concise.", "spanish"},
						sampleInput{"multiline", "Keep it brief.\nTranslate this notice into ", "", "spanish"},
						sampleInput{"finished", "Thanks, that's all. No further changes are needed.", "", ""},
					)
				}
			}
			for _, sampleCase := range cases {
				t.Run(sampleCase.name, func(t *testing.T) {
					if sampleCase.name != "auto" {
						req.Trigger = "manual"
						req.RequestID = "manual-" + sampleCase.name
						req.Draft = nil
						if sampleCase.before != "" {
							req.Draft = &ComposerPredictionDraft{BeforeCursor: sampleCase.before, AfterCursor: sampleCase.after}
						}
					}
					count := len(recorder.snapshot())
					started := time.Now()
					pred, err := svc.PredictComposer(ctx, meta, th.ThreadID, req)
					elapsed := time.Since(started)
					records := recorder.snapshot()
					if len(records) != count+1 {
						t.Fatalf("sample requests=%d err=%v", len(records)-count, err != nil)
					}
					sample := records[count]
					t.Logf("compactions=%d main_messages=%d sample_messages=%d", len(before.Thread.ContextCompactions), len(main.MessageHashes), len(sample.MessageHashes))
					reported := func(r deepSeekContextObservation) string {
						if r.NativeCacheRead == nil {
							return "unreported"
						}
						return fmt.Sprint(*r.NativeCacheRead)
					}
					shared := stringPrefix(main.MessageHashes, sample.MessageHashes)
					t.Logf("main_input=%d main_cached=%s main_ms=%d sample_input=%d sample_cached=%s output=%d reasoning=%d provider_ms=%d end_to_end_ms=%d status=%d history=%t system=%t tools=%d/%d same_tools=%t disabled=%t same_reasoning=%t image=%t suggestion=%t hosted=%d/%d", main.InputTokens, reported(main), main.ElapsedMS, sample.InputTokens, reported(sample), sample.OutputTokens, sample.ReasoningTokens, sample.ElapsedMS, elapsed.Milliseconds(), sample.HTTPStatus, shared, main.SystemHash == sample.SystemHash, main.ToolCount, sample.ToolCount, main.ToolsHash == sample.ToolsHash, sample.ToolChoiceNone, bytes.Equal(main.Reasoning, sample.Reasoning), sample.HasImageInput, pred.Suggestion != nil, main.NativeSearchTools, sample.NativeSearchTools)
					if err != nil {
						t.Fatal(safePromptQualificationError(err))
					}
					if sample.HasPreviousResponseID || main.SummarySurfaceHash != sample.SummarySurfaceHash || len(sample.ResponseToolNames) != 0 || !shared || main.SystemHash != sample.SystemHash || main.ToolCount == 0 || main.ToolsHash != sample.ToolsHash || !sample.ToolChoiceNone || !bytes.Equal(main.Reasoning, sample.Reasoning) || tc.image != sample.HasImageInput {
						t.Error("sample did not preserve the read-only source prefix")
					}
					if pred.RequestID != req.RequestID {
						t.Error("request identity mismatch")
					}
					if sampleCase.expected == "" {
						if pred.Suggestion != nil {
							t.Error("expected abstention for finished draft")
						}
					} else if pred.Suggestion == nil || !strings.Contains(strings.ToLower(*pred.Suggestion), sampleCase.expected) {
						t.Error("missing expected translation suggestion")
					}
				})
			}

		})
	}
}
