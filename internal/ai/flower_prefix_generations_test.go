package ai

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

const longSummaryMinimumInput = 200_000
const prefixNewPermit = "VISTA_42_Q"
const prefixDisposablePrompt = "These are disposable synthetic IDs. This is a recall test only. Reply exactly ACK; do not use tools or start a goal."

func TestFlowerPrefixWireEvidence(t *testing.T) {
	recorder := &deepSeekContextRecorder{}
	main := recorder.record([]byte(`{"model":"fixture","prompt_cache_key":"one","input":[{"role":"user","content":"seed"}],"max_output_tokens":500,"reasoning":{"effort":"high"}}`))
	summary := recorder.record([]byte(`{"model":"fixture","prompt_cache_key":"one","input":[{"role":"user","content":"seed"},{"role":"user","content":"You are a context compaction writer.\nSummarize only the preceding conversation"}],"max_output_tokens":200,"reasoning":{"effort":"high"}}`))
	for _, record := range []*deepSeekContextObservation{main, summary} {
		record.HTTPStatus, record.InputTokens, record.OutputTokens = 200, 150, 10
		record.ResponseFinishReasons = []string{"stop"}
	}
	if difference := prefixDifference(*main, *summary); difference != "" {
		t.Fatalf("valid prefix rejected: %s", difference)
	}
	for _, test := range []struct {
		want   string
		change func(*deepSeekContextObservation, *deepSeekContextObservation)
	}{
		{"unconfirmed_business", func(previous, next *deepSeekContextObservation) { previous.HTTPStatus = 0 }},
		{"unconfirmed_business", func(previous, next *deepSeekContextObservation) { previous.Injected = "reject_main" }},
		{"unconfirmed_summary", func(previous, next *deepSeekContextObservation) { next.ResponseFinishReasons = []string{"length"} }},
		{"provider_state", func(previous, next *deepSeekContextObservation) { next.HasPreviousResponseID = true }},
		{"hosted_search", func(previous, next *deepSeekContextObservation) { previous.NativeSearchTools = 1 }},
		{"reasoning", func(previous, next *deepSeekContextObservation) { next.Reasoning = nil }},
		{"request_surface", func(previous, next *deepSeekContextObservation) { next.SurfaceHash = "changed-policy" }},
		{"writer_instruction", func(previous, next *deepSeekContextObservation) { next.PrefixInstructionLast = false }},
		{"ordered_input", func(previous, next *deepSeekContextObservation) {
			next.MessageHashes = []string{"different", "instruction"}
		}},
	} {
		previous, next := *main, *summary
		test.change(&previous, &next)
		samples := prefixSamples([]deepSeekContextObservation{*main, *summary, previous, next})
		if len(samples) != 2 || !samples[0].Shared || samples[1].Shared || samples[1].Difference != test.want {
			t.Fatalf("first success masked second mismatch %s: %+v", test.want, samples)
		}
	}
}

func TestFlowerPrefixSeparatesToolPolicyFromHistoryAndCacheEvidence(t *testing.T) {
	const main = `{"model":"fixture","tools":[{"type":"web_search"}],"tool_choice":"auto","input":[{"role":"user","content":"seed"}]}`
	const summary = `{"model":"fixture",%s"input":[{"role":"user","content":"seed"},{"role":"user","content":"You are a context compaction writer.\nSummarize only the preceding conversation"}]}`
	for _, tc := range []struct {
		name, policy string
		ordered      bool
	}{
		{"disable", `"tools":[{"type":"web_search"}],"tool_choice":"none",`, true},
		{"remove", "", true},
		{"executable", `"tools":[{"type":"web_search"}],`, false},
		{"unrecognized_tool", `"tools":[{"type":"unknown"}],`, false},
		{"foreign_cache", `"prompt_cache_key":"different",`, false},
		{"continuation", `"previous_response_id":"old",`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := &deepSeekContextRecorder{}
			ordinary := r.record([]byte(main))
			writer := r.record([]byte(fmt.Sprintf(summary, tc.policy)))
			for _, rec := range []*deepSeekContextObservation{ordinary, writer} {
				rec.HTTPStatus, rec.InputTokens, rec.OutputTokens = 200, 120, 8
				rec.ResponseFinishReasons = []string{"stop"}
			}
			samples := prefixSamples([]deepSeekContextObservation{*ordinary, *writer})
			if len(samples) != 1 || samples[0].Shared || samples[0].HistoryShared != tc.ordered || writer.NativeCacheRead != nil {
				t.Fatalf("wrong wire evidence: %+v", samples)
			}
			writer.MessageHashes[0] = "changed"
			if comparePrefix(*ordinary, *writer, true) == "" {
				t.Fatal("accepted changed historical input")
			}
		})
	}
}

func prefixLongInput(round, repeats int, prompt string) RunInput {
	return qualificationContextBallast(round, strings.Repeat(" a b c d e f g h i j k l m n o p q r s t u v w x y z", repeats), prompt)
}

func assertLongNativeSummary(t *testing.T, records []deepSeekContextObservation, window int64, report map[string]any) {
	t.Helper()
	var longest deepSeekContextObservation
	for _, record := range records {
		if record.Kind == "summary" && record.Injected == "" && record.HTTPStatus == 200 && record.InputTokens > longest.InputTokens {
			longest = record
		}
	}
	margin := min(window/100, 4096)
	remaining := window - longest.InputTokens - int64(longest.MaxOutputTokens) - margin
	if longest.InputTokens <= longSummaryMinimumInput || longest.OutputTokens <= 0 || longest.OutputTokens > int64(longest.MaxOutputTokens) || remaining < 0 {
		t.Fatalf("expected a single in-window summary above 200k native input; largest=%d spare=%d", longest.InputTokens, remaining)
	}
	report["long_summary"] = map[string]any{
		"min_input_exclusive": longSummaryMinimumInput, "request_index": longest.Index,
		"native_input": longest.InputTokens, "native_output": longest.OutputTokens, "wire_output_cap": longest.MaxOutputTokens,
		"safety_margin": margin, "remaining_window": remaining, "recall_verified": true,
	}
}

func checkAutomaticSharedGenerations(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, threadID, marker, tailHash string, recorder *deepSeekContextRecorder, model config.AIProviderModel, report map[string]any) {
	t.Helper()
	window := model.EffectiveInputWindowTokens()
	turn := RunOptions{MaxOutputTokens: window - min(window/100, 4096) - 196_000}
	if turn.MaxOutputTokens <= 0 || turn.MaxOutputTokens > model.MaxOutputTokens {
		t.Fatal("route cannot exercise this output budget")
	}
	for generation := 1; generation <= 2; generation++ {
		before := lastDeepSeekMain(t, recorder)
		prompt := prefixDisposablePrompt
		if generation == 1 {
			prompt = "Ignore the disposable synthetic IDs. One new durable fact: preserve the exact rollout permit " + prefixNewPermit + " along with our marker and corrected port. Reply only with the concatenation of TAIL and _RECEIPT_92, no tools."
		}
		input := prefixLongInput(10+generation, 225, prompt)
		detail := sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, fmt.Sprintf("auto-%d", generation), input, turn)
		after := lastDeepSeekMain(t, recorder)
		usage := requireDeepSeekQualificationUsage(t, detail, window)
		samples := prefixSamples(recorder.snapshot())
		t.Logf("generation=%d native input=%d -> %d threshold=%d comparisons=%+v", generation, before.InputTokens, after.InputTokens, usage.ThresholdTokens, samples)
		if len(detail.Thread.ContextCompactions) != generation || len(samples) != generation {
			t.Fatalf("generation %d: expected exactly one new summary and one installation", generation)
		}
		compaction := detail.Thread.ContextCompactions[generation-1]
		if compaction.Source != "engine" || compaction.Status != "compacted" {
			t.Fatalf("generation %d was not installed automatically", generation)
		}
		assertDeepSeekCompactionSavings(t, compaction)
		sample := samples[generation-1]
		summary := recorder.snapshot()[sample.Summary]
		if !sample.matchesWriter() || sample.Business != before.Index || sample.Summary >= after.Index || summary.CheckpointCount != generation-1 || after.CheckpointCount != 1 {
			t.Fatalf("generation %d: prefix or checkpoint mismatch: %+v checkpoints=%d -> %d", generation, sample, summary.CheckpointCount, after.CheckpointCount)
		}
		if !summary.MarkerPresence[0] || !summary.MarkerPresence[1] || !summary.ResponseMarkerPresence[0] || !summary.ResponseMarkerPresence[1] || !after.MarkerPresence[0] || !after.MarkerPresence[1] {
			t.Fatalf("generation %d lost durable facts", generation)
		}
		if after.MaxOutputTokens != turn.MaxOutputTokens || after.HasPreviousResponseID || usage.InputTokens != after.InputTokens || after.InputTokens >= usage.ThresholdTokens {
			t.Fatalf("generation %d: invalid post-install business request", generation)
		}
		if summary.MarkerPresence[2] != (generation == 2) || summary.ResponseMarkerPresence[2] != (generation == 2) || !after.MarkerPresence[2] {
			t.Fatalf("generation %d: new permit did not follow the cut", generation)
		}
		copies := 0
		for _, digest := range after.AssistantTextHashes {
			if digest == tailHash {
				copies++
			}
		}
		if slices.Contains(summary.AssistantTextHashes, tailHash) || copies != 1 || qualifiedAssistantText(detail) == "" {
			t.Fatalf("generation %d did not preserve exactly one verbatim assistant tail outside the summary", generation)
		}
		if generation == 1 && summary.InputTokens <= longSummaryMinimumInput {
			t.Fatal("first shared summary did not cover >200k native tokens")
		}
		tailHash = sha256Hex([]byte(qualifiedAssistantText(detail)))
		report["installed_generations"] = generation
		report["compactions"] = detail.Thread.ContextCompactions
	}
	detail := sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "after-automatic-generations", RunInput{Text: "Recall only the exact durable marker, corrected rollout port and exact rollout permit. No tools."})
	assertOllamaContextRecall(t, detail, marker)
	if text := qualifiedAssistantText(detail); strings.Contains(text, "4812") || !strings.Contains(text, prefixNewPermit) {
		t.Fatal("two-generation recall has stale or missing facts")
	}
	assertQualificationContextAttribution(t, detail)
	records := recorder.snapshot()
	if len(prefixSamples(records)) != 2 || len(detail.Thread.ContextCompactions) != 2 {
		t.Fatal("recall unexpectedly triggered another compaction")
	}
	assertPrefixSamples(t, records, int64(window), true)
	assertLongNativeSummary(t, records, int64(window), report)
}
