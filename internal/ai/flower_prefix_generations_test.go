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
	extended := *summary
	extended.MessageHashes = []string{main.MessageHashes[0], "native", summary.MessageHashes[1]}
	if prefixDifference(*main, extended) != "native_output" {
		t.Fatal("accepted an unbound extra item")
	}
	main.NativeOutputHashes = []string{"native"}
	if diff := prefixDifference(*main, extended); diff != "" {
		t.Fatal(diff)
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
		{"tool_choice", func(previous, next *deepSeekContextObservation) { next.ToolChoiceHash = "explicit_auto" }},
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

func TestFlowerPrefixRejectsToolDefinitionDrift(t *testing.T) {
	const first = `{"type":"function","name":"read","strict":true,"parameters":{"type":"object"}}`
	const second = `{"type":"function","name":"list"}`
	const body = `{"model":"fixture","tools":[%s],"input":[{"role":"user","content":"fact"}%s]}`
	const directive = `,{"role":"developer","content":"You are a context compaction writer.\nSummarize only the preceding conversation"}`
	for _, catalog := range []string{
		second + "," + first,
		strings.Replace(first, "true", "false", 1) + "," + second,
		strings.Replace(first, "object", "array", 1) + "," + second,
	} {
		r := &deepSeekContextRecorder{}
		main := r.record([]byte(fmt.Sprintf(body, first+","+second, "")))
		writer := r.record([]byte(fmt.Sprintf(body, catalog, directive)))
		for _, rec := range []*deepSeekContextObservation{main, writer} {
			rec.HTTPStatus, rec.InputTokens, rec.OutputTokens = 200, 150, 10
			rec.ResponseFinishReasons = []string{"stop"}
		}
		if !writer.PrefixInstructionLast || prefixDifference(*main, *writer) != "tools" {
			t.Fatal("tool order, strictness or schema change escaped the prefix check")
		}
	}
}

func TestFlowerPrefixRejectsExecutionAndReasoningDrift(t *testing.T) {
	const main = `{"model":"fixture","tools":[{"type":"web_search"}],"tool_choice":"auto","input":[{"role":"user","content":"seed"}]}`
	const summary = `{"model":"fixture",%s"input":[{"role":"user","content":"seed"},{"role":"user","content":"You are a context compaction writer.\nSummarize only the preceding conversation"}]}`
	for _, tc := range []struct {
		name, policy string
	}{
		{"disable", `"tools":[{"type":"web_search"}],"tool_choice":"none",`},
		{"remove", ""},
		{"replace", `"tools":[{"type":"function","name":"other"}],"tool_choice":"none",`},
		{"short_reasoning", `"tools":[{"type":"web_search"}],"tool_choice":"auto","reasoning":{"effort":"low"},`},
		{"executable", `"tools":[{"type":"web_search"}],`},
		{"unrecognized_tool", `"tools":[{"type":"unknown"}],`},
		{"foreign_cache", `"tools":[{"type":"web_search"}],"tool_choice":"none","prompt_cache_key":"different",`},
		{"continuation", `"previous_response_id":"old",`},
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
			if len(samples) != 1 || samples[0].Shared || samples[0].matchesWriter() != (tc.name == "disable") || samples[0].HistoryShared != (tc.name == "disable") || writer.NativeCacheRead != nil {
				t.Fatalf("wrong wire evidence: %+v", samples)
			}
			writer.MessageHashes[0] = "changed"
			if prefixDifference(*ordinary, *writer) == "" {
				t.Fatal("accepted changed historical input")
			}
		})
	}
}

func prefixLongInput(round, repeats int, prompt string) RunInput {
	return qualificationContextBallast(round, strings.Repeat(" a b c d e f g h i j k l m n o p q r s t u v w x y z", repeats), prompt)
}

func assertLongNativeSummary(t *testing.T, records []deepSeekContextObservation, window, minimum int64, report map[string]any) {
	t.Helper()
	var longest deepSeekContextObservation
	for _, record := range records {
		if record.Kind == "summary" && record.Injected == "" && record.HTTPStatus == 200 && record.InputTokens > longest.InputTokens {
			longest = record
		}
	}
	margin := min(window/100, 4096)
	remaining := window - longest.InputTokens - int64(longest.MaxOutputTokens) - margin
	if longest.InputTokens <= minimum || longest.OutputTokens <= 0 || longest.OutputTokens > int64(longest.MaxOutputTokens) || remaining < 0 {
		t.Fatalf("expected a single in-window summary above %d native tokens; largest=%d spare=%d", minimum, longest.InputTokens, remaining)
	}
	report["long_summary"] = map[string]any{
		"min_input_exclusive": minimum, "request_index": longest.Index,
		"native_input": longest.InputTokens, "native_output": longest.OutputTokens, "wire_output_cap": longest.MaxOutputTokens,
		"safety_margin": margin, "remaining_window": remaining, "recall_verified": true,
	}
}

func checkAutomaticSharedGenerations(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, threadID, marker, scenario string, recorder *deepSeekContextRecorder, model config.AIProviderModel, report map[string]any) {
	t.Helper()
	window := model.EffectiveInputWindowTokens()
	// Keep the >200k gate strict. The separate window probe allows room for
	// the conservative tokenizer margin on smaller compatible routes.
	minimum, repeats := longSummaryMinimumInput, 62
	if scenario == "automatic_window_generations" {
		minimum, repeats = 180_000, 16
	}
	turn := RunOptions{MaxOutputTokens: window - min(window/100, 4096) - (minimum - 4_000)}
	if turn.MaxOutputTokens <= 0 || turn.MaxOutputTokens > model.MaxOutputTokens {
		t.Fatal("route cannot exercise this output budget")
	}
	for generation := 1; generation <= 2; generation++ {
		// Build up measured history in the fork before each short trigger.
		// The correction and permit belong to the head, the receipt to the tail.
		round := generation * 10
		setup := prefixDisposablePrompt
		receipt := "_RECEIPT_91"
		if generation == 1 {
			setup = "Correction: the rollout port is now 7319. Keep the earlier durable marker. " + setup
		} else {
			receipt = "_RECEIPT_93"
			sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "extend-history", prefixLongInput(round, 212, setup))
		}
		sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, fmt.Sprintf("extend-%d", generation), prefixLongInput(round+1, 75, setup))
		sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, fmt.Sprintf("meter-%d", generation), prefixLongInput(round+2, 70, prefixDisposablePrompt))
		tailPrompt := "Ignore the disposable synthetic IDs. Reply only with the concatenation of TAIL and " + receipt + ", no tools."
		warm := sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, fmt.Sprintf("warm-%d", generation), prefixLongInput(round+3, repeats, tailPrompt))
		if len(warm.Thread.ContextCompactions) != generation-1 || qualifiedAssistantText(warm) == "" {
			t.Fatalf("expected a warm assistant tail before automatic cut %d", generation)
		}
		tailHash := sha256Hex([]byte(qualifiedAssistantText(warm)))
		before := lastDeepSeekMain(t, recorder)
		prompt := prefixDisposablePrompt
		if generation == 1 {
			prompt = "Ignore the disposable synthetic IDs. One new durable fact: preserve the exact rollout permit " + prefixNewPermit + " along with our marker and corrected port. Reply only with the concatenation of TAIL and _RECEIPT_92, no tools."
		}
		// Keep the pending input inside the recent-tail budget. A large
		// pending message alone can legitimately push the assistant into
		// the summarized head, invalidating the verbatim tail check.
		input := RunInput{Text: prompt}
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
		if generation == 1 && summary.InputTokens <= int64(minimum) {
			t.Fatalf("first shared summary did not cover >%d native tokens", minimum)
		}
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
	assertLongNativeSummary(t, records, int64(window), int64(minimum), report)
}

// Keep answers out of the follow-up. Score the assistant response after the
// original fact message has been replaced by the installed checkpoint.
const prefixRecallSeed = `Additional durable project facts, keep the exact values for future handoffs:
Project NLK-7P3R requires WCAG-2.2-AA and header Cobalt-Rain-27. The baseline northlake-baseline-7d83.tar uses Parquet. Suite amber-delta-59 failed with receipt LIME-26KQ. Reviewer Yara-418 works in Pacific/Chatham. Drift is 0.37 percent in ui/export/stride-4c7.ts, tracked by NLV-881B. The next command is verify-northlake --suite dusk-73 for milestone Juniper-Q8. The release freeze is FREEZE-94X. The unresolved remote operation is HOLD-8A2. These are synthetic data only. Do not act. Reply only ACK.`

const prefixRecallQuestion = `Using only the agreed facts, list the exact marker, rollout port, project ID, accessibility standard, header, archive filename, format, failing suite, receipt, reviewer, timezone, drift percentage, affected file, issue ID, next command, milestone, release freeze ID and unresolved operation ID. Return only the exact values, one per line. Do not call tools.`

var prefixRecallValues = []string{"NLK-7P3R", "WCAG-2.2-AA", "Cobalt-Rain-27", "northlake-baseline-7d83.tar", "Parquet", "amber-delta-59", "LIME-26KQ", "Yara-418", "Pacific/Chatham", "0.37", "ui/export/stride-4c7.ts", "NLV-881B", "verify-northlake --suite dusk-73", "Juniper-Q8", "FREEZE-94X", "HOLD-8A2"}
