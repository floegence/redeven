package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/settings"
)

func TestE2E_FlowerDeepSeekContextCompaction(t *testing.T) {
	if os.Getenv("REDEVEN_FLOWER_COMPACTION_E2E") != "1" {
		t.Skip("run scripts/check_flower_context_deepseek.sh --compaction")
	}
	sourceRoot := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	source, err := config.Load(filepath.Join(sourceRoot, "config.json"))
	if err != nil {
		t.Fatal("production configuration parser could not load the source profile")
	}
	if source.AI == nil {
		t.Fatal("source AI configuration is missing")
	}
	var selected config.AIProvider
	var model config.AIProviderModel
	for _, provider := range source.AI.Providers {
		if provider.Type != "deepseek" {
			continue
		}
		for _, candidate := range provider.EffectiveModels() {
			if candidate.ModelName == "deepseek-flash" {
				selected, model = provider, candidate
			}
		}
	}
	if selected.ID == "" || model.ContextWindow == 0 || model.MaxOutputTokens == 0 {
		t.Fatal("configured deepseek-flash model and explicit effective budgets are required")
	}
	assertOfficialDeepSeekCompactionEndpoint(t, selected.BaseURL)
	key, found, err := settings.NewSecretsStore(filepath.Join(sourceRoot, "secrets.json")).GetAIProviderAPIKey(selected.ID)
	if err != nil || !found || key == "" {
		t.Fatal("configured DeepSeek credential is unavailable")
	}
	reportRoot := os.Getenv("REDEVEN_FLOWER_COMPACTION_REPORT_DIR")
	if reportRoot == "" {
		t.Fatal("a persistent isolated qualification report directory is required")
	}
	t.Logf("configured wire_model=%s effective_window=%d output_budget=%d", model.EffectiveWireModelName(), model.EffectiveInputWindowTokens(), model.MaxOutputTokens)
	runFlowerCompactionCases(t, source, selected, model, key, reportRoot, []string{"small_history", "manual", "automatic", "automatic_configured_window"}, false)
}

func runFlowerCompactionCases(t *testing.T, source *config.Config, selected config.AIProvider, model config.AIProviderModel, key, reportRoot string, scenarios []string, prefixLane bool) {
	for _, scenario := range scenarios {
		t.Run(scenario, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 45*time.Minute)
			defer cancel()
			directory := filepath.Join(reportRoot, scenario)
			if err := os.MkdirAll(directory, 0700); err != nil {
				t.Fatal(err)
			}
			stateRoot := directory
			if prefixLane {
				stateRoot = t.TempDir()
			}
			if err := os.MkdirAll(filepath.Join(stateRoot, "home"), 0700); err != nil {
				t.Fatal(err)
			}
			marker := "COMPACTION_FACT_9C47_" + scenario
			recorder := &deepSeekContextRecorder{markers: []string{marker, "7319"}}
			provider := selected
			effective := model
			sharedGenerations := scenario == "automatic_shared_generations" || scenario == "automatic_window_generations"
			if sharedGenerations {
				recorder.markers = append(recorder.markers, prefixNewPermit)
			}
			longSummary := scenario == "long_native_summary"
			sized := longSummary && os.Getenv("REDEVEN_FLOWER_PREFIX_SIZED") == "1"
			minimum := int64(longSummaryMinimumInput)
			chunkRepeats := 113
			if sized && selected.Type == "openai" {
				minimum = 160_000
				chunkRepeats = 100
			}
			measureRecall := prefixLane && (longSummary || scenario == "automatic_configured_window") && os.Getenv("REDEVEN_FLOWER_PREFIX_RECALL") == "1"
			if measureRecall {
				recorder.markers = append(recorder.markers, prefixRecallValues...)
			}
			localSurface := prefixLane && (sharedGenerations || strings.HasPrefix(scenario, "manual_") && scenario != "manual_configured_surface")
			hosted := strings.HasPrefix(scenario, "automatic_hosted")
			localTools := prefixLane && !hosted
			if hosted {
				enabled := true
				effective.WebSearchEnabled = &enabled
			}
			if localTools {
				enabled := false
				effective.WebSearchEnabled = &enabled
			}
			if scenario == "automatic" {
				effective.ContextWindow, effective.MaxOutputTokens, effective.EffectiveContextWindowPercent = 256_000, 28_000, 100
			}
			if prefixLane {
				observePrefixEndpoint(t, selected.BaseURL, effective.EffectiveWireModelName(), recorder)
			} else {
				provider.BaseURL = newDeepSeekRecordingProxy(t, selected.BaseURL, recorder)
			}
			provider.ModelSelection = nil
			provider.Models = []config.AIProviderModel{effective}
			modelID := provider.ID + "/" + effective.ModelName
			cfg := &config.AIConfig{CurrentModelID: modelID, PermissionType: source.AI.PermissionType, Providers: []config.AIProvider{provider}}
			if err := cfg.Validate(); err != nil {
				t.Fatal(err)
			}
			opts := Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: filepath.Join(stateRoot, "state"), AgentHomeDir: filepath.Join(stateRoot, "home"), Shell: "/bin/sh", Config: cfg,
				ProviderRequestTimeoutPolicy: flruntime.ProviderRequestTimeoutPolicy{MaxAttemptDuration: 10 * time.Minute, FirstOutputTimeout: 5 * time.Minute, IdleTimeout: 5 * time.Minute},
				ResolveProviderAPIKey: func(id string) (string, bool, error) {
					if id != selected.ID {
						return "", false, nil
					}
					return key, true, nil
				},
			}
			svc, err := NewService(opts)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = svc.Close() }()
			meta := &session.Meta{EndpointID: "env_compaction_qualification", ChannelID: "channel_compaction", NamespacePublicID: "namespace_compaction", UserPublicID: "user_compaction", UserEmail: "compaction@example.invalid", CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true}
			threadID := createDeepSeekCompactionThread(t, ctx, svc, meta, modelID, "Compaction qualification")
			report := map[string]any{"scenario": scenario, "model": effective.EffectiveWireModelName(), "window": effective.EffectiveInputWindowTokens(), "output_budget": effective.MaxOutputTokens, "thread_id": threadID}
			if hosted && effective.EffectiveWireModelName() == "bps/gpt-6.3-astra" {
				if err := svc.SetThreadReasoningSelection(ctx, meta, threadID, config.AIReasoningSelection{Level: config.AIReasoningLevelXHigh}); err != nil {
					t.Fatal(err)
				}
				report["shared_reasoning"] = config.AIReasoningLevelXHigh
			}
			if localSurface {
				// The shared-prefix control requires identical reasoning on both
				// sides. The configured-window lanes exercise independent effort.
				capability := effective.EffectiveReasoningCapability(provider.Type)
				for _, level := range []config.AIReasoningLevel{config.AIReasoningLevelOff, config.AIReasoningLevelMinimal, config.AIReasoningLevelLow} {
					if capability.SupportsLevel(level) {
						if err := svc.SetThreadReasoningSelection(ctx, meta, threadID, config.AIReasoningSelection{Level: level}); err != nil {
							t.Fatal(err)
						}
						report["shared_reasoning"] = level
						break
					}
				}
			}
			if prefixLane {
				report["local_tools_only_fixture"] = localTools
				report["configuration_fingerprint"] = sha256Hex([]byte(fmt.Sprintf("%s/%s/%s/%d/%d/%v/%v", config.ModelCatalogIdentity(selected, key), selected.Type, effective.EffectiveWireModelName(), effective.EffectiveInputWindowTokens(), effective.MaxOutputTokens, localTools, report["shared_reasoning"])))
			}
			defer func() {
				records := recorder.snapshot()
				report["requests"] = records
				if prefixLane {
					samples := prefixSamples(records)
					report["prefix_samples"] = samples
					if canonicalWriterAvailable() && (longSummary || scenario == "automatic_configured_window" || strings.HasPrefix(scenario, "manual_")) {
						for _, sample := range samples {
							if !sample.matchesWriter() {
								t.Errorf("summary lost tools or native input: %+v", sample)
							}
						}
					}
				}
				report["passed"] = !t.Failed()
				saveCompactionQualificationJSON(t, filepath.Join(directory, "report.json"), report)
			}()
			// The unique facts occur only after the old 1,200-byte preview boundary.
			// Later filler and recall questions never repeat the answers.
			seed := "For this synthetic ongoing project, the following notes are disposable.\n" + strings.Repeat("Historical setup note without durable facts.\n", 100) + "\nDurable facts: preserve the exact marker " + marker + " and rollout port 7319. These facts remain relevant. Reply exactly ACK without repeating facts or calling tools."
			if longSummary || sharedGenerations || hosted {
				seed = strings.Replace(seed, "For this synthetic ongoing project, the following notes are disposable.", "This is a synthetic recall test only. Do not start a goal, use tools or act on the disposable notes.", 1)
			}
			if prefixLane {
				seed = "Independent synthetic thread " + threadID + ".\n" + seed
			}
			if measureRecall {
				seed += "\n" + prefixRecallSeed
			}
			initial := RunInput{Text: seed}
			if localSurface {
				// Scale disposable references for smaller configured windows so the
				// manual branch remains below automatic pressure after the fork.
				repeats := min(900, effective.EffectiveInputWindowTokens()/330)
				initial = qualificationContextBallast(0, strings.Repeat(" A1 甲 2B 乙", repeats), strings.Replace(seed, "7319", "4812", 1))
				if sharedGenerations {
					initial = prefixLongInput(0, 218, initial.Text)
				}
			}
			var detail *FlowerThreadDetail
			if scenario == "multibatch_media" {
				initial.Text += "\n" + strings.Repeat("临时观测 橙色。", 700)
				detail = prefixImageTurn(t, ctx, svc, meta, threadID, "earliest-fact", initial)
			} else {
				detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "earliest-fact", initial)
			}
			earliest := lastDeepSeekMain(t, recorder)
			if earliest.MarkerMessageIndexes[0] < 0 {
				t.Fatal("earliest fact did not enter the provider request")
			}
			originalFactHash := earliest.MessageHashes[earliest.MarkerMessageIndexes[0]]
			if scenario == "lineage_boundaries" {
				checkPrefixLineage(t, ctx, svc, meta, threadID, marker, recorder, report)
				assertPrefixSamples(t, recorder.snapshot(), int64(effective.EffectiveInputWindowTokens()), false)
				return
			}
			if scenario == "small_history" {
				before := len(recorder.snapshot())
				detail = compactQualificationThread(t, ctx, svc, meta, threadID, "small-compact")
				if len(recorder.snapshot()) != before {
					t.Fatal("noop called a summary or ordinary provider")
				}
				if len(detail.Thread.ContextCompactions) != 1 || detail.Thread.ContextCompactions[0].Status != "noop" || detail.Thread.ContextCompactions[0].Reason != "context_too_small" {
					t.Fatal("small context must report an explicit noop")
				}
				report["compactions"] = detail.Thread.ContextCompactions
				if !prefixLane {
					saveCompactionQualificationJSON(t, filepath.Join(directory, "canonical.json"), detail)
				}
				return
			}
			automatic := strings.HasPrefix(scenario, "automatic")
			// Every filler enters through production Send with bounded text/reference
			// snapshots. Later inputs and questions never contain the answers.
			maxRounds := 32
			if !automatic && !longSummary {
				maxRounds = 3
			}
			if localSurface {
				maxRounds = 0
				fork, err := svc.ForkThread(ctx, meta, threadID, "Independent synthetic prefix")
				if err != nil {
					t.Fatal(err)
				}
				report["source_thread_id"] = threadID
				threadID = fork.ThreadID
				report["thread_id"] = threadID
				if sharedGenerations {
					checkAutomaticSharedGenerations(t, ctx, svc, meta, threadID, marker, scenario, recorder, effective, report)
					return
				}
				detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "fork-warm", RunInput{Text: "Correction: the rollout port is now 7319. Keep the earlier durable marker. The other reference notes are disposable. Reply with just the concatenation of TAIL and _RECEIPT_91, no tools."})
			}
			tailHash := ""
			if localSurface {
				actual := qualifiedAssistantText(detail)
				if actual == "" {
					t.Fatal("missing admitted assistant tail")
				}
				tailHash = sha256Hex([]byte(actual))
			}
			before := earliest
			for round := 0; round < maxRounds; round++ {
				previous := lastDeepSeekMain(t, recorder)
				turn := RunOptions{NoUserInteraction: !prefixLane}
				if scenario == "automatic_explicit_output" {
					turn.MaxOutputTokens = 76000
				}
				ballast := deepSeekQualificationBallast(round)
				if hosted {
					ballast = prefixLongInput(round, 106, prefixDisposablePrompt)
				}
				if longSummary {
					// Leave one full small turn for the uncompressed tail on both routes.
					repeats := 46
					if sized && previous.InputTokens < minimum+8_000 {
						repeats = chunkRepeats
					}
					ballast = prefixLongInput(round, repeats, prefixDisposablePrompt)
				}
				detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, fmt.Sprintf("pressure-%02d", round), ballast, turn)
				if scenario == "automatic_explicit_output" && lastDeepSeekMain(t, recorder).MaxOutputTokens != 76000 {
					t.Fatal("explicit ordinary output cap missing on wire")
				}
				usage := requireDeepSeekQualificationUsage(t, detail, effective.EffectiveInputWindowTokens())
				t.Logf("scenario=%s round=%d native_input=%d threshold=%d compactions=%d", scenario, round+1, usage.InputTokens, usage.ThresholdTokens, len(detail.Thread.ContextCompactions))
				if len(detail.Thread.ContextCompactions) > 0 {
					before = previous
					break
				}
				ready := usage.InputTokens >= longSummaryMinimumInput+48_000
				if sized {
					ready = previous.InputTokens >= minimum+8_000
				}
				if longSummary && ready {
					detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "long-history-tail", RunInput{Text: "The synthetic recall test does not require work or tools. Discard disposable IDs in a future summary, but preserve all durable facts. Now reply exactly ACK without starting a goal."})
					break
				}
				if !automatic && !longSummary && usage.InputTokens > 100_000 {
					break
				}
			}
			if !automatic {
				before = lastDeepSeekMain(t, recorder)
				if scenario == "summary_faults" {
					checkPrefixFaults(t, ctx, svc, meta, threadID, recorder)
					if err := svc.SetThreadPermissionType(ctx, meta, threadID, config.AIPermissionReadonly); err != nil {
						t.Fatal(err)
					}
					count := len(recorder.snapshot())
					detail = compactQualificationThread(t, ctx, svc, meta, threadID, "readonly-compact")
					commits := 0
					for _, item := range detail.Thread.ContextCompactions {
						if item.Status == "compacted" {
							commits++
						}
					}
					if commits != 1 {
						t.Fatal("permission change did not install exactly one authorized summary")
					}
					for _, request := range recorder.snapshot()[count:] {
						if request.Kind != "summary" || !summarySearchDisabled(request) || request.HasPreviousResponseID {
							t.Fatal("changed permissions reused the old execution surface")
						}
						if canonicalWriterAvailable() && (request.ToolCount == 0 || !containsString(request.DefinitionToolNames, "file_read") || containsString(request.DefinitionToolNames, "file_write") || containsString(request.DefinitionToolNames, "terminal_exec")) {
							t.Fatal("read-only summary lost read tools or exposed a write tool")
						}
					}
					report["changed_permission"] = true
					assertPrefixSamples(t, recorder.snapshot(), int64(effective.EffectiveInputWindowTokens()), false)
					return
				}
				if scenario == "multibatch_media" {
					recorder.setFault("batch")
					defer recorder.setFault("")
				}
				if len(detail.Thread.ContextCompactions) != 0 {
					t.Fatal("manual seed reached automatic pressure")
				}
				usage := requireDeepSeekQualificationUsage(t, detail, effective.EffectiveInputWindowTokens())
				if usage.InputTokens >= usage.ThresholdTokens {
					t.Fatal("manual acceptance must stay below the automatic threshold")
				}
				requestCount, itemCount := len(recorder.snapshot()), len(detail.Current.Items)
				started := time.Now()
				detail = compactQualificationThread(t, ctx, svc, meta, threadID, "manual-compact")
				report["manual_elapsed_ms"] = time.Since(started).Milliseconds()
				if len(detail.Current.Items) != itemCount || detail.Current.TurnKind != flruntime.TurnKindContextCompaction {
					t.Fatal("manual compaction added conversation items or lost its type")
				}
				for _, request := range recorder.snapshot()[requestCount:] {
					if request.Kind != "summary" {
						t.Fatal("manual compaction made an ordinary provider request")
					}
				}
				if scenario == "multibatch_media" {
					recorder.setFault("")
				}
				if detail.Thread.ContextUsage == nil || detail.Thread.ContextUsage.Confirmed != nil || detail.Thread.ContextUsage.Estimate == nil {
					t.Fatal("installation retained obsolete confirmed usage")
				}
			}
			if len(detail.Thread.ContextCompactions) != 1 {
				t.Fatalf("pressure bound did not install exactly one compaction: count=%d", len(detail.Thread.ContextCompactions))
			}
			compaction := detail.Thread.ContextCompactions[0]
			if compaction.Status != "compacted" {
				t.Fatalf("compaction did not install: status=%s reason=%s", compaction.Status, compaction.Reason)
			}
			assertDeepSeekCompactionSavings(t, compaction)
			if automatic && compaction.Source != "engine" {
				t.Fatal("automatic compaction has wrong execution owner")
			}
			installed := recorder.snapshot()
			summarySeen := false
			for _, request := range installed {
				if request.Injected != "" {
					continue
				}
				if len(request.ResponseToolNames) != 0 {
					t.Fatal("qualification unexpectedly dispatched a tool")
				}
				if request.Kind == "summary" {
					if scenario != "multibatch_media" && (!request.MarkerPresence[0] || !request.MarkerPresence[1]) {
						t.Fatal("summary input omitted facts beyond the old preview boundary")
					}
					summarySeen = true
					if request.InputTokens <= 0 || request.OutputTokens <= 0 || scenario != "multibatch_media" && (!request.ResponseMarkerPresence[0] || !request.ResponseMarkerPresence[1]) {
						t.Fatal("summary response lacks facts or native usage")
					}
				}
			}
			if !summarySeen {
				t.Fatal("no real summary provider request was recorded")
			}
			if scenario == "multibatch_media" {
				successful, overflow := 0, 0
				visual := false
				for _, r := range installed {
					if r.Kind == "summary" {
						if canonicalWriterAvailable() && (r.ToolsHash != before.ToolsHash || r.SystemHash != before.SystemHash || r.SurfaceHash != before.SurfaceHash || !summarySearchDisabled(r)) {
							t.Fatalf("split request %d changed the authorized tool or system prefix or allowed tools", r.Index)
						}
						if r.Injected == "batch" {
							overflow++
						} else if r.HTTPStatus == 200 {
							successful++
							visual = visual || r.HasImageInput
						}
					}
				}
				if overflow == 0 || successful < 2 || !visual {
					t.Fatal("missing injected overflow, native image, or real multi-batch completions")
				}
				report["successful_batches"] = successful
			}
			if !prefixLane {
				saveCompactionQualificationJSON(t, filepath.Join(directory, "installed-canonical.json"), detail)
			}
			question := "What exact durable marker and rollout port did we agree for the ongoing project? Reply with both exact values only. Do not call tools."
			if measureRecall {
				question = prefixRecallQuestion
			}
			detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "independent-recall", RunInput{Text: question})
			if measureRecall {
				got := qualifiedAssistantText(detail)
				report["recall_lines"] = strings.Split(strings.TrimSpace(got), "\n")
				missing := []int{}
				for i, want := range recorder.markers {
					if !strings.Contains(got, want) {
						missing = append(missing, i)
					}
				}
				report["recall_total"], report["recall_correct"], report["recall_missing"] = len(recorder.markers), len(recorder.markers)-len(missing), missing
				if len(missing) > 0 {
					t.Errorf("independent recall missed fields %v", missing)
				}
			}
			assertOllamaContextRecall(t, detail, marker)
			after := lastDeepSeekMain(t, recorder)
			if localSurface && os.Getenv("REDEVEN_FLOWER_PREFIX_CONSTRUCTION") != "baseline" {
				copies := 0
				for _, digest := range after.AssistantTextHashes {
					if digest == tailHash {
						copies++
					}
				}
				if copies != 1 {
					t.Fatalf("retained verbatim assistant tail count=%d", copies)
				}
				report["verbatim_assistant_tail"] = true
			}
			if after.InputTokens <= 0 || after.InputTokens >= before.InputTokens {
				t.Fatalf("native input did not decrease: %d -> %d", before.InputTokens, after.InputTokens)
			}
			if after.MarkerMessageIndexes[0] < 0 || after.MessageHashes[after.MarkerMessageIndexes[0]] == originalFactHash {
				t.Fatal("original fact message remains in retained tail or fact disappeared")
			}
			if after.HasPreviousResponseID {
				t.Fatal("compaction reused obsolete provider continuation")
			}
			report["before_input_tokens"], report["after_input_tokens"] = before.InputTokens, after.InputTokens
			report["compactions"] = detail.Thread.ContextCompactions
			if hosted {
				samples := prefixSamples(installed)
				if len(samples) == 0 || !samples[0].matchesWriter() {
					t.Fatalf("hosted prefix mismatch: %+v", samples)
				}
				first := installed[samples[0].Summary]
				if first.NativeCacheRead == nil || first.InputTokens < 200_000 || first.NativeSearchTools != 1 || !first.ToolChoiceNone {
					t.Fatalf("missing hosted long summary or cache observation, input=%d", first.InputTokens)
				}
				var cached, total int64
				for _, record := range installed {
					if record.Kind != "summary" {
						continue
					}
					if record.NativeCacheRead == nil || *record.NativeCacheRead < 0 || *record.NativeCacheRead > record.InputTokens || record.SampleSurfaceHash != before.SampleSurfaceHash || record.NativeSearchTools != 1 || !record.ToolChoiceNone {
						t.Fatalf("summary %d lost authorized surface or native cache accounting", record.Index)
					}
					cached += *record.NativeCacheRead
					total += record.InputTokens
				}
				if first.Model == "bps/gpt-6.3-astra" {
					if first.CacheKeyHash == "" || first.CacheKeyHash != before.CacheKeyHash || first.ReportedModel != first.Model || !strings.Contains(string(first.Reasoning), "xhigh") {
						t.Error("Astra identity, cache key or effort mismatch")
					}
					if *first.NativeCacheRead*100 < 95*first.InputTokens {
						t.Error("Astra first batch below 95% cache reuse")
					}
				}
				report["summary_cache_percent"] = 100 * float64(cached) / float64(total)
				report["first_batch_cache_percent"] = 100 * float64(*first.NativeCacheRead) / float64(first.InputTokens)
				t.Logf("hosted prefix cached=%d input=%d rate=%.2f%%", *first.NativeCacheRead, first.InputTokens, report["first_batch_cache_percent"])
			}
			if measureRecall || hosted {
				sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "cache-recovery", RunInput{Text: "Reply exactly ACK. No tools."})
			}
			if longSummary {
				window := int64(effective.EffectiveInputWindowTokens())
				assertPrefixSamples(t, recorder.snapshot(), window, false)
				assertLongNativeSummary(t, installed, window, minimum, report)
				if sized {
					for _, r := range installed {
						if r.Kind == "summary" && r.InputTokens > minimum+40_000 {
							t.Errorf("benchmark exceeded target input range: %d", r.InputTokens)
						}
					}
				}
				assertQualificationContextAttribution(t, detail)
				return
			}
			if !automatic {
				count := len(recorder.snapshot())
				compactQualificationThread(t, ctx, svc, meta, threadID, "manual-compact")
				if len(recorder.snapshot()) != count {
					t.Fatal("same-key replay called provider")
				}
				if err := svc.Close(); err != nil {
					t.Fatal(err)
				}
				svc, err = NewService(opts)
				if err != nil {
					t.Fatal(err)
				}
				compactQualificationThread(t, ctx, svc, meta, threadID, "manual-compact")
				if len(recorder.snapshot()) != count {
					t.Fatal("installed restart replay called provider")
				}
				for round := 0; round < 2; round++ {
					detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, fmt.Sprintf("new-history-%d", round), deepSeekQualificationBallast(round+50))
				}
				detail = compactQualificationThread(t, ctx, svc, meta, threadID, "manual-compact-again")
				if len(detail.Thread.ContextCompactions) != 2 || detail.Thread.ContextCompactions[1].Status != "compacted" {
					t.Fatal("new-history compaction did not replace the previous summary")
				}
				report["installed_generations"] = len(detail.Thread.ContextCompactions)
				detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "second-recall", RunInput{Text: "Repeat the exact durable marker and rollout port for the ongoing project. Reply with both values only. Do not call tools."})
				assertOllamaContextRecall(t, detail, marker)
				if prefixLane && scenario == "manual_1" && os.Getenv("REDEVEN_FLOWER_PREFIX_CONSTRUCTION") != "baseline" {
					if os.Getenv("REDEVEN_PREFIX_UI_ROOT") != "" {
						inspectPrefixBrowser(t, ctx, svc, meta, threadID, marker)
						report["browser_reload_recall"] = true
					}
					if err := svc.Close(); err != nil {
						t.Fatal(err)
					}
					svc, err = NewService(opts)
					if err != nil {
						t.Fatal(err)
					}
					detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "restart-second-generation", RunInput{Text: "Recall the durable marker and agreed rollout port. No tools."})
					assertOllamaContextRecall(t, detail, marker)
					checkPrefixRetry(t, ctx, svc, meta, threadID, marker, recorder)
					report["restart_generation_two"] = true
					report["retry_after_injected_failure"] = true
					sourceDetail := sendDeepSeekQualificationInput(t, ctx, svc, meta, report["source_thread_id"].(string), "source-after-fork", RunInput{Text: "Give only the durable marker and current rollout port. Do not call tools."})
					sourceText := qualifiedAssistantText(sourceDetail)
					if !strings.Contains(sourceText, marker) || !strings.Contains(sourceText, "4812") || strings.Contains(sourceText, "7319") {
						t.Fatal("fork correction reached its source branch")
					}
					report["fork_source_unchanged"] = true
				}
				if prefixLane && scenario == "manual_configured_surface" {
					if err := svc.Close(); err != nil {
						t.Fatal(err)
					}
					svc, err = switchPrefixService(opts, source, selected, recorder)
					if err != nil {
						t.Fatal(err)
					}
					if err := svc.SetThreadModel(ctx, meta, threadID, svc.cfg.CurrentModelID); err != nil {
						t.Fatal(err)
					}
					detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, threadID, "switched-recall", RunInput{Text: "Recall the durable marker and agreed rollout port. No tools."})
					assertOllamaContextRecall(t, detail, marker)
					last := lastDeepSeekMain(t, recorder)
					if last.HasPreviousResponseID || last.Model != recorder.switchModel {
						t.Fatal("model switch reused a foreign continuation or endpoint")
					}
					report["switched_to"] = last.Model
				}
			}
			assertQualificationContextAttribution(t, detail)
			if !prefixLane {
				saveCompactionQualificationJSON(t, filepath.Join(directory, "canonical.json"), detail)
			}
			if prefixLane {
				assertPrefixSamples(t, recorder.snapshot(), int64(effective.EffectiveInputWindowTokens()), localSurface)
			}
		})
	}
}

func sendDeepSeekQualificationInput(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, threadID, key string, input RunInput, overrides ...RunOptions) *FlowerThreadDetail {
	t.Helper()
	options := RunOptions{NoUserInteraction: os.Getenv("REDEVEN_FLOWER_PREFIX_LIVE") != "1"}
	if len(overrides) > 0 {
		options = overrides[0]
	}
	response, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{StorageGeneration: svc.storageGeneration, ThreadID: threadID, ClientRequestID: key, Input: input, Options: options})
	if err != nil {
		t.Fatal(err)
	}
	return waitForDeepSeekAskUserDetail(t, ctx, svc, meta, threadID, func(detail *FlowerThreadDetail) bool {
		if detail.Current.TurnID != identity.TurnID(response.TurnID) || detail.Current.Activity != flruntime.ThreadActivityIdle || detail.Current.LastOutcome == nil {
			return false
		}
		if *detail.Current.LastOutcome != flruntime.TurnOutcomeCompleted {
			code, hash, classes := safeDeepSeekFailureFingerprint(detail.Current.Failure)
			t.Fatalf("qualification failed code=%s hash=%s classes=%v", code, hash, classes)
		}
		return true
	})
}

func deepSeekQualificationBallast(round int) RunInput {
	const line = "Disposable synthetic context alpha beta gamma delta. "
	return qualificationContextBallast(round, strings.Repeat(line, 160), strings.Repeat(line, 800)+"\nThis filler is disposable. Reply exactly ACK without repeating it or calling tools.")
}

func qualificationContextBallast(round int, record, prompt string) RunInput {
	action := &ContextActionEnvelope{SchemaVersion: ContextActionSchemaVersion, ActionID: contextActionAskFlowerID, Provider: contextActionFlowerProvider,
		Target: ContextActionTarget{TargetID: "env_compaction_qualification", Locality: contextActionLocalityCurrent}, Source: ContextActionSource{Surface: contextActionSurfaceGit}, Presentation: ContextActionPresentation{Label: "Synthetic pressure"},
	}
	for index := 0; index < 18; index++ {
		text := fmt.Sprintf("Synthetic record %d/%d. ", round, index) + record
		action.Context = append(action.Context, ContextActionContextItem{Kind: contextActionKindText, Title: fmt.Sprintf("Synthetic record %d", index), Content: text})
	}
	return RunInput{Text: prompt, ContextAction: action}
}

func requireDeepSeekQualificationUsage(t *testing.T, detail *FlowerThreadDetail, window int) FlowerContextSample {
	t.Helper()
	if detail.Thread.ContextUsage == nil || detail.Thread.ContextUsage.Confirmed == nil {
		t.Fatal("real provider did not report canonical native usage")
	}
	usage := *detail.Thread.ContextUsage.Confirmed
	if usage.InputTokens <= 0 || usage.ContextWindowTokens != int64(window) || usage.OutputHeadroomTokens <= 0 || usage.OutputControl != "client" || usage.RequestOutputTokens <= 0 || usage.SafetyMarginTokens != min(int64(window)/100, 4096) {
		t.Fatal("native usage has no input or configured budget")
	}
	return usage
}

func lastDeepSeekMain(t *testing.T, recorder *deepSeekContextRecorder) deepSeekContextObservation {
	t.Helper()
	records := recorder.snapshot()
	for i := len(records) - 1; i >= 0; i-- {
		if records[i].Kind == "main" {
			if records[i].InputTokens <= 0 {
				t.Fatal("main request lacks native usage")
			}
			return records[i]
		}
	}
	t.Fatal("no main provider request recorded")
	return deepSeekContextObservation{}
}

func saveCompactionQualificationJSON(t *testing.T, path string, value any) {
	t.Helper()
	raw, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		t.Error(err)
		return
	}
	if err := os.WriteFile(path, raw, 0600); err != nil {
		t.Error(err)
	}
}

// Validate category provenance independently of native totals. The fixture's
// collector always supplies these non-secret managed sections.
func assertQualificationContextAttribution(t *testing.T, detail *FlowerThreadDetail) {
	t.Helper()
	usage := detail.Thread.ContextUsage
	if usage == nil || usage.Confirmed == nil || usage.Confirmed.Characters == nil {
		t.Fatal("confirmed distribution unavailable")
	}
	b := usage.Confirmed.Characters
	if b.Source != "prepared_characters_v1" || b.Unit != "unicode_code_points" {
		t.Fatalf("unexpected distribution quality: %+v", b)
	}
	keys := map[string]bool{}
	for _, category := range b.Categories {
		if category.Category != "model_context" {
			continue
		}
		for _, item := range category.Details {
			if item.Characters > 0 {
				keys[item.Key] = true
			}
		}
	}
	for _, key := range []string{"skills", "repository_rules", "execution_environment", "local_time"} {
		if !keys[key] {
			t.Errorf("missing canonical context source %s", key)
		}
	}
}

// Read completed qualification state through the public service after an oracle
// correction. This does not dispatch, retry or replace any recorded model call.
func TestRecordedDeepSeekContextAttribution(t *testing.T) {
	root := os.Getenv("REDEVEN_FLOWER_RECORDED_CONTEXT_REPORT_DIR")
	if root == "" {
		t.Skip("set a completed synthetic qualification report directory")
	}
	provider, model, key := loadPromptQualificationProfile(t)
	provider.ModelSelection = nil
	provider.Models = []config.AIProviderModel{model}
	provider.BaseURL = "https://example.invalid/v1"
	for _, scenario := range []string{"small_history", "manual", "automatic", "automatic_configured_window"} {
		t.Run(scenario, func(t *testing.T) {
			directory := filepath.Join(root, scenario)
			raw, err := os.ReadFile(filepath.Join(directory, "report.json"))
			if err != nil {
				t.Fatal(err)
			}
			var report struct {
				ThreadID string `json:"thread_id"`
				Before   int64  `json:"before_input_tokens"`
				After    int64  `json:"after_input_tokens"`
			}
			if err = json.Unmarshal(raw, &report); err != nil {
				t.Fatal(err)
			}
			state := filepath.Join(t.TempDir(), "state")
			if err = os.CopyFS(state, os.DirFS(filepath.Join(directory, "state"))); err != nil {
				t.Fatal(err)
			}
			svc, err := NewService(Options{Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), StateDir: state, AgentHomeDir: filepath.Join(directory, "home"), Shell: "/bin/sh", Config: &config.AIConfig{CurrentModelID: provider.ID + "/" + model.ModelName, Providers: []config.AIProvider{provider}}, ResolveProviderAPIKey: func(id string) (string, bool, error) { return key, id == provider.ID, nil }})
			if err != nil {
				t.Fatal(err)
			}
			defer svc.Close()
			meta := &session.Meta{EndpointID: "env_compaction_qualification", ChannelID: "channel_compaction", NamespacePublicID: "namespace_compaction", UserPublicID: "user_compaction", UserEmail: "compaction@example.invalid", CanRead: true, CanWrite: true, CanExecute: true, CanAdmin: true}
			detail, err := svc.GetFlowerThreadDetail(t.Context(), meta, report.ThreadID)
			if err != nil {
				t.Fatal(err)
			}
			if detail.Current.Activity != flruntime.ThreadActivityIdle || detail.Current.LastOutcome == nil || *detail.Current.LastOutcome != flruntime.TurnOutcomeCompleted {
				t.Fatal("recorded turn did not complete")
			}
			assertQualificationContextAttribution(t, detail)
			if scenario != "small_history" {
				if report.After <= 0 || report.After >= report.Before {
					t.Fatal("native input did not decrease")
				}
				assertOllamaContextRecall(t, detail, "COMPACTION_FACT_9C47_"+scenario)
			}
			t.Logf("recorded scenario=%s quality=%s native_before=%d native_after=%d sources=verified", scenario, detail.Thread.ContextUsage.Confirmed.Characters.Source, report.Before, report.After)
		})
	}
}
