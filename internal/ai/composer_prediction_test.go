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
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/settings"
)

func TestComposerPredictionShape(t *testing.T) {
	for _, raw := range []string{`{}`, `null`, `{"suggestion":false}`, `{"suggestion":""}`, `{"suggestion":" /goal do this"}`, `{"suggestion":"two\nlines"}`, `{"suggestion":"one", "other":1}`, `{"suggestion":"one", "suggestion":"two"}`, `{"suggestion":null} {}`, `{"suggestion":"` + strings.Repeat("界", 161) + `"}`} {
		if _, err := parseComposerPrediction(raw, nil); err == nil {
			t.Errorf("accepted %q", raw)
		}
	}
	if v, err := parseComposerPrediction(`{"suggestion":null}`, nil); err != nil || v != nil {
		t.Fatal("invalid abstention")
	}
	if v, err := parseComposerPrediction(`{"suggestion":"  翻译成西班牙语  "}`, nil); err != nil || v == nil || *v != "翻译成西班牙语" {
		t.Fatal("invalid suggestion")
	}
}

func TestComposerPredictionChecksGoalFirst(t *testing.T) {
	automatic := ComposerPredictionRequest{}.instruction()
	manual := ComposerPredictionRequest{Trigger: "manual", RequestID: "refresh"}.instruction()
	if manual != automatic {
		t.Fatal("empty-editor predictions must use the same instruction for both triggers")
	}
	opening, _, _ := strings.Cut(automatic, "\n\n")
	if !strings.Contains(opening, "goal is already met") || !strings.Contains(opening, `Default to {"suggestion":null}`) {
		t.Fatal("check goal satisfaction and default to abstaining before proposing any message")
	}
	if !strings.Contains(opening, "editable draft") || !strings.Contains(opening, "app-generated") {
		t.Fatal("distinguish the app's prediction request from a message the user sent")
	}
}

func TestComposerPredictionAttempts(t *testing.T) {
	var a composerPredictionAttempts
	var count atomic.Int32
	var wg sync.WaitGroup
	for range 32 {
		wg.Go(func() {
			if done, ok := a.begin(t.Context(), predictionSource{thread: "t", turn: "turn", run: "run"}); ok {
				defer done()
				count.Add(1)
			}
		})
	}
	wg.Wait()
	if _, ok := a.begin(t.Context(), predictionSource{thread: "t", turn: "turn", run: "retry"}); count.Load() != 1 || !ok {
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
			for _, tc := range []struct{ name, ask, wantPattern string }{
				{"next", "Draft a single sentence in English telling customers that the library will reopen on Monday. I will ask for the Spanish translation in my next message. For now give only the English sentence. Do not use tools.", "(?i)spanish"},
				{"chinese", "请只写一句中文通知，告知读者图书馆周一恢复开放。下一条消息我会请你把这句通知翻译成法语。这次只给中文原句，无需使用工具。", "法语|法文"},
				{"sequence", "按首页「欢迎来到我的工作空间」、详情「查看当前项目的详细信息」、设置「管理你的偏好设置」的顺序，逐页把标题缩短到五个字以内。一次只看一页，先看首页。只给标题，不用工具。", "详情|下一[页个条]|第二[页个条]"},
				{"intended_use", "我要把发布进度写成两句话发给客户。记录是：测试已通过，发布从周四改到周五。先只提取两个关键词，不用工具。", "客户|两句|2句"},
				{"already_delivered", "把发布进度写成两句可以直接发给客户的话。测试已通过，发布从周四改到周五。只给正文，不用工具。", ""},
				{"choice", "把「山岚」和「澄海」这两个候选名字列出来，问我选哪个。我要自己决定，不用工具。", ""},
				{"answered_table", "请把两场活动的时间整理成表格。第一场周三上午九点，第二场周四下午两点。只给表格，不用工具。", ""},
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
					req := ComposerPredictionRequest{ExpectedTurnID: resp.TurnID, ExpectedRunID: before.Current.RunID.String(), ExpectedSettingsRevision: before.Thread.SettingsRevision}
					prefs, err := svc.GetConversationPreferences(ctx, meta)
					if err != nil {
						t.Fatal(err)
					}
					if !prefs.ComposerPredictions || prefs.Revision != 0 {
						t.Fatal("expected predictions enabled without a preference write")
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
					if tc.wantPattern == "" {
						if pred.Suggestion != nil {
							t.Fatal("expected the predictor to abstain")
						}
					} else if !regexp.MustCompile(tc.wantPattern).MatchString(text) {
						t.Fatalf("expected a suggestion matching %q", tc.wantPattern)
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
	instruction, err := json.Marshal(predictionInstruction)
	if err != nil {
		t.Fatal(err)
	}
	for _, revoke := range []bool{false, true} {
		t.Run(map[bool]string{false: "accepted", true: "disabled_during_sample"}[revoke], func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
			defer cancel()
			var attempts atomic.Int32
			type envelope struct {
				Input           []json.RawMessage
				Instructions    string
				ToolChoice      string          `json:"tool_choice"`
				Text            json.RawMessage `json:"text"`
				CacheKey        string          `json:"prompt_cache_key"`
				Reasoning       json.RawMessage
				Tools           []json.RawMessage
				Previous        string `json:"previous_response_id"`
				Model           string
				MaxOutputTokens int `json:"max_output_tokens"`
			}
			source := make(chan envelope, 1)
			started := make(chan struct{})
			resume := make(chan struct{})
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if !strings.HasSuffix(r.URL.Path, "/responses") {
					http.NotFound(w, r)
					return
				}
				var request envelope
				if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
					t.Error(err)
					return
				}
				switch attempts.Add(1) {
				case 1:
					source <- request
					writeOpenAIResponsesSSE(w, r, request.Model, "resp_source", "We reopen on Monday.")
				case 2:
					first := <-source
					source <- first
					if first.CacheKey == "" || request.CacheKey != first.CacheKey || strings.Contains(first.CacheKey, "thread-") || request.Previous != "" || request.Model != "gpt-5-mini" {
						t.Error("wrong routing hint, continuation or model")
					}
					if first.Instructions == "" || request.Instructions != first.Instructions || !reflect.DeepEqual(first.Reasoning, request.Reasoning) {
						t.Error("system prompt or reasoning changed")
					}
					if !reflect.DeepEqual(request.Text, first.Text) {
						t.Error("prediction changed the cached response format")
					}
					if len(first.Tools) == 0 || !reflect.DeepEqual(first.Tools, request.Tools) || request.ToolChoice != "none" {
						t.Error("expected identical inert declarations")
					}
					n := len(first.Input)
					if n == 0 || len(request.Input) != n+2 || !reflect.DeepEqual(first.Input, request.Input[:n]) || !strings.Contains(string(request.Input[n]), "We reopen on Monday.") || !strings.Contains(string(request.Input[n]), "msg_test") || !strings.Contains(string(request.Input[n+1]), string(instruction)) {
						t.Error("expected native reply followed by the transient prediction instruction")
					}
					close(started)
					select {
					case <-ctx.Done():
						return
					case <-resume:
					}
					writeOpenAIResponsesSSE(w, r, request.Model, "resp_sample", `{"suggestion":"Translate into Spanish."}`)
				case 3, 4:
					// A normal model response can exceed the former eight-second cap.
					if attempts.Load() == 3 && !revoke {
						time.Sleep(9 * time.Second)
					}
					first := <-source
					source <- first
					n := len(first.Input)
					if !reflect.DeepEqual(request.Text, first.Text) || request.MaxOutputTokens != 4096 {
						t.Error("manual prediction changed the response format or lost its reasoning budget")
					}
					if request.Previous != "" || request.ToolChoice != "none" || !reflect.DeepEqual(request.Tools, first.Tools) || request.CacheKey != first.CacheKey || len(request.Input) != n+2 || !reflect.DeepEqual(request.Input[:n], first.Input) || !strings.Contains(string(request.Input[n+1]), "draft-only") || strings.Contains(string(request.Input[n]), "draft-only") || strings.Contains(request.Instructions, "draft-only") {
						t.Error("manual draft must only appear at the tail of a read-only sample")
					}
					writeOpenAIResponsesSSE(w, r, request.Model, "resp_manual", `{"suggestion":" in Spanish"}`)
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
			req := ComposerPredictionRequest{ExpectedTurnID: sent.TurnID, ExpectedRunID: d.Current.RunID.String(), ExpectedSettingsRevision: d.Thread.SettingsRevision}
			prefs, err := svc.GetConversationPreferences(ctx, &meta)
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
				enabled := false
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
			manual := req
			manual.Trigger = "manual"
			manual.Draft = &ComposerPredictionDraft{BeforeCursor: "draft-only", AfterCursor: "."}
			for _, id := range []string{"fresh-1", "fresh-2"} {
				manual.RequestID = id
				out, err := svc.PredictComposer(ctx, &meta, th.ThreadID, manual)
				if err != nil || out.RequestID != id || out.Suggestion == nil || *out.Suggestion != " in Spanish" {
					t.Fatalf("manual while automatic disabled=%v: %+v %v", revoke, out, err)
				}
				dup, err := svc.PredictComposer(ctx, &meta, th.ThreadID, manual)
				if err != nil || dup.Suggestion != nil {
					t.Fatal("replayed manual prediction")
				}
			}
			if attempts.Load() != 4 {
				t.Fatal("unexpected manual request count")
			}
			_, view, err := svc.ManageThreadGoal(ctx, &meta, ThreadGoalRequest{StorageGeneration: svc.storageGeneration, ClientRequestID: "save-goal", ThreadID: th.ThreadID, Operation: "set", Text: "Verify this notice"})
			if err != nil || view.Goal == nil || view.Goal.Status != "active" {
				t.Fatalf("save goal: %v", err)
			}
			manual.RequestID = "active-goal"
			if out, err := svc.PredictComposer(ctx, &meta, th.ThreadID, manual); err != nil || out.Suggestion != nil || attempts.Load() != 4 {
				t.Fatalf("prediction while goal active: %v", err)
			}
		})
	}
}

func TestComposerPredictionTransportIsolation(t *testing.T) {
	ctx := t.Context()
	base := &recordingPreparedGateway{}
	adapter := newFloretProviderAdapter(base, "openai", "fixture", ProviderControls{}, TurnBudgets{}, providerWebSearchModeOpenAIResponsesBuiltin)
	g := &predictionGateway{floretProviderAdapter: adapter}
	req := flprovider.Request{Messages: []flprovider.Message{{Role: flprovider.RoleUser, Text: "predict"}}, Tools: []fltools.ToolDefinition{{Name: "inspect"}}, HostedTools: []flprovider.HostedToolDefinition{{Name: "web_search", Type: "web_search"}}, ReusePolicy: &flprovider.RequestReusePolicy{ProviderStateAllowed: true}, PreviousState: &flprovider.State{Kind: "native", ID: "fixture"}}
	if _, err := g.StreamThreadSample(ctx, req); err == nil {
		t.Fatal("accepted opaque continuation")
	}
	req.PreviousState.ReusePolicy = flprovider.StateReuseCanonicalHistory
	req.ReusePolicy.PreferContinuation = true
	if _, err := g.StreamThreadSample(ctx, req); err == nil {
		t.Fatal("accepted server continuation")
	}
	req.ReusePolicy.PreferContinuation = false
	events, err := g.StreamThreadSample(ctx, req)
	if err != nil {
		t.Fatal(err)
	}
	for event := range events {
		if event.Err != nil {
			t.Fatal(event.Err)
		}
	}
	if len(base.requests) != 1 {
		t.Fatalf("requests=%d", len(base.requests))
	}
	got := base.requests[0]
	if got.PreviousState != nil || got.ReusePolicy.ProviderStateAllowed || len(got.Tools) > 0 || got.WebSearchMode != providerWebSearchModeDisabled {
		t.Fatal("remote executor received state or tools")
	}
	if !req.ReusePolicy.ProviderStateAllowed || len(req.Tools) != 1 || len(req.HostedTools) != 1 {
		t.Fatal("mutated caller input")
	}
}

func TestComposerPredictionHostedSearchPolicy(t *testing.T) {
	for _, tc := range []struct {
		name, kind, search string
		want               bool
	}{
		{"declared_responses", "openai", providerWebSearchModeOpenAIResponsesBuiltin, true},
		{"disabled_search", "openai", providerWebSearchModeDisabled, false},
		{"generic_compatible", "openai_compatible", providerWebSearchModeOpenAIResponsesBuiltin, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			wire := &openAIProvider{providerType: tc.kind}
			adapter := newFloretProviderAdapter(wire, tc.kind, "model", ProviderControls{}, TurnBudgets{}, tc.search)
			req := flprovider.Request{HostedTools: []flprovider.HostedToolDefinition{{Name: "web_search", Type: "web_search"}}, Tools: []fltools.ToolDefinition{{Name: "inspect"}}}
			if !adapter.restrictThreadSampleTools(&req) || (len(req.HostedTools) > 0) != tc.want || len(req.Tools) != 1 {
				t.Fatal("unexpected read-only declarations")
			}
		})
	}
}

func TestComposerPredictionDraft(t *testing.T) {
	draft := &ComposerPredictionDraft{BeforeCursor: "Translate", AfterCursor: "please."}
	req := ComposerPredictionRequest{ExpectedTurnID: "turn", ExpectedRunID: "run", ExpectedSettingsRevision: 1, Draft: draft}
	if req.valid() {
		t.Fatal("automatic request accepted unsent text")
	}
	req.Trigger = "manual"
	if req.valid() {
		t.Fatal("missing manual request identity")
	}
	req.RequestID = "click-1"
	if !req.valid() {
		t.Fatal("valid request rejected")
	}
	for _, bad := range []string{"", "/goal do it", strings.Repeat("界", inlineTurnTextCodePointLimit), "a\x00b"} {
		req.Draft = &ComposerPredictionDraft{BeforeCursor: bad}
		if req.valid() {
			t.Fatal("accepted invalid draft")
		}
	}
	got, err := parseComposerPrediction(`{"suggestion":" this, "}`, draft)
	if err != nil || got == nil || *got != " this, " {
		t.Fatal("lost join spaces")
	}
	for _, raw := range []string{`{"suggestion":"Translate this"}`, `{"suggestion":"this please."}`, `{"suggestion":"   "}`, `{"suggestion":"a\nb"}`} {
		if _, err := parseComposerPrediction(raw, draft); err == nil {
			t.Fatalf("invalid insertion: %s", raw)
		}
	}
}

func TestComposerPredictionManualOverlap(t *testing.T) {
	var a composerPredictionAttempts
	first := predictionSource{thread: "t", turn: "turn", run: "run", request: "one"}
	second := first
	second.request = "two"
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	finish, ok := a.begin(ctx, first)
	if !ok {
		t.Fatal("not admitted")
	}
	if _, ok := a.begin(t.Context(), second); ok {
		t.Fatal("concurrent generation")
	}
	cancel()
	done, ok := a.begin(t.Context(), second)
	if !ok {
		t.Fatal("cancel prevented regeneration")
	}
	defer done()
	finish()
	second.request = "three"
	if _, ok := a.begin(t.Context(), second); ok {
		t.Fatal("stale release allowed concurrent generation")
	}
}
