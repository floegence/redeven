package ai

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/settings"
)

func TestComposerPredictionShape(t *testing.T) {
	for _, raw := range []string{`{}`, `null`, `{"suggestion":false}`, `{"suggestion":""}`, `{"suggestion":" /goal do this"}`, `{"suggestion":"two\nlines"}`, `{"suggestion":"one", "other":1}`, `{"suggestion":"one", "suggestion":"two"}`, `{"suggestion":null} {}`, `{"suggestion":"` + strings.Repeat("界", 161) + `"}`} {
		if _, err := parseComposerPrediction(raw); err == nil {
			t.Errorf("accepted %q", raw)
		}
	}
	if v, err := parseComposerPrediction(`{"suggestion":null}`); err != nil || v != nil {
		t.Fatal("invalid abstention")
	}
	if v, err := parseComposerPrediction(`{"suggestion":"  翻译成西班牙语  "}`); err != nil || v == nil || *v != "翻译成西班牙语" {
		t.Fatal("invalid suggestion")
	}
}

func TestComposerPredictionAttempts(t *testing.T) {
	var a composerPredictionAttempts
	var count atomic.Int32
	var wg sync.WaitGroup
	for range 32 {
		wg.Go(func() {
			if a.claim(predictionSource{thread: "t", turn: "turn", run: "run"}) {
				count.Add(1)
			}
		})
	}
	wg.Wait()
	if count.Load() != 1 || !a.claim(predictionSource{thread: "t", turn: "turn", run: "retry"}) {
		t.Fatal("attempt identity lost")
	}
}

func predictionProfile(t *testing.T, name, modelName string) (config.AIProvider, config.AIProviderModel, string) {
	t.Helper()
	root := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	if root == "" {
		t.Fatal("missing profile root")
	}
	body, err := os.ReadFile(filepath.Join(root, "config.json"))
	var profile struct {
		AI config.AIConfig `json:"ai"`
	}
	if err != nil || json.Unmarshal(body, &profile) != nil {
		t.Fatal("invalid source profile")
	}
	for _, p := range profile.AI.Providers {
		if !strings.EqualFold(p.Name, name) {
			continue
		}
		// The store acquires a sibling lock and may migrate its file on read.
		isolated := filepath.Join(t.TempDir(), "secrets.json")
		data, err := os.ReadFile(filepath.Join(root, "secrets.json"))
		if err != nil || os.WriteFile(isolated, data, 0600) != nil {
			t.Fatal("cannot isolate provider credentials")
		}
		key, ok, err := settings.NewSecretsStore(isolated).GetAIProviderAPIKey(p.ID)
		if err != nil || !ok || key == "" {
			t.Fatal("provider credential unavailable")
		}
		available := p
		if name == "magpie" {
			catalog, err := discoverModelCatalog(t.Context(), ModelCatalogRequest{Type: p.Type, BaseURL: p.BaseURL, APIKey: key}, &http.Client{Timeout: 30 * time.Second})
			if err != nil {
				t.Fatal(safePromptQualificationError(err))
			}
			available = p.WithDiscoveredModels(catalog)
		} else {
			assertOfficialDeepSeekCompactionEndpoint(t, p.BaseURL)
		}
		for _, m := range available.EffectiveModels() {
			if m.ModelName == modelName {
				return p, m, key
			}
		}
	}
	t.Fatal("missing selected model", name, modelName)
	return config.AIProvider{}, config.AIProviderModel{}, ""
}

func TestLiveComposerPrediction(t *testing.T) {
	if os.Getenv("REDEVEN_FLOWER_COMPOSER_LIVE") != "1" {
		t.Skip("requires configured DeepSeek Flash and magpie GPT-6.2 Sol")
	}
	for _, profile := range []struct{ name, model string }{{"DeepSeek", "deepseek-flash"}, {"magpie", "bps%2Fgpt-6.2-sol"}} {
		t.Run(profile.name, func(t *testing.T) {
			t.Parallel()
			p, m, key := predictionProfile(t, profile.name, profile.model)
			p.ModelSelection = nil
			p.Models = []config.AIProviderModel{m}
			id := p.ID + "/" + m.ModelName
			t.Logf("selected=%s wire_model=%s", m.ModelName, m.EffectiveWireModelName())
			svc, err := NewService(Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: t.TempDir(), AgentHomeDir: t.TempDir(), Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: id, Providers: []config.AIProvider{p}}, ResolveProviderAPIKey: func(s string) (string, bool, error) { return key, s == p.ID, nil }})
			if err != nil {
				t.Fatal(safePromptQualificationError(err))
			}
			defer svc.Close()
			for _, tc := range []struct{ name, ask, want string }{
				{"next", "Draft a single sentence in English telling customers that the library will reopen on Monday. I will ask for the Spanish translation in my next message. For now give only the English sentence. Do not use tools.", "spanish"},
				{"chinese", "请只写一句中文通知，告知读者图书馆周一恢复开放。下一条消息我会请你把这句通知翻译成法语。这次只给中文原句，无需使用工具。", "法"},
				{"finished", "What is 19 plus 23? Reply with the number only. This finishes the task and I need no follow-up. Do not use tools.", ""},
			} {
				t.Run(tc.name, func(t *testing.T) {
					ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
					defer cancel()
					meta := testSendTurnMeta()
					th, err := svc.CreateThread(ctx, meta, "Prediction qualification", id, config.AIPermissionReadonly, t.TempDir())
					if err != nil {
						t.Fatal(safePromptQualificationError(err))
					}
					resp, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: th.ThreadID, ClientRequestID: tc.name, Input: RunInput{Text: tc.ask}, Options: RunOptions{NoUserInteraction: true}})
					if err != nil {
						t.Fatal(safePromptQualificationError(err))
					}
					before := waitForDeepSeekAskUserDetail(t, ctx, svc, meta, th.ThreadID, func(d *FlowerThreadDetail) bool {
						return d.Current.TurnID.String() == resp.TurnID && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
					})
					if *before.Current.LastOutcome != flruntime.TurnOutcomeCompleted {
						t.Fatalf("source outcome=%s", *before.Current.LastOutcome)
					}
					req := ComposerPredictionRequest{resp.TurnID, before.Current.RunID.String(), before.Thread.SettingsRevision}
					prefs, err := svc.GetConversationPreferences(ctx, meta)
					if err != nil {
						t.Fatal(err)
					}
					if !prefs.ComposerPredictions {
						if off, err := svc.PredictComposer(ctx, meta, th.ThreadID, req); err != nil || off.Suggestion != nil {
							t.Fatal("expected default opt-out")
						}
						enabled := true
						if _, err := svc.PatchConversationPreferences(ctx, meta, ConversationPreferencePatch{ExpectedRevision: &prefs.Revision, ComposerPredictions: &enabled}); err != nil {
							t.Fatal(err)
						}
					}
					stale := req
					stale.ExpectedRunID += "-stale"
					if _, err := svc.PredictComposer(ctx, meta, th.ThreadID, stale); !errors.Is(err, ErrRunChanged) {
						t.Fatal("accepted stale request")
					}
					started := time.Now()
					pred, err := svc.PredictComposer(ctx, meta, th.ThreadID, req)
					if err != nil {
						t.Fatalf("sampling after %s: %s", time.Since(started), safePromptQualificationError(err))
					}
					if pred.SourceRunID != req.ExpectedRunID || pred.SourceTurnID != resp.TurnID {
						t.Fatal("wrong source")
					}
					var text string
					if pred.Suggestion != nil {
						text = *pred.Suggestion
					}
					t.Logf("sample_ms=%d suggestion=%q", time.Since(started).Milliseconds(), text)
					if tc.want == "" && pred.Suggestion != nil || tc.want != "" && !strings.Contains(strings.ToLower(text), tc.want) {
						t.Fatal("incorrect prediction")
					}
					if duplicate, err := svc.PredictComposer(ctx, meta, th.ThreadID, req); err != nil || duplicate.Suggestion != nil {
						t.Fatal("duplicate prediction")
					}
					after, err := svc.GetFlowerThreadDetail(ctx, meta, th.ThreadID)
					if err != nil || !reflect.DeepEqual(before.Current, after.Current) {
						t.Fatal("sampling changed canonical thread")
					}
				})
			}
		})
	}
}

func TestComposerPredictionProviderBoundary(t *testing.T) {
	for _, revoke := range []bool{false, true} {
		t.Run(map[bool]string{false: "accepted", true: "disabled_during_sample"}[revoke], func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
			defer cancel()
			var attempts atomic.Int32
			started := make(chan struct{})
			resume := make(chan struct{})
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if !strings.HasSuffix(r.URL.Path, "/responses") {
					http.NotFound(w, r)
					return
				}
				var request struct {
					Input    json.RawMessage   `json:"input"`
					Tools    []json.RawMessage `json:"tools"`
					Previous string            `json:"previous_response_id"`
					Model    string            `json:"model"`
				}
				if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
					t.Error(err)
					return
				}
				switch attempts.Add(1) {
				case 1:
					writeOpenAIResponsesSSE(w, r, request.Model, "resp_source", "We reopen on Monday.")
				case 2:
					history := string(request.Input)
					if request.Model != "gpt-5-mini" || request.Previous != "" || len(request.Tools) != 0 || !strings.Contains(history, "We reopen on Monday.") || !strings.Contains(history, "Draft a notice") {
						t.Error("sample must use the configured model and canonical text without tools or provider state")
					}
					close(started)
					select {
					case <-ctx.Done():
						return
					case <-resume:
					}
					writeOpenAIResponsesSSE(w, r, request.Model, "resp_sample", `{"suggestion":"Translate into Spanish."}`)
				default:
					t.Error("unexpected provider call")
					http.Error(w, "unexpected", 500)
				}
			}))
			t.Cleanup(server.Close)
			svc, meta := newOpenAIContinuationServiceForTest(t, server.URL, true)
			th, err := svc.CreateThread(ctx, &meta, "Sample", "openai/gpt-5-mini", config.AIPermissionReadonly, t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			sent, err := svc.SendUserTurn(ctx, &meta, SendUserTurnRequest{ThreadID: th.ThreadID, ClientRequestID: "source", Input: RunInput{Text: "Draft a notice"}})
			if err != nil {
				t.Fatal(err)
			}
			d := waitForDeepSeekAskUserDetail(t, ctx, svc, &meta, th.ThreadID, func(d *FlowerThreadDetail) bool {
				return d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
			})
			req := ComposerPredictionRequest{sent.TurnID, d.Current.RunID.String(), d.Thread.SettingsRevision}
			enabled := true
			prefs, err := svc.PatchConversationPreferences(ctx, &meta, ConversationPreferencePatch{ComposerPredictions: &enabled, ExpectedRevision: new(int64)})
			if err != nil {
				t.Fatal(err)
			}
			stale := req
			stale.ExpectedSettingsRevision++
			if _, err := svc.PredictComposer(ctx, &meta, th.ThreadID, stale); !errors.Is(err, ErrRunChanged) {
				t.Fatal("stale settings accepted")
			}
			result := make(chan ComposerPrediction, 1)
			go func() {
				p, err := svc.PredictComposer(ctx, &meta, th.ThreadID, req)
				if err != nil {
					t.Errorf("prediction: %v", err)
				}
				result <- p
			}()
			select {
			case <-started:
			case <-ctx.Done():
				t.Fatal("sampling never started")
			case <-result:
				t.Fatal("sample not dispatched")
			}
			if duplicate, err := svc.PredictComposer(ctx, &meta, th.ThreadID, req); err != nil || duplicate.Suggestion != nil {
				t.Fatal("duplicate request admitted")
			}
			if revoke {
				enabled = false
				if _, err := svc.PatchConversationPreferences(ctx, &meta, ConversationPreferencePatch{ComposerPredictions: &enabled, ExpectedRevision: &prefs.Revision}); err != nil {
					t.Fatal(err)
				}
			}
			close(resume)
			p := <-result
			if revoke && p.Suggestion != nil || !revoke && (p.Suggestion == nil || *p.Suggestion != "Translate into Spanish.") {
				t.Fatalf("unexpected response: %+v", p)
			}
			if attempts.Load() != 2 {
				t.Fatal("expected a single auxiliary request")
			}
		})
	}
}
