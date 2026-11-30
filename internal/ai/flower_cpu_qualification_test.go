package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/florettest"
	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/runtimeservice"
)

// This explicit qualification fixture is compiled unchanged against each frozen
// product revision. It never synthesizes runtime views or bypasses persistence.
func TestFlowerCPUQualification(t *testing.T) {
	if os.Getenv("REDEVEN_CPU_QUALIFICATION") != "1" {
		t.Skip("explicit runtime and renderer performance qualification")
	}
	state := os.Getenv("REDEVEN_CPU_STATE")
	if state == "" {
		state = t.TempDir()
	}
	if err := os.MkdirAll(state, 0700); err != nil {
		t.Fatal(err)
	}
	if entries, readErr := os.ReadDir(state); readErr != nil {
		t.Fatal(readErr)
	} else if len(entries) != 0 {
		t.Fatal("qualification requires a fresh empty state directory; preserve earlier evidence and choose a new directory")
	}
	var evidenceRoot *os.Root
	if directory := os.Getenv("REDEVEN_CPU_EVIDENCE_DIR"); directory != "" {
		var err error
		evidenceRoot, err = os.OpenRoot(directory)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = evidenceRoot.Close() })
	}
	// Evidence is exported by the local fixture that owns the canonical store.
	// The runner reads these private snapshots instead of persisting HTTP bodies.
	exportEvidence := func(w http.ResponseWriter, name string, value any) bool {
		if evidenceRoot == nil {
			return true
		}
		f, err := evidenceRoot.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err == nil {
			err = json.NewEncoder(f).Encode(value)
			if closeErr := f.Close(); err == nil {
				err = closeErr
			}
		}
		if err != nil {
			http.Error(w, "evidence export failed", 500)
			return false
		}
		return true
	}
	// A fork has a fresh prompt scope. Reusing the seed is necessary when
	// qualifying historical provider-request reads, and each sample must use
	// a fresh fixture so earlier measured work cannot alter its history.
	retainSeedScope := os.Getenv("REDEVEN_CPU_RETAIN_SEED_SCOPE") == "1"
	systemPrompt := "Preserve all evidence."
	if raw := os.Getenv("REDEVEN_CPU_SYSTEM_PROMPT_BYTES"); raw != "" {
		size, e := strconv.Atoi(raw)
		if e != nil || size < len(systemPrompt) || size > 1<<20 {
			t.Fatal("invalid qualification system prompt size")
		}
		systemPrompt += strings.Repeat("x", size-len(systemPrompt))
	}
	toolEvery := 400
	if raw := os.Getenv("REDEVEN_CPU_TOOL_EVERY"); raw != "" {
		value, e := strconv.Atoi(raw)
		if e != nil || value < 40 || value > 10000 {
			t.Fatal("invalid qualification tool cadence")
		}
		toolEvery = value
	}
	var coldHistoryBytes int64
	if raw := os.Getenv("REDEVEN_CPU_COLD_STORE_MIB"); raw != "" {
		mib, err := strconv.Atoi(raw)
		if err != nil || mib < 1 || mib > 10*1024 {
			t.Fatal("cold store target must be 1..10240 MiB")
		}
		coldHistoryBytes = seedQualificationColdStore(t, state, int64(mib)<<20)
	}
	prefix, err := copyQualificationHistoryPrefix(os.Getenv("REDEVEN_CPU_HISTORY_PREFIX"), state)
	if err != nil {
		t.Fatal(err)
	}
	configValue := &config.AIConfig{CurrentModelID: "openai/gpt-5-mini", Providers: []config.AIProvider{{ID: "openai", Type: "openai", Models: []config.AIProviderModel{{ModelName: "gpt-5-mini"}}}}}
	service, err := NewServiceContext(t.Context(), Options{StateDir: state, AgentHomeDir: state, Shell: "/bin/sh", Config: configValue, DeferExecution: true, Logger: slog.New(slog.NewTextHandler(os.Stderr, nil))})
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	mediaPressure := os.Getenv("REDEVEN_CPU_MEDIA_PRESSURE") == "1"
	if mediaPressure {
		service.SetWorkloadAdmission(func(runtimeservice.ManagedWorkload) (func(), error) { return func() {}, nil })
	}
	meta := testSendTurnMeta()
	clockOrigin := time.Now()
	clockMicros := func() int64 { return time.Since(clockOrigin).Microseconds() }
	var produced atomic.Int64
	var ready atomic.Bool
	var running atomic.Bool
	var wireBytes atomic.Int64
	var sseFrames atomic.Int64
	var readConfirmations atomic.Int64
	var bodyRequests atomic.Int64
	var generations atomic.Int64
	var hz atomic.Int64
	hz.Store(40)
	var mode atomic.Value
	mode.Store("mixed")
	var initialBytes atomic.Int64
	var sequence atomic.Int64
	var seededTurns int
	type outputEvidence struct {
		index     int
		nextAt    time.Time
		text      strings.Builder
		reasoning strings.Builder
		timings   map[int]int64
	}
	var evidenceMu sync.Mutex
	evidence := make(map[identity.RunID]*outputEvidence)
	latestRuns := make(map[string]identity.RunID)
	done := make(chan struct{})
	stopFixture := sync.OnceFunc(func() { close(done) })
	t.Cleanup(stopFixture)
	tool := fltools.Define[struct{}](fltools.Definition{Name: "qualification_inspect", ReadOnly: true, InputSchema: fltools.StrictObject(map[string]any{}, nil), Permission: fltools.PermissionSpec{Mode: fltools.PermissionAllow}, Activity: func(fltools.Invocation[any]) (*fltools.ActivityPresentation, error) {
		return &fltools.ActivityPresentation{Label: "Inspect evidence", Renderer: fltools.ActivityRendererTerminal, Payload: fltools.TerminalActivityPayload{Operation: "exec", Command: "inspect", Output: strings.Repeat("Completed inspection. ", 100), Status: "success"}}, nil
	}}, nil, nil, func(context.Context, fltools.Invocation[struct{}]) (fltools.Result, error) {
		return fltools.Result{Text: "Inspection complete."}, nil
	})
	makeAgent := func(gateway flprovider.Gateway) *flruntime.Agent {
		agent, e := flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "qualification", Name: "Qualification"}, SystemPrompt: systemPrompt, Context: flconfig.ContextPolicy{ContextWindowTokens: 10000000}}, gateway, flruntime.WithAgentLoopLimits(flruntime.LoopLimits{DuplicateToolLimit: 10000, NoProgressLimit: 10000, WallTime: time.Hour}), flruntime.WithAgentTools(tool), flruntime.WithAgentEffectAuthorization(floretAllowTestEffect))
		if e != nil {
			t.Fatal(e)
		}
		return agent
	}
	send := func(id string, key string, agent *flruntime.Agent, text string) error {
		var lease string
		var admitted bool
		if mediaPressure && running.Load() {
			var err error
			lease, admitted, err = service.admitAIUserTurn(meta.EndpointID, id, key)
			if err != nil {
				return err
			}
		}
		service.floretEffects.put(identity.ThreadID(id), key, floretEffectRequest{agent: agent, meta: *meta, req: SendUserTurnRequest{Options: RunOptions{PermissionType: "approval_required"}}})
		_, e := service.threadRuntime.Send(t.Context(), flruntime.SendInput{ThreadID: identity.ThreadID(id), RequestKey: flruntime.RequestKey(key), Input: flruntime.UserInput{Text: text}})
		if lease != "" {
			if e != nil {
				service.rejectAIUserTurnLease(lease, admitted)
			} else {
				service.acceptAIUserTurnReceipt(t.Context(), lease, id)
			}
		}
		return e
	}
	rootID := prefix.Thread
	if rootID == "" {
		created, err := service.CreateThread(t.Context(), meta, "CPU qualification", "", "", "")
		if err != nil {
			t.Fatal(err)
		}
		rootID = created.ThreadID
	} else {
		view, err := service.threadRuntime.View(t.Context(), identity.ThreadID(rootID))
		if err != nil {
			t.Fatal(err)
		}
		if err := verifyQualificationHistory(view, prefix.Turns); err != nil {
			t.Fatal(err)
		}
		if err := service.prepareThreadWorkspace(&threadstore.ThreadSettings{ThreadID: rootID}); err != nil {
			t.Fatal(err)
		}
		seededTurns = prefix.Turns
		t.Logf("verified %d existing canonical history turns", seededTurns)
	}
	if err = service.Activate(t.Context()); err != nil {
		t.Fatal(err)
	}
	var ids = []string{rootID}
	childDetail := os.Getenv("REDEVEN_CPU_CHILD_DETAIL") == "1"
	var visitedRoots []string
	if childDetail {
		for index := range 11 {
			root, e := service.CreateThread(t.Context(), meta, fmt.Sprintf("Visited root %d", index), "", "", "")
			if e != nil {
				t.Fatal(e)
			}
			visitedRoots = append(visitedRoots, root.ThreadID)
		}
		visitedRoots = append(visitedRoots, rootID)
	}
	var configureMu sync.Mutex
	summaryReader := service.threadRuntime.(flruntime.ThreadSummaryReader)
	waitIdle := func(id string, requireCompleted bool) error {
		deadline := time.Now().Add(30 * time.Second)
		for time.Now().Before(deadline) {
			s, e := summaryReader.Summary(t.Context(), identity.ThreadID(id))
			if e != nil {
				return e
			}
			if s.Activity == flruntime.ThreadActivityIdle {
				if requireCompleted {
					if s.Failure != nil {
						return fmt.Errorf("turn %s run %s: %s (%s): %s", s.TurnID, s.RunID, s.Failure.Code, s.Failure.Reason, s.Failure.Message)
					}
					if s.LastOutcome == nil || *s.LastOutcome != flruntime.TurnOutcomeCompleted {
						return fmt.Errorf("turn %s run %s: missing completed outcome", s.TurnID, s.RunID)
					}
				}
				return nil
			}
			time.Sleep(time.Millisecond)
		}
		return fmt.Errorf("seed did not finish")
	}
	seed := func(count int) error {
		for i := 0; i < count; i++ {
			serial := int64(seededTurns + 1)
			gateway := florettest.NewScriptedGateway(flprovider.Identity{Provider: "test", Model: "qualification", StateCompatibilityKey: "qualification:v1"}, flprovider.Capabilities{Reasoning: flprovider.ReasoningUnsupported},
				florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventToolCalls, ToolCalls: []flprovider.ToolCall{{ID: fmt.Sprintf("a-%d", serial), Name: "qualification_inspect", Args: "{}"}, {ID: fmt.Sprintf("b-%d", serial), Name: "qualification_inspect", Args: "{}"}}}, {Type: flprovider.EventDone, Reason: "tool_calls"}}},
				florettest.Step{Events: []flprovider.Event{{Type: flprovider.EventDelta, Text: qualificationHistoryResponse(int(serial))}, {Type: flprovider.EventDone, Reason: "stop"}}})
			if e := send(rootID, fmt.Sprintf("seed-%d", serial), makeAgent(gateway), fmt.Sprintf("Historical request %d", serial)); e != nil {
				return e
			}
			if e := waitIdle(rootID, true); e != nil {
				return fmt.Errorf("seed turn %d: %w", serial, e)
			}
			seededTurns++
			if seededTurns%50 == 0 {
				t.Logf("admitted %d synthetic history turns", seededTurns)
			}
		}
		// Validate the complete canonical history once, avoiding quadratic reads
		// after every seed admission. No historical content check is omitted.
		view, e := service.threadRuntime.View(t.Context(), identity.ThreadID(rootID))
		if e != nil {
			return e
		}
		if e := verifyQualificationHistory(view, seededTurns); e != nil {
			return e
		}
		return nil
	}
	historyTurns := 100
	if value, parseErr := strconv.Atoi(os.Getenv("REDEVEN_CPU_HISTORY_TURNS")); parseErr == nil && value > 0 {
		historyTurns = value
	}
	if seededTurns > historyTurns {
		t.Fatalf("prepared %d turns exceed requested %d", seededTurns, historyTurns)
	}
	if err = seed(historyTurns - seededTurns); err != nil {
		t.Fatal(err)
	}
	ready.Store(true)
	if os.Getenv("REDEVEN_CPU_SEED_ONLY") == "1" {
		t.Logf("verified %d successful turns, %d messages, and %d completed Activities", historyTurns, 2*historyTurns, 2*historyTurns)
		return
	}
	gateway := testFloretGatewayFunc(func(ctx context.Context, request flprovider.Request) (<-chan flprovider.Event, error) {
		evidenceMu.Lock()
		latestRuns[string(request.ThreadID)] = request.RunID
		output := evidence[request.RunID]
		if output == nil {
			output = &outputEvidence{timings: make(map[int]int64)}
			evidence[request.RunID] = output
		}
		evidenceMu.Unlock()
		events := make(chan flprovider.Event, 1)
		go func() {
			defer close(events)
			evidenceMu.Lock()
			firstOutput := output.index == 0
			evidenceMu.Unlock()
			if size := initialBytes.Load(); size > 0 && firstOutput {
				prefix := strings.Repeat("x", int(size))
				if mode.Load() == "code" {
					prefix = "```text\n" + prefix
				}
				select {
				case events <- flprovider.Event{Type: flprovider.EventDelta, Text: prefix}:
					evidenceMu.Lock()
					output.text.WriteString(prefix)
					evidenceMu.Unlock()
				case <-ctx.Done():
					return
				}
			}
			interval := time.Second / time.Duration(hz.Load())
			timer := time.NewTimer(interval)
			defer timer.Stop()
			for {
				evidenceMu.Lock()
				if output.nextAt.IsZero() {
					output.nextAt = time.Now().Add(interval)
				}
				deadline := output.nextAt
				evidenceMu.Unlock()
				timer.Reset(max(0, time.Until(deadline)))
				select {
				case <-ctx.Done():
					return
				case <-timer.C:
					if !running.Load() {
						// A final provider response must contain an answer. Empty done
						// responses intentionally trigger the engine's no-output recovery.
						const final = "\nQualification complete."
						select {
						case events <- flprovider.Event{Type: flprovider.EventDelta, Text: final}:
							evidenceMu.Lock()
							output.text.WriteString(final)
							evidenceMu.Unlock()
						case <-ctx.Done():
							return
						}
						select {
						case events <- flprovider.Event{Type: flprovider.EventDone, Reason: "stop"}:
						case <-ctx.Done():
						}
						return
					}
					evidenceMu.Lock()
					// Tool responses share this run's absolute schedule. Starting
					// another provider request must not silently lower its rate.
					output.nextAt = output.nextAt.Add(interval)
					output.index++
					index := output.index
					output.timings[index] = clockMicros()
					evidenceMu.Unlock()
					if mode.Load() == "mixed" && index%toolEvery == 0 {
						select {
						case events <- flprovider.Event{Type: flprovider.EventToolCalls, ToolCalls: []flprovider.ToolCall{{ID: fmt.Sprintf("live-%d", index), Name: "qualification_inspect", Args: "{}"}}}:
						case <-ctx.Done():
							return
						}
						select {
						case events <- flprovider.Event{Type: flprovider.EventDone, Reason: "tool_calls"}:
						case <-ctx.Done():
						}
						produced.Add(1)
						return
					}
					kind := flprovider.EventDelta
					if mode.Load() == "mixed" && index%toolEvery < min(40, toolEvery/10) {
						kind = flprovider.EventReasoning
					}
					value := fmt.Sprintf("word%06d ", index)
					pattern := index % 160
					if mode.Load() != "mixed" {
						pattern = -1
					}
					switch pattern {
					case 20:
						value = "\n\n## Live section\n\n"
					case 40:
						value = "\n\n| Key | Value |\n| --- | --- |\n| CPU | bounded |\n\n"
					case 80:
						value = "\n\n~~~ts\nconst x = 1;\n"
					case 100:
						value = "\n~~~\n\n"
					}
					select {
					case events <- flprovider.Event{Type: kind, Text: value}:
						evidenceMu.Lock()
						if kind == flprovider.EventReasoning {
							output.reasoning.WriteString(value)
						} else {
							output.text.WriteString(value)
						}
						evidenceMu.Unlock()
						produced.Add(1)
					case <-ctx.Done():
						return
					}
				}
			}
		}()
		return events, nil
	})
	mux := http.NewServeMux()
	mux.HandleFunc("/fixture", func(w http.ResponseWriter, r *http.Request) {
		encode := func(w http.ResponseWriter, value any) {
			w.Header().Set("Content-Type", "application/json")
			if e := json.NewEncoder(w).Encode(value); e != nil {
				op := r.URL.Query().Get("op")
				if abandonedQualificationRead(r.Context(), op, e) {
					t.Logf("client disconnected during %s: %v", op, e)
				} else {
					t.Errorf("encode fixture %s: %v", op, e)
				}
			}
		}
		switch r.URL.Query().Get("op") {
		case "clock":
			encode(w, clockMicros())
		case "media_candidates", "media_sweep", "media_remaining":
			if !mediaPressure {
				http.NotFound(w, r)
				return
			}
			directory := filepath.Join(service.toolMedia.directory, "images")
			switch r.URL.Query().Get("op") {
			case "media_candidates":
				if err := os.MkdirAll(directory, 0700); err != nil {
					http.Error(w, err.Error(), 500)
					return
				}
				for index := range 2450 {
					if err := os.WriteFile(filepath.Join(directory, fmt.Sprintf("%064x.png", index)), []byte("synthetic orphan"), 0600); err != nil {
						http.Error(w, err.Error(), 500)
						return
					}
				}
			case "media_sweep":
				service.requestMediaSweep("qualification")
			}
			files, err := os.ReadDir(directory)
			if err != nil {
				http.Error(w, err.Error(), 500)
				return
			}
			encode(w, len(files))
		case "setup":
			value := map[string]any{"threads": ids, "pid": os.Getpid(), "state": state, "ready": ready.Load(), "generation": generations.Load(), "history_turns": historyTurns, "history_messages": 2 * historyTurns, "history_completed_activities": 2 * historyTurns, "history_verified": true, "retained_seed_scope": retainSeedScope, "system_prompt_bytes": len(systemPrompt), "tool_every": toolEvery}
			if prefix.Turns > 0 {
				value["prepared_history_turns"] = prefix.Turns
			}
			if coldHistoryBytes != 0 {
				value["cold_store_bytes"] = coldHistoryBytes
			}
			if !exportEvidence(w, "setup.json", value) {
				return
			}
			if evidenceRoot != nil {
				encode(w, true)
			} else {
				encode(w, value)
			}
		case "list":
			value, e := service.ListThreads(r.Context(), meta, 200, "")
			if e == nil {
				e = service.decoratePluginFlowerReadOutput(r.Context(), meta, value)
			}
			if e != nil {
				http.Error(w, e.Error(), 500)
				return
			}
			encode(w, value)
		case "history", "history_page", "history_release", "history_body", "history_item", "reading_page", "reading_locate", "reading_details":
			var value any
			var err error
			id := r.URL.Query().Get("id")
			switch r.URL.Query().Get("op") {
			case "reading_page":
				var input FlowerNodePageInput
				err = json.NewDecoder(r.Body).Decode(&input)
				if err == nil {
					value, err = service.GetFlowerNodePage(r.Context(), meta, id, input)
				}
			case "reading_locate":
				var input flruntime.ThreadReadingKey
				err = json.NewDecoder(r.Body).Decode(&input)
				if err == nil {
					value, err = service.LocateFlowerNode(r.Context(), meta, id, input)
				}
			case "reading_details":
				var input FlowerNodeDetailsInput
				err = json.NewDecoder(r.Body).Decode(&input)
				if err == nil {
					value, err = service.GetFlowerNodeDetails(r.Context(), meta, id, input)
				}
			case "history":
				var input FlowerHistoryRequest
				err = json.NewDecoder(r.Body).Decode(&input)
				if err == nil {
					value, err = service.GetFlowerThreadHistory(r.Context(), meta, id, input)
					if err == nil {
						err = service.decoratePluginFlowerReadOutput(r.Context(), meta, value)
					}
				}
			case "history_page":
				var input FlowerReadingPageInput
				err = json.NewDecoder(r.Body).Decode(&input)
				if err == nil {
					value, err = service.GetFlowerReadingPage(r.Context(), meta, id, input)
				}

			case "history_release":
				var input FlowerHistoryRelease
				err = json.NewDecoder(r.Body).Decode(&input)
				if err == nil {
					err = service.ReleaseFlowerHistory(r.Context(), meta, id, input)
					value = true
				}
			case "history_body":
				bodyRequests.Add(1)
				var input FlowerHistoryBodyRequest
				err = json.NewDecoder(r.Body).Decode(&input)
				if err == nil {
					value, err = service.GetFlowerHistoryBody(r.Context(), meta, id, input)
					if err != nil {
						failedAt := time.Now().UnixMicro()
						requestErr := r.Context().Err()
						lookup, cancel := context.WithTimeout(t.Context(), time.Second)
						scope, lookupErr := service.flowerHistoryScope(lookup, meta, id)
						var current flruntime.ThreadItemBody
						if lookupErr == nil {
							current, lookupErr = service.threadRuntime.(flruntime.ThreadItemBodyReader).ItemBody(lookup, scope, flruntime.ThreadItemBodyInput{ThreadID: identity.ThreadID(id), ItemID: input.ItemID})
						}
						cancel()
						record, _ := json.Marshal(map[string]any{"at_us": failedAt, "connection": r.RemoteAddr, "request": input, "error": err.Error(), "client_context": fmt.Sprint(requestErr), "observed_body": current, "lookup_error": fmt.Sprint(lookupErr)})
						t.Logf("qualification body evidence %s", record)
					}
				}
			case "history_item":
				var input map[string]string
				err = json.NewDecoder(r.Body).Decode(&input)
				if err == nil {
					value, err = service.GetFlowerHistoryItem(r.Context(), meta, id, input["item_id"])
				}
			}
			if err != nil {
				t.Logf("qualification %s failed: %v", r.URL.Query().Get("op"), err)
				http.Error(w, err.Error(), 500)
				return
			}
			encode(w, value)
		case "detail":
			value, e := service.GetFlowerThreadDetail(r.Context(), meta, r.URL.Query().Get("id"))
			if e == nil {
				e = service.decoratePluginFlowerReadOutput(r.Context(), meta, value)
			}
			if e != nil {
				http.Error(w, e.Error(), 500)
				return
			}
			encode(w, value)
		case "read":
			var input FlowerMarkReadRequest
			if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
				http.Error(w, err.Error(), 400)
				return
			}
			id := r.URL.Query().Get("id")
			out, err := service.MarkFlowerRead(r.Context(), meta, id, input)
			if err != nil {
				http.Error(w, err.Error(), 500)
				return
			}
			readConfirmations.Add(1)
			encode(w, out)
		case "configure":
			configureMu.Lock()
			defer configureMu.Unlock()
			if running.Load() {
				http.Error(w, "stop before configure", 409)
				return
			}
			count, _ := strconv.Atoi(r.URL.Query().Get("threads"))
			if count < 1 || count > 7 {
				http.Error(w, "threads must be 1..7", 400)
				return
			}
			rate, _ := strconv.Atoi(r.URL.Query().Get("hz"))
			if rate < 1 || rate > 200 {
				http.Error(w, "hz must be 1..200", 400)
				return
			}
			hz.Store(int64(rate))
			pattern := r.URL.Query().Get("mode")
			if pattern == "" {
				pattern = "mixed"
			}
			if pattern != "mixed" && pattern != "plain" && pattern != "code" {
				http.Error(w, "invalid workload mode", 400)
				return
			}
			size, _ := strconv.ParseInt(r.URL.Query().Get("initial_bytes"), 10, 64)
			if size < 0 || size > 1<<20 {
				http.Error(w, "initial bytes must be 0..1MiB", 400)
				return
			}
			mode.Store(pattern)
			initialBytes.Store(size)
			if retainSeedScope {
				if count != 1 || childDetail || generations.Load() != 0 {
					http.Error(w, "retained-scope qualification requires one root and a fresh fixture per sample", 400)
					return
				}
				ids = []string{rootID, rootID}
				encode(w, map[string]any{"threads": ids[1:], "hz": rate, "mode": pattern, "initial_bytes": size, "parent_thread": rootID, "child_detail": false})
				return
			}
			// Each measurement forks the untouched seed. Prior live output must not
			// change history size between alternating baseline/candidate rounds.
			for _, id := range ids[1:] {
				if e := service.DeleteThread(r.Context(), meta, id, false); e != nil {
					http.Error(w, e.Error(), 500)
					return
				}
			}
			ids = ids[:1]
			evidenceMu.Lock()
			clear(evidence)
			clear(latestRuns)
			evidenceMu.Unlock()
			for len(ids) <= count {
				var childID string
				var e error
				if childDetail {
					seedView, readErr := service.threadRuntime.View(r.Context(), identity.ThreadID(rootID))
					if readErr != nil {
						http.Error(w, readErr.Error(), 500)
						return
					}
					child, forkErr := service.threadRuntime.Fork(r.Context(), flruntime.ForkThreadInput{
						SourceThreadID: identity.ThreadID(rootID), ParentThreadID: identity.ThreadID(rootID), ParentTurnID: seedView.Turns[len(seedView.Turns)-1].TurnID,
						TaskName: "Inspect retained work", TaskDescription: "Verify canonical child detail under load.", HostProfileRef: "flower",
						ForkMode: subagentContextModeFullHistory, RequestKey: flruntime.RequestKey(fmt.Sprintf("cpu-child-%d", sequence.Add(1))),
					})
					e = forkErr
					childID = child.ThreadID.String()
					if e == nil {
						e = service.ensureChildThreadSettings(r.Context(), &run{threadID: rootID, endpointID: meta.EndpointID, permissionType: FlowerPermissionApprovalRequired}, childID, rootID)
					}
				} else {
					fork, forkErr := service.ForkThread(r.Context(), meta, rootID, fmt.Sprintf("CPU qualification %d", len(ids)))
					e = forkErr
					if e == nil {
						childID = fork.ThreadID
					}
				}
				if e != nil {
					http.Error(w, e.Error(), 500)
					return
				}
				ids = append(ids, childID)
			}
			value := map[string]any{"threads": ids[1 : count+1], "hz": rate, "mode": pattern, "initial_bytes": size, "parent_thread": rootID, "visited_roots": visitedRoots, "child_detail": childDetail}
			if !exportEvidence(w, "configured.json", value) {
				return
			}
			if evidenceRoot != nil {
				encode(w, true)
			} else {
				encode(w, value)
			}
		case "subagent_detail":
			var value *FlowerSubagentDetailResponse
			var e error
			if r.Method == http.MethodPost {
				var input FlowerHistoryRequest
				e = json.NewDecoder(r.Body).Decode(&input)
				if e == nil {
					value, e = service.GetFlowerSubagentHistory(r.Context(), meta, rootID, r.URL.Query().Get("id"), input)
				}
			} else {
				value, e = service.GetFlowerSubagentDetail(r.Context(), meta, rootID, r.URL.Query().Get("id"))
			}
			if e != nil {
				http.Error(w, e.Error(), 500)
				return
			}
			encode(w, map[string]any{"detail": value})
		case "start":
			configureMu.Lock()
			defer configureMu.Unlock()
			if running.Swap(true) {
				http.Error(w, "already generating", 409)
				return
			}
			count, _ := strconv.Atoi(r.URL.Query().Get("threads"))
			if count < 1 || count >= len(ids) {
				running.Store(false)
				http.Error(w, "configure first", 400)
				return
			}
			generation := generations.Add(1)
			produced.Store(0)
			for _, id := range ids[1 : count+1] {
				if e := send(id, fmt.Sprintf("live-%d-%s", generation, id), makeAgent(gateway), "Generate complete live Markdown evidence."); e != nil {
					http.Error(w, e.Error(), 500)
					return
				}
			}
			encode(w, true)
		case "stop":
			running.Store(false)
			for _, id := range ids {
				if e := waitIdle(id, false); e != nil {
					http.Error(w, e.Error(), 500)
					return
				}
			}
			encode(w, true)
		case "cancel":
			value, e := service.StopThread(r.Context(), meta, r.URL.Query().Get("id"))
			if e != nil {
				http.Error(w, e.Error(), 500)
				return
			}
			encode(w, value)
		case "stats":
			if r.URL.Query().Get("gc") == "1" {
				runtime.GC()
			}
			var memory runtime.MemStats
			runtime.ReadMemStats(&memory)
			service.mu.Lock()
			subscribers, queued := len(service.flowerLiveSubscribers), service.flowerLiveQueuedBytes
			subscriptionStates := make([]map[string]any, 0, subscribers)
			for _, subscriber := range service.flowerLiveSubscribers {
				subscriptionStates = append(subscriptionStates, map[string]any{"id": subscriber.id, "cancelled": subscriber.observerContext.Err() != nil, "initializing": subscriber.initializing, "reading": subscriber.baselineReading})
			}
			service.mu.Unlock()
			evidenceMu.Lock()
			threadUpdates := make(map[string]int, len(latestRuns))
			for id, run := range latestRuns {
				threadUpdates[id] = evidence[run].index
			}
			evidenceMu.Unlock()
			encode(w, map[string]any{"produced": produced.Load(), "body_requests": bodyRequests.Load(), "read_confirmations": readConfirmations.Load(), "thread_updates": threadUpdates, "wire_bytes": wireBytes.Load(), "sse_frames": sseFrames.Load(), "live_metrics": service.FlowerLiveMetrics(), "goroutines": runtime.NumGoroutine(), "heap_bytes": memory.HeapAlloc, "alloc_bytes": memory.TotalAlloc, "subscribers": subscribers, "subscription_states": subscriptionStates, "queued_bytes": queued})
		case "grow_history":
			configureMu.Lock()
			defer configureMu.Unlock()
			count, e := strconv.Atoi(r.URL.Query().Get("turns"))
			if e != nil || count < historyTurns || count > 1000 || running.Load() {
				http.Error(w, "history must grow while idle to at most 1000 turns", 400)
				return
			}
			if e = seed(count - historyTurns); e != nil {
				http.Error(w, e.Error(), 500)
				return
			}
			historyTurns = count
			encode(w, true)
		case "evidence":
			id := r.URL.Query().Get("id")
			if id == "" && evidenceRoot != nil && len(ids) == 2 {
				id = ids[1]
			}
			current, e := service.threadRuntime.View(r.Context(), identity.ThreadID(id))
			if e != nil {
				http.Error(w, e.Error(), 500)
				return
			}
			evidenceMu.Lock()
			defer evidenceMu.Unlock()
			runID := latestRuns[string(current.ThreadID)]
			output := evidence[runID]
			if output == nil {
				http.Error(w, "no generated output", 409)
				return
			}
			var prose, reasoning strings.Builder
			var values []flruntime.ThreadItem
			for _, item := range current.Items {
				if item.RunID != runID {
					continue
				}
				values = append(values, item)
				if item.Kind == flruntime.ThreadItemAssistant {
					prose.WriteString(item.Text)
				}
				if item.Kind == flruntime.ThreadItemThinking {
					reasoning.WriteString(item.Text)
				}
			}
			value := map[string]any{"items": values, "run_id": runID, "text": output.text.String(), "reasoning": output.reasoning.String(), "exact_text": prose.String() == output.text.String(), "exact_reasoning": reasoning.String() == output.reasoning.String(), "updates": output.index, "timings": output.timings, "failure": current.Failure, "outcome": current.LastOutcome}
			if !exportEvidence(w, "canonical.json", value) {
				return
			}
			if evidenceRoot != nil {
				encode(w, true)
			} else {
				encode(w, value)
			}
		case "quit":
			running.Store(false)
			encode(w, true)
			stopFixture()
		default:
			http.NotFound(w, r)
		}
	})
	mux.HandleFunc("/live", func(w http.ResponseWriter, r *http.Request) {
		sub, e := service.SubscribeFlowerLiveStream(r.Context(), meta, FlowerLiveStreamRequest{})
		if e != nil {
			http.Error(w, e.Error(), 500)
			return
		}
		defer sub.Close()
		w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
		// Keep qualification framing and headers aligned with the product SSE
		// contract; the browser uses the same published parser.
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Accel-Buffering", "no")
		for {
			frame, e := sub.Next(r.Context())
			if e != nil {
				return
			}
			if _, e = io.WriteString(w, "data: "+string(frame.Data)+"\n\n"); e != nil {
				return
			}
			if e = http.NewResponseController(w).Flush(); e != nil {
				return
			}
			wireBytes.Add(int64(len(frame.Data)))
			sseFrames.Add(1)
		}
	})
	mux.Handle("/", http.FileServer(http.Dir(os.Getenv("REDEVEN_CPU_DIST"))))
	server := httptest.NewServer(mux)
	defer server.Close()
	info := map[string]any{"url": server.URL, "pid": os.Getpid(), "state": state, "thread": rootID}
	data, _ := json.Marshal(info)
	if err = os.WriteFile(filepath.Join(state, "fixture.json"), data, 0600); err != nil {
		t.Fatal(err)
	}
	t.Log(string(data))
	select {
	case <-done:
	case <-t.Context().Done():
		t.Fatal(t.Context().Err())
	}
}

// Qualification must verify actual canonical facts, not infer success from idle.
// This read happens only while seeding, outside every measured interval.
func abandonedQualificationRead(ctx context.Context, operation string, err error) bool {
	switch operation {
	case "history", "history_page", "history_body", "history_item", "detail":
	default:
		return false
	}
	var failure *net.OpError
	return ctx.Err() == context.Canceled && errors.As(err, &failure) && failure.Op == "write" && (errors.Is(failure, syscall.EPIPE) || errors.Is(failure, syscall.ECONNRESET))
}

func TestFlowerQualificationAbandonedRead(t *testing.T) {
	live := t.Context()
	canceled, cancel := context.WithCancel(live)
	cancel()
	broken := &net.OpError{Op: "write", Net: "tcp", Err: syscall.EPIPE}
	for _, scenario := range []struct {
		name, operation string
		ctx             context.Context
		err             error
		abandoned       bool
	}{
		{"closed history", "history", canceled, broken, true},
		{"reset detail", "detail", canceled, fmt.Errorf("response: %w", &net.OpError{Op: "write", Err: syscall.ECONNRESET}), true},
		{"live client", "history", live, broken, false},
		{"control reply", "quit", canceled, broken, false},
		{"export reply", "evidence", canceled, broken, false},
		{"release reply", "history_release", canceled, broken, false},
		{"encoding", "history", canceled, errors.New("broken pipe"), false},
		{"source read", "history", canceled, &net.OpError{Op: "read", Err: syscall.ECONNRESET}, false},
		{"other write failure", "history", canceled, &net.OpError{Op: "write", Err: syscall.ENOSPC}, false},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			if got := abandonedQualificationRead(scenario.ctx, scenario.operation, scenario.err); got != scenario.abandoned {
				t.Fatalf("abandoned=%v, want %v", got, scenario.abandoned)
			}
		})
	}
}

func verifyQualificationHistory(view flruntime.ThreadView, turns int) error {
	if len(view.Turns) != turns {
		return fmt.Errorf("historical turns=%d, want %d", len(view.Turns), turns)
	}
	byTurn := make(map[identity.TurnID][]flruntime.ThreadItem, turns)
	for _, item := range view.Items {
		byTurn[item.TurnID] = append(byTurn[item.TurnID], item)
	}
	for index, turn := range view.Turns {
		if turn.Outcome == nil || *turn.Outcome != flruntime.TurnOutcomeCompleted || !turn.FinalBoundaryComplete {
			return fmt.Errorf("historical turn %d did not complete successfully: %+v", index+1, turn)
		}
		users, assistants, activities := 0, 0, 0
		for _, item := range byTurn[turn.TurnID] {
			if item.Live {
				return fmt.Errorf("historical turn %d contains live item %s", index+1, item.ID)
			}
			switch item.Kind {
			case flruntime.ThreadItemUser:
				users++
				if item.Text != fmt.Sprintf("Historical request %d", index+1) {
					return fmt.Errorf("historical turn %d has unexpected user content", index+1)
				}
			case flruntime.ThreadItemAssistant:
				assistants++
				if item.Text != qualificationHistoryResponse(index+1) {
					return fmt.Errorf("historical turn %d has incomplete assistant content", index+1)
				}
			case flruntime.ThreadItemTool:
				if item.Activity == nil || item.Activity.Status != "success" {
					return fmt.Errorf("historical turn %d has incomplete activity %s", index+1, item.ID)
				}
				activities++
			default:
				return fmt.Errorf("historical turn %d has unexpected item kind %s", index+1, item.Kind)
			}
		}
		if users != 1 || assistants != 1 || activities != 2 {
			return fmt.Errorf("historical turn %d: users=%d assistants=%d completed activities=%d, want 1/1/2", index+1, users, assistants, activities)
		}
	}
	return nil
}

func qualificationHistoryResponse(serial int) string {
	return fmt.Sprintf("Historical response %d.\n\n", serial) + strings.Repeat("Verified history with **Markdown** and 中文 content. ", 12)
}

func TestQualificationHistoryRejectsIncompleteSeeds(t *testing.T) {
	completed := flruntime.TurnOutcomeCompleted
	valid := func() flruntime.ThreadView {
		return flruntime.ThreadView{
			Turns: []flruntime.ThreadTurn{{TurnID: "turn-1", Outcome: &completed, FinalBoundaryComplete: true}},
			Items: []flruntime.ThreadItem{
				{TurnID: "turn-1", Kind: flruntime.ThreadItemUser, Text: "Historical request 1"},
				{TurnID: "turn-1", Kind: flruntime.ThreadItemTool, Activity: &observation.ActivityItem{Status: observation.ActivityStatusSuccess}},
				{TurnID: "turn-1", Kind: flruntime.ThreadItemTool, Activity: &observation.ActivityItem{Status: observation.ActivityStatusSuccess}},
				{TurnID: "turn-1", Kind: flruntime.ThreadItemAssistant, Text: qualificationHistoryResponse(1)},
			},
		}
	}
	if err := verifyQualificationHistory(valid(), 1); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name      string
		breakView func(*flruntime.ThreadView)
	}{
		{"failed idle turn", func(view *flruntime.ThreadView) {
			failed := flruntime.TurnOutcomeFailed
			view.Turns[0].Outcome = &failed
		}},
		{"missing terminal outcome", func(view *flruntime.ThreadView) { view.Turns[0].Outcome = nil }},
		{"missing final boundary", func(view *flruntime.ThreadView) { view.Turns[0].FinalBoundaryComplete = false }},
		{"missing assistant", func(view *flruntime.ThreadView) { view.Items = view.Items[:3] }},
		{"partial assistant", func(view *flruntime.ThreadView) { view.Items[3].Text = "partial" }},
		{"incomplete activity", func(view *flruntime.ThreadView) { view.Items[1].Activity.Status = observation.ActivityStatusRunning }},
		{"missing activity", func(view *flruntime.ThreadView) { view.Items[1].Activity = nil }},
		{"live historical item", func(view *flruntime.ThreadView) { view.Items[3].Live = true }},
		{"wrong turn identity", func(view *flruntime.ThreadView) { view.Items[3].TurnID = "other" }},
		{"missing turn", func(view *flruntime.ThreadView) { view.Turns = nil }},
	} {
		t.Run(test.name, func(t *testing.T) {
			view := valid()
			test.breakView(&view)
			if err := verifyQualificationHistory(view, 1); err == nil {
				t.Fatal("invalid history was accepted for qualification")
			}
		})
	}
}
