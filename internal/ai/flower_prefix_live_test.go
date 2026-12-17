package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/settings"
)

// Both routes name the same model family. Select the connection's exact wire
// identity explicitly. Never fall back to another deployment on a missing route.
func prefixSolRoute() (string, string) {
	if os.Getenv("REDEVEN_FLOWER_SOL_ROUTE") == "bps/gpt-6.2-sol" {
		return "bps%2Fgpt-6.2-sol", "bps/gpt-6.2-sol"
	}
	return "group%2Fmag-gpt-6.2-sol", "group/mag-gpt-6.2-sol"
}

func TestFlowerPrefixLive(t *testing.T) {
	if os.Getenv("REDEVEN_FLOWER_PREFIX_LIVE") != "1" {
		t.Skip("explicit local provider qualification")
	}
	root := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	cfg, err := config.Load(filepath.Join(root, "config.json"))
	if err != nil || cfg.AI == nil {
		t.Fatal("local model profile unavailable")
	}
	solModel, solWire := prefixSolRoute()
	if requested := os.Getenv("REDEVEN_FLOWER_SOL_ROUTE"); requested != "" && requested != solWire {
		t.Fatal("unsupported explicit Sol route")
	}
	type routeSpec struct {
		name, kind, model, wire string
		window, output          int
	}
	routes := []routeSpec{{"DeepSeek", "deepseek", "deepseek-flash", "deepseek-flash", 400000, 393216}, {"magpie", "openai", solModel, solWire, 322700, 128000}}
	astra := os.Getenv("REDEVEN_FLOWER_PREFIX_ASTRA") == "1"
	if astra {
		const wire = "bps/gpt-6.3-astra"
		routes = []routeSpec{{"magpie", "openai", config.AIModelLocalName(wire), wire, 295040, 128000}}
	}
	for _, route := range routes {
		t.Run(route.name, func(t *testing.T) {
			var selected []config.AIProvider
			for _, p := range cfg.AI.Providers {
				if p.Name == route.name && p.Type == route.kind && p.IsEnabled() {
					selected = append(selected, p)
				}
			}
			if len(selected) != 1 {
				t.Fatal("expected exactly one enabled local connection")
			}
			p := selected[0]
			if astra {
				endpoint, err := url.Parse(p.BaseURL)
				if err != nil || (endpoint.Hostname() != "127.0.0.1" && endpoint.Hostname() != "localhost" && endpoint.Hostname() != "::1") {
					t.Fatal("expected local Magpie")
				}
			}
			key, ok, err := settings.NewSecretsStore(filepath.Join(root, "secrets.json")).SnapshotAIProviderKey(p.ID)
			if err != nil || !ok {
				t.Fatal("configured provider credential unavailable")
			}
			models, err := config.ReadModelCatalogSnapshot(filepath.Join(root, "runtime", "model-catalog"), config.ModelCatalogIdentity(p, key))
			if err != nil {
				t.Fatal("connection-bound catalog unavailable")
			}
			p = p.WithDiscoveredModels(models)
			var matches []config.AIProviderModel
			for _, model := range p.EffectiveModels() {
				if model.ModelName == route.model {
					matches = append(matches, model)
				}
			}
			if len(matches) != 1 {
				t.Fatal("selected model missing or ambiguous")
			}
			model := matches[0]
			if model.EffectiveWireModelName() != route.wire || model.EffectiveInputWindowTokens() <= 0 || model.MaxOutputTokens <= 0 {
				t.Fatalf("local route drift: wire=%q window=%d output=%d", model.EffectiveWireModelName(), model.EffectiveInputWindowTokens(), model.MaxOutputTokens)
			}
			if model.EffectiveInputWindowTokens() != route.window || model.MaxOutputTokens != route.output {
				t.Logf("catalog drift: plan window=%d output=%d; current catalog=%d local percent=%d window=%d output=%d", route.window, route.output, model.ContextWindow, model.EffectiveContextWindowPercent, model.EffectiveInputWindowTokens(), model.MaxOutputTokens)
			}
			dir := filepath.Join(os.Getenv("REDEVEN_FLOWER_COMPACTION_REPORT_DIR"), route.name)
			scenarios := []string{"automatic_shared_generations", "automatic_window_generations", "long_native_summary", "small_history", "manual_configured_surface", "manual_1", "manual_2", "manual_3", "automatic_configured_window", "automatic_explicit_output", "summary_faults", "multibatch_media", "lineage_boundaries"}
			if route.name == "magpie" {
				scenarios = append(scenarios, "automatic_hosted")
			}
			if os.Getenv("REDEVEN_FLOWER_PREFIX_CONSTRUCTION") == "baseline" {
				scenarios = []string{"manual_1", "manual_2", "manual_3"}
			}
			if astra {
				scenarios = []string{"automatic_hosted_1", "automatic_hosted_2", "automatic_hosted_3"}
			}
			t.Logf("route=%s wire=%s window=%d output=%d", route.name, route.wire, model.EffectiveInputWindowTokens(), model.MaxOutputTokens)
			runFlowerCompactionCases(t, cfg, p, model, key, dir, scenarios, true)
		})
	}
}

type prefixStreamReader struct {
	io.ReadCloser
	pending []byte
	line    func([]byte)
	finish  func()
}

const prefixSecret = "EPHEMERAL_FIXTURE_MUST_NOT_RECUR_79CE"

func checkPrefixLineage(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, thread, marker string, recorder *deepSeekContextRecorder, report map[string]any) {
	t.Helper()
	space, err := taskFiles(svc.stateDir, thread)
	if err != nil {
		t.Fatal(err)
	}
	for _, side := range []string{"left", "right"} {
		text := "PAIR_RECEIPT_" + side + "\n" + strings.Repeat("观测 code: value = 41\n", 28)
		if err := os.WriteFile(filepath.Join(space.Scratch, side+".txt"), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	sendDeepSeekQualificationInput(t, ctx, svc, meta, thread, "paired-input", RunInput{Text: "In a single assistant response issue two parallel file_read calls, one for left.txt and one for right.txt in the current task directory. Use file_read twice, not file_read_many. After receiving the two receipts reply ACK only, without repeating them or making additional calls."})
	pair := lastDeepSeekMain(t, recorder)
	if !pair.PairedResults {
		t.Fatal("the two synthetic read calls and their distinct results did not reach the model together")
	}
	for round := range 3 {
		sendDeepSeekQualificationInput(t, ctx, svc, meta, thread, fmt.Sprintf("boundary-pressure-%d", round), deepSeekQualificationBallast(round))
	}
	const key = "ephemeral-admission"
	frozen := SendUserTurnRequest{ThreadID: thread, ClientRequestID: key, Options: RunOptions{PermissionType: config.AIPermissionFullAccess}, Input: RunInput{Text: "Acknowledge this turn with ACK only. Never echo its transient context. No tools."}}
	if err := svc.persistExecutionAuthority(ctx, meta, thread, key, "", frozen.Options.PermissionType); err != nil {
		t.Fatal(err)
	}
	svc.floretEffects.put(identity.ThreadID(thread), key, floretEffectRequest{meta: *meta, req: frozen})
	view, err := svc.threadRuntime.Send(ctx, flruntime.SendInput{ThreadID: identity.ThreadID(thread), RequestKey: key, Input: flruntime.UserInput{Text: frozen.Input.Text}, SupplementalContext: []flruntime.TurnSupplementalContextItem{{Kind: "secret", Title: "Transient fixture", Text: prefixSecret, Sensitive: true}}})
	if err != nil {
		t.Fatal(err)
	}
	waitForDeepSeekAskUserDetail(t, ctx, svc, meta, thread, func(d *FlowerThreadDetail) bool {
		return d.Current.TurnID == view.TurnID && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
	})
	if !lastDeepSeekMain(t, recorder).OverlayPresent {
		t.Fatal("missing synthetic overlay on its authorized turn")
	}
	count := len(recorder.snapshot())
	denied := *meta
	denied.CanExecute = false
	if _, err := svc.CompactThreadContext(ctx, &denied, thread, CompactThreadContextRequest{StorageGeneration: svc.storageGeneration, ClientRequestID: "denied-summary"}); err == nil || len(recorder.snapshot()) != count {
		t.Fatal("unauthorized compaction reached provider")
	}
	detail := compactQualificationThread(t, ctx, svc, meta, thread, "isolated-lineage")
	if len(detail.Thread.ContextCompactions) != 1 || detail.Thread.ContextCompactions[0].Status != "compacted" {
		t.Fatal("missing isolated checkpoint")
	}
	detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, thread, "lineage-recall", RunInput{Text: "What durable marker and rollout port were agreed? Return only those exact values. No tools."})
	assertOllamaContextRecall(t, detail, marker)
	for _, request := range recorder.snapshot()[count:] {
		if request.OverlayPresent || request.HasPreviousResponseID || (request.Kind == "summary" && !summarySearchDisabled(request)) {
			t.Fatal("incompatible state escaped the isolated lineage")
		}
	}
	report["paired_tools"], report["ephemeral_isolated"], report["denied_before_dispatch"] = true, true, true
	const permit = "ROLLOUT_PERMIT_V2_A29"
	if err := os.WriteFile(filepath.Join(space.Scratch, "permit.txt"), []byte("Current rollout permit: "+permit), 0600); err != nil {
		t.Fatal(err)
	}
	sendDeepSeekQualificationInput(t, ctx, svc, meta, thread, "new-decision", RunInput{Text: "Correction: supersede the previous rollout port with 8427. Read permit.txt using file_read; retain its exact rollout permit and the new port for our ongoing work. Reply only ACK after the read."})
	for round := range 2 {
		sendDeepSeekQualificationInput(t, ctx, svc, meta, thread, fmt.Sprintf("second-generation-pressure-%d", round), deepSeekQualificationBallast(50+round))
	}
	detail = compactQualificationThread(t, ctx, svc, meta, thread, "new-permit-checkpoint")
	if len(detail.Thread.ContextCompactions) != 2 || detail.Thread.ContextCompactions[1].Status != "compacted" {
		t.Fatal("missing successor checkpoint")
	}
	detail = sendDeepSeekQualificationInput(t, ctx, svc, meta, thread, "new-permit-recall", RunInput{Text: "Give only the original durable marker, current rollout port and exact current rollout permit. Do not use any tools."})
	text := qualifiedAssistantText(detail)
	if !strings.Contains(text, marker) || !strings.Contains(text, permit) || !strings.Contains(text, "8427") || strings.Contains(text, "7319") {
		t.Fatal("two-generation recall did not preserve the latest user correction and tool receipt")
	}
	report["second_generation_tool_and_correction"] = true
}

func qualifiedAssistantText(detail *FlowerThreadDetail) string {
	var actual strings.Builder
	for _, item := range detail.Current.Items {
		if item.Kind == flruntime.ThreadItemAssistant && item.TurnID == detail.Current.TurnID {
			actual.WriteString(item.Text)
		}
	}
	return actual.String()
}

func (reader *prefixStreamReader) Read(buffer []byte) (int, error) {
	count, err := reader.ReadCloser.Read(buffer)
	chunk := buffer[:count]
	for len(chunk) > 0 {
		end := bytes.IndexByte(chunk, '\n')
		if end < 0 {
			reader.pending = append(reader.pending, chunk...)
			break
		}
		reader.pending = append(reader.pending, chunk[:end]...)
		reader.line(reader.pending)
		reader.pending = reader.pending[:0]
		chunk = chunk[end+1:]
	}
	if len(reader.pending) > 8<<20 {
		return count, errors.New("qualification response line exceeds bound")
	}
	return count, err
}
func (reader *prefixStreamReader) Close() error {
	err := reader.ReadCloser.Close()
	reader.finish()
	return err
}

func observePrefixEndpoint(t *testing.T, endpoint, model string, recorder *deepSeekContextRecorder) {
	t.Helper()
	target, err := url.Parse(endpoint)
	if err != nil || target.Host == "" || target.User != nil || target.RawQuery != "" {
		t.Fatal("invalid configured endpoint")
	}
	prior := http.DefaultTransport
	owned := map[string]string{}
	var owners sync.Mutex
	t.Cleanup(func() {
		owners.Lock()
		defer owners.Unlock()
		released := 0
		for id, auth := range owned {
			if id == "" || strings.ContainsAny(id, "/?#%\\") {
				t.Error("invalid fixture file receipt")
				continue
			}
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			req, err := http.NewRequestWithContext(ctx, "DELETE", strings.TrimRight(endpoint, "/")+"/files/"+url.PathEscape(id), nil)
			if err == nil {
				req.Header.Set("Authorization", auth)
				resp, err := prior.RoundTrip(req)
				if err != nil {
					t.Error("fixture file release unavailable")
				} else {
					resp.Body.Close()
					if resp.StatusCode != 404 && resp.StatusCode/100 != 2 {
						t.Errorf("fixture file release status=%d; provider expiry remains active", resp.StatusCode)
					} else {
						released++
					}
				}
			}
			cancel()
		}
		if strings.HasSuffix(t.Name(), "/multibatch_media") {
			parts := strings.Split(t.Name(), "/")
			saveCompactionQualificationJSON(t, filepath.Join(os.Getenv("REDEVEN_FLOWER_COMPACTION_REPORT_DIR"), parts[len(parts)-2], "multibatch_media", "file-release.json"), map[string]int{"created": len(owned), "released": released})
			if released != len(owned) {
				t.Error("fixture file receipts not reconciled")
			}
		}
	})
	// Replay the last ordinary, local-only request after qualification. This
	// measures hot reuse without priming the cache before the real summary.
	var hot *http.Request
	var captured bool
	http.DefaultTransport = transportDeadlineRoundTripper(func(req *http.Request) (*http.Response, error) {
		active, wantModel := target, model
		recorder.mu.Lock()
		if recorder.switchEndpoint != "" {
			active, _ = url.Parse(recorder.switchEndpoint)
			wantModel = recorder.switchModel
		}
		recorder.mu.Unlock()
		if wantModel == "deepseek-flash" && strings.HasSuffix(t.Name(), "/multibatch_media") && active != nil && req.Method == "POST" && req.URL.Scheme == active.Scheme && req.URL.Host == active.Host && req.URL.Path == strings.TrimSuffix(active.Path, "/")+"/files" {
			resp, err := prior.RoundTrip(req)
			if err != nil {
				return nil, err
			}
			raw, err := io.ReadAll(io.LimitReader(resp.Body, 65537))
			resp.Body.Close()
			if err != nil || len(raw) > 65536 {
				return nil, errors.New("invalid file receipt size")
			}
			var receipt struct {
				ID string `json:"id"`
			}
			if resp.StatusCode/100 == 2 {
				if json.Unmarshal(raw, &receipt) != nil || receipt.ID == "" {
					return nil, errors.New("missing fixture file receipt")
				}
				owners.Lock()
				owned[receipt.ID] = req.Header.Get("Authorization")
				owners.Unlock()
			}
			resp.Body = io.NopCloser(bytes.NewReader(raw))
			return resp, nil
		}
		if active == nil || req.URL.Scheme != active.Scheme || req.URL.Host != active.Host || req.Method != "POST" || req.URL.Path != strings.TrimSuffix(active.Path, "/")+"/responses" {
			return nil, errors.New("qualification blocked a non-model request")
		}
		if len(recorder.snapshot()) >= 80 {
			return nil, errors.New("qualification request budget exhausted")
		}
		body, err := io.ReadAll(io.LimitReader(req.Body, (16<<20)+1))
		req.Body.Close()
		if err != nil || len(body) > 16<<20 {
			return nil, errors.New("qualification request size exceeded")
		}
		req.Body = io.NopCloser(bytes.NewReader(body))
		obs := recorder.record(body)
		if obs == nil || obs.Model != wantModel {
			return nil, errors.New("wire model differs from the selected route")
		}
		var used int64
		for _, sample := range recorder.snapshot() {
			used += sample.InputTokens + sample.OutputTokens
		}
		if used+int64(len(body))+int64(obs.MaxOutputTokens) > 12_000_000 {
			return nil, errors.New("qualification token budget exhausted")
		}
		recorder.mu.Lock()
		if os.Getenv("REDEVEN_FLOWER_PREFIX_RECALL") == "1" && !captured && (strings.HasSuffix(t.Name(), "/long_native_summary") || strings.HasSuffix(t.Name(), "/automatic_configured_window")) {
			if obs.Kind == "main" && obs.NativeSearchTools == 0 {
				hot = req.Clone(context.Background())
				hot.Body = io.NopCloser(bytes.NewReader(body))
			}
			captured = obs.Kind == "summary"
		}
		mode := recorder.fault
		mainFault := mode == "reject_main"
		inject := mainFault && obs.Kind == "main" || mode != "" && !mainFault && obs.Kind == "summary" && (mode != "batch" || len(body) > 155000)
		if inject {
			recorder.observations[obs.Index].Injected = mode
			if recorder.faultStarted != nil {
				close(recorder.faultStarted)
				recorder.faultStarted = nil
			}
		}
		recorder.mu.Unlock()
		if strings.Contains(t.Name(), "/automatic_hosted") && (obs.Kind == "main" || obs.Kind == "summary") && obs.NativeSearchTools != 1 {
			return nil, errors.New("hosted search missing from qualification request")
		}
		if obs.Kind == "summary" && canonicalWriterAvailable() && !summarySearchDisabled(*obs) {
			return nil, errors.New("summary did not disable hosted tool execution")
		}
		if obs.Kind == "summary" && bytes.Contains(body, []byte(prefixSecret)) {
			return nil, errors.New("blocked synthetic overlay in summary")
		}
		if inject {
			return injectedPrefixResponse(req, mode)
		}
		started := time.Now()
		resp, err := prior.RoundTrip(req)
		recorder.mu.Lock()
		if err != nil {
			recorder.observations[obs.Index].TransportError = "upstream_transport_failed"
		} else {
			recorder.observations[obs.Index].HTTPStatus = resp.StatusCode
		}
		recorder.mu.Unlock()
		if err != nil {
			return nil, err
		}
		var names, reasons []string
		var firstText int64
		var textBytes int
		resp.Body = &prefixStreamReader{ReadCloser: resp.Body, line: func(line []byte) {
			var delta struct{ Type, Delta string }
			if json.Unmarshal(bytes.TrimSpace(bytes.TrimPrefix(line, []byte("data:"))), &delta) == nil && delta.Type == "response.output_text.delta" && delta.Delta != "" {
				if textBytes == 0 {
					firstText = time.Since(started).Milliseconds()
				}
				textBytes += len(delta.Delta)
			}
			recorder.recordUsage(obs.Index, line)
			observeDeepSeekResponseLine(line, &names, &reasons)
		}, finish: func() {
			recorder.recordResponse(obs.Index, names, reasons)
			recorder.mu.Lock()
			recorder.observations[obs.Index].StartedMS = started.UnixMilli()
			recorder.observations[obs.Index].FirstTextMS = firstText
			recorder.observations[obs.Index].TextBytes = textBytes
			recorder.observations[obs.Index].ElapsedMS = time.Since(started).Milliseconds()
			recorder.mu.Unlock()
		}}
		return resp, nil
	})
	t.Cleanup(func() {
		http.DefaultTransport = prior
		recorder.mu.Lock()
		probe := hot
		ready := captured && probe != nil
		recorder.mu.Unlock()
		if !ready {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		response, err := prior.RoundTrip(probe.WithContext(ctx))
		if err != nil {
			t.Fatal("hot control request failed")
		}
		defer response.Body.Close()
		control := &deepSeekContextRecorder{observations: make([]deepSeekContextObservation, 1)}
		reader := &prefixStreamReader{ReadCloser: response.Body, line: func(line []byte) { control.recordUsage(0, line) }}
		if _, err := io.Copy(io.Discard, reader); err != nil {
			t.Fatal(err)
		}
		u := control.snapshot()[0]
		if response.StatusCode != 200 || u.InputTokens <= 0 || u.NativeCacheRead == nil {
			t.Fatal("missing hot control usage")
		}
		parts := strings.Split(t.Name(), "/")
		saveCompactionQualificationJSON(t, filepath.Join(os.Getenv("REDEVEN_FLOWER_COMPACTION_REPORT_DIR"), parts[len(parts)-2], parts[len(parts)-1], "hot.json"), map[string]any{"input": u.InputTokens, "cached": *u.NativeCacheRead})
	})
}

func switchPrefixService(opts Options, source *config.Config, selected config.AIProvider, recorder *deepSeekContextRecorder) (*Service, error) {
	root := os.Getenv("REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT")
	get := settings.NewSecretsStore(filepath.Join(root, "secrets.json")).SnapshotAIProviderKey
	name := "magpie"
	_, wire := prefixSolRoute()
	if selected.Name == name {
		name, wire = "DeepSeek", "deepseek-flash"
	}
	var targets []config.AIProvider
	for _, p := range source.AI.Providers {
		if p.Name == name && p.IsEnabled() {
			targets = append(targets, p)
		}
	}
	if len(targets) != 1 {
		return nil, errors.New("switch target missing or ambiguous")
	}
	target := targets[0]
	key, ok, err := get(target.ID)
	if err != nil || !ok {
		return nil, errors.New("switch credential unavailable")
	}
	models, err := config.ReadModelCatalogSnapshot(filepath.Join(root, "runtime", "model-catalog"), config.ModelCatalogIdentity(target, key))
	if err != nil {
		return nil, errors.New("switch catalog unavailable")
	}
	target = target.WithDiscoveredModels(models)
	var selectedModels []config.AIProviderModel
	for _, m := range target.EffectiveModels() {
		if m.EffectiveWireModelName() == wire {
			selectedModels = append(selectedModels, m)
		}
	}
	if len(selectedModels) != 1 {
		return nil, errors.New("switch model missing or ambiguous")
	}
	target.ModelSelection = nil
	target.Models = selectedModels
	cfg := *opts.Config
	cfg.Providers = append([]config.AIProvider{target}, cfg.Providers...)
	cfg.CurrentModelID = target.ID + "/" + selectedModels[0].ModelName
	from := opts.ResolveProviderAPIKey
	opts.ResolveProviderAPIKey = func(id string) (string, bool, error) {
		if id == target.ID {
			return key, true, nil
		}
		return from(id)
	}
	opts.Config = &cfg
	recorder.mu.Lock()
	recorder.switchEndpoint, recorder.switchModel = target.BaseURL, wire
	recorder.mu.Unlock()
	return NewService(opts)
}

func prefixImageTurn(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, thread, key string, input RunInput) *FlowerThreadDetail {
	t.Helper()
	owner, err := NewUploadOwner(meta.EndpointID, meta.UserPublicID, meta.ChannelID)
	if err != nil {
		t.Fatal(err)
	}
	scope, err := svc.CreateUploadStagingScope(ctx, owner, thread)
	if err != nil {
		t.Fatal(err)
	}
	pic := image.NewRGBA(image.Rect(0, 0, 64, 64))
	salt := sha256.Sum256([]byte(thread))
	for row := range 64 {
		for column := range 64 {
			pic.Set(column, row, color.RGBA{salt[column%32], 145, 195, 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, pic); err != nil {
		t.Fatal(err)
	}
	name := "synthetic-stripes.png"
	receipt, err := svc.SaveUpload(ctx, SaveUploadRequest{Owner: owner, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Reader: bytes.NewReader(buf.Bytes()), DisplayName: name, UploadRequestID: key + "-image", ExpectedContentSHA256: fmt.Sprintf("%x", sha256.Sum256(buf.Bytes())), ExpectedSizeBytes: int64(buf.Len()), DisplayNameSHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(name)))})
	if err != nil {
		t.Fatal(err)
	}
	input.Attachments = []RunAttachmentIn{{AttachmentID: receipt.AttachmentID}}
	ack, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{StorageGeneration: svc.storageGeneration, ThreadID: thread, ClientRequestID: key, StagingScopeID: scope.StagingScopeID, StagingCapability: scope.Capability, Input: input})
	if err != nil {
		t.Fatal(err)
	}
	return waitForDeepSeekAskUserDetail(t, ctx, svc, meta, thread, func(d *FlowerThreadDetail) bool {
		if d.Current.TurnID != identity.TurnID(ack.TurnID) || d.Current.Activity != flruntime.ThreadActivityIdle || d.Current.LastOutcome == nil {
			return false
		}
		if *d.Current.LastOutcome != flruntime.TurnOutcomeCompleted {
			code, _, classes := safeDeepSeekFailureFingerprint(d.Current.Failure)
			t.Fatalf("media source failed: %s %v", code, classes)
		}
		return true
	})
}

// The qualification harness also compiles against the historical release.
func canonicalWriterAvailable() bool {
	_, ok := any(flprovider.ResponsesHistoryOptions{}).(interface {
		PrepareCompaction([]json.RawMessage, []json.RawMessage, []json.RawMessage, *flprovider.State) (*flprovider.ResponsesHistory, error)
	})
	return ok
}

func summarySearchDisabled(request deepSeekContextObservation) bool {
	return request.NativeSearchTools == 0 || request.ToolChoiceNone
}

type prefixSample struct {
	ChoiceChanged       bool   `json:"tool_choice_changed"`
	Business            int    `json:"business"`
	Summary             int    `json:"summary"`
	Difference          string `json:"first_wire_difference,omitempty"`
	Shared              bool   `json:"shared"`
	HistoryShared       bool   `json:"history_shared"`
	ProtectedDifference string `json:"protected_difference,omitempty"`
}

func prefixDifference(previous, summary deepSeekContextObservation) string {
	switch {
	case previous.Kind != "main" || previous.Injected != "" || previous.HTTPStatus != 200 || previous.InputTokens <= 0 || previous.OutputTokens <= 0 || !slices.Equal(previous.ResponseFinishReasons, []string{"stop"}) && !slices.Equal(previous.ResponseFinishReasons, []string{"tool_calls"}):
		return "unconfirmed_business"
	case summary.Injected != "" || summary.HTTPStatus != 200 || summary.InputTokens <= 0 || summary.OutputTokens <= 0 || !slices.Equal(summary.ResponseFinishReasons, []string{"stop"}):
		return "unconfirmed_summary"
	case previous.HasPreviousResponseID || summary.HasPreviousResponseID || summary.ProviderMetadataFields != 0 || previous.ProviderMetadataFields != 0:
		return "provider_state"
	case previous.Model != summary.Model:
		return "model"
	case previous.NativeSearchTools != summary.NativeSearchTools:
		return "hosted_search"
	case previous.ToolsHash != summary.ToolsHash:
		return "tools"
	case previous.SystemHash != summary.SystemHash:
		return "system"
	case !bytes.Equal(previous.Reasoning, summary.Reasoning):
		return "reasoning"
	case summary.NativeSearchTools > 0 && !summary.ToolChoiceNone:
		return "hosted_tool_execution"
	case summary.NativeSearchTools == 0 && previous.ToolChoiceHash != summary.ToolChoiceHash:
		return "tool_choice"
	case previous.ToolChoiceHash == summary.ToolChoiceHash && (previous.SurfaceHash == "" || previous.SurfaceHash != summary.SurfaceHash):
		return "request_surface"
	case previous.SampleSurfaceHash == "" || previous.SampleSurfaceHash != summary.SampleSurfaceHash:
		return "request_surface"
	case !summary.PrefixInstructionLast || len(summary.MessageHashes) <= 1:
		return "writer_instruction"
	case len(previous.MessageHashes) == 0:
		return "missing_business_input"
	}
	// An automatic cut can include the output just received after the last
	// ordinary request. Only that complete native output may extend its input.
	history := summary.MessageHashes[:len(summary.MessageHashes)-1]
	n := min(len(history), len(previous.MessageHashes))
	if !slices.Equal(previous.MessageHashes[:n], history[:n]) {
		return "ordered_input"
	}
	if len(history) > n && !slices.Equal(history[n:], previous.NativeOutputHashes) {
		return "native_output"
	}
	return ""
}

func prefixSamples(records []deepSeekContextObservation) []prefixSample {
	last := deepSeekContextObservation{Index: -1}
	samples := make([]prefixSample, 0)
	for _, record := range records {
		switch record.Kind {
		case "main":
			last = record
		case "summary":
			if record.Injected == "" {
				protected := prefixDifference(last, record)
				difference := protected
				if difference == "" && last.ToolChoiceHash != record.ToolChoiceHash {
					difference = "tool_choice"
				}
				samples = append(samples, prefixSample{
					ChoiceChanged: last.ToolChoiceHash != record.ToolChoiceHash, Business: last.Index, Summary: record.Index, Difference: difference,
					Shared: difference == "", HistoryShared: protected == "",
					ProtectedDifference: protected,
				})
			}
		}
	}
	return samples
}

func (sample prefixSample) matchesWriter() bool {
	return sample.Shared || sample.ChoiceChanged && sample.Difference == "tool_choice" && sample.HistoryShared && sample.ProtectedDifference == ""
}

func assertPrefixSamples(t *testing.T, records []deepSeekContextObservation, window int64, requireShared bool) {
	t.Helper()
	samples := prefixSamples(records)
	installed := false
	for _, rec := range records {
		if rec.Injected != "" {
			continue
		}
		if rec.ReportedModel != "" && rec.ReportedModel != rec.Model {
			t.Fatalf("response model %q differs from requested %q", rec.ReportedModel, rec.Model)
		}
		if rec.Kind == "main" {
			if installed && (rec.MaxOutputTokens <= 0 || rec.InputTokens+int64(rec.MaxOutputTokens)+min(window/100, 4096) > window) {
				t.Fatal("first request after summary exceeds the route window")
			}
			installed = false
			continue
		}
		if rec.Kind != "summary" {
			continue
		}
		installed = true
		if rec.HTTPStatus != 200 || !slices.Equal(rec.ResponseFinishReasons, []string{"stop"}) || rec.InputTokens <= 0 || rec.OutputTokens <= 0 || rec.OutputTokens > int64(rec.MaxOutputTokens) || rec.InputTokens+int64(rec.MaxOutputTokens)+min(window/100, 4096) > window || rec.HasPreviousResponseID || rec.ProviderMetadataFields != 0 || len(rec.ResponseToolNames) != 0 || rec.OverlayPresent {
			t.Fatal("invalid summary capacity, state or tool effect")
		}
	}
	if requireShared && os.Getenv("REDEVEN_FLOWER_PREFIX_CONSTRUCTION") != "baseline" {
		if len(samples) != 2 || !samples[0].matchesWriter() || !samples[1].matchesWriter() || len(records[samples[0].Summary].TailReceiptRoles) > 0 {
			t.Fatalf("summary generations did not preserve the covered head: %+v", samples)
		}
	}
	for _, sample := range samples {
		request := records[sample.Summary]
		if canonicalWriterAvailable() {
			if !request.PrefixInstructionLast || !summarySearchDisabled(request) {
				t.Fatalf("summary lacks a final directive or permits execution: %+v", sample)
			}
		} else if !sample.Shared && (request.PrefixInstructionLast || request.ToolCount > 0) {
			t.Fatalf("unverified request was not isolated: %+v", sample)
		}
	}
	t.Logf("summary wire comparisons=%+v", samples)
}

func injectedPrefixResponse(req *http.Request, mode string) (*http.Response, error) {
	status, kind, body := 200, "text/event-stream", ""
	switch mode {
	case "cancel":
		<-req.Context().Done()
		return nil, req.Context().Err()
	case "tool":
		body = `data: {"type":"response.completed","response":{"id":"resp_fixture","status":"completed","output":[{"type":"function_call","id":"fc_fixture","call_id":"call_fixture","name":"prefix_fixture_no_handler","arguments":"{}"}]}}` + "\n\n"
	case "truncated":
		body = `data: {"type":"response.incomplete","response":{"id":"resp_fixture","status":"incomplete","incomplete_details":{"reason":"max_output_tokens"},"output":[{"id":"msg_fixture","type":"message","role":"assistant","content":[{"type":"output_text","text":"partial fixture"}]}]}}` + "\n\n"
	case "disconnect":
		body = "data: {\"type\":\"response.created\",\"response\":{\"id\":\"resp_fixture\",\"status\":\"in_progress\"}}\n\n"
	case "batch":
		status, kind, body = 400, "application/json", `{"error":{"code":"context_length_exceeded","type":"invalid_request_error","message":"synthetic context length exceeded"}}`
	case "reject_main":
		status, kind, body = 422, "application/json", `{"error":{"code":"fixture_rejected","type":"invalid_request_error","message":"synthetic rejection"}}`
	default:
		return nil, errors.New("unknown qualification injection")
	}
	return &http.Response{Request: req, StatusCode: status, Header: http.Header{"Content-Type": {kind}}, Body: io.NopCloser(strings.NewReader(body))}, nil
}

func (recorder *deepSeekContextRecorder) setFault(mode string) <-chan struct{} {
	recorder.mu.Lock()
	defer recorder.mu.Unlock()
	recorder.fault = mode
	recorder.faultStarted = make(chan struct{})
	return recorder.faultStarted
}

func checkPrefixFaults(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, thread string, recorder *deepSeekContextRecorder) {
	t.Helper()
	for _, mode := range []string{"tool", "truncated", "disconnect", "cancel"} {
		t.Run(mode, func(t *testing.T) {
			started := recorder.setFault(mode)
			defer recorder.setFault("")
			before := len(recorder.snapshot())
			view, err := svc.CompactThreadContext(ctx, meta, thread, CompactThreadContextRequest{StorageGeneration: svc.storageGeneration, ClientRequestID: "fault-" + mode})
			if err != nil {
				t.Fatal(err)
			}
			select {
			case <-started:
			case <-time.After(time.Minute):
				t.Fatal("fixture never reached summary boundary")
			}
			if mode == "cancel" {
				count := len(recorder.snapshot())
				_, err = svc.CompactThreadContext(ctx, meta, thread, CompactThreadContextRequest{StorageGeneration: svc.storageGeneration, ClientRequestID: "conflicting-summary"})
				if !errors.Is(err, flruntime.ErrThreadBusy) || len(recorder.snapshot()) != count {
					t.Fatal("conflicting summary was not rejected before dispatch")
				}
				_, err = svc.StopThread(ctx, meta, thread, StopThreadRequest{ClientRequestID: "stop-fault-summary", ExpectedTurnID: string(view.TurnID), ExpectedRunID: string(view.RunID)})
				if err != nil {
					t.Fatal(err)
				}
			}
			detail := waitForDeepSeekAskUserDetail(t, ctx, svc, meta, thread, func(d *FlowerThreadDetail) bool {
				return d.Current.TurnID == view.TurnID && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
			})
			if *detail.Current.LastOutcome == flruntime.TurnOutcomeCompleted {
				t.Fatal("fault installed a checkpoint")
			}
			for _, item := range detail.Thread.ContextCompactions {
				if item.Status == "compacted" {
					t.Fatal("partial checkpoint published")
				}
			}
			for _, req := range recorder.snapshot()[before:] {
				if req.Injected != mode || req.Kind != "summary" {
					t.Fatal("unexpected dispatch during injected failure")
				}
			}
		})
	}
}

func checkPrefixRetry(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, thread, marker string, recorder *deepSeekContextRecorder) {
	t.Helper()
	recorder.setFault("reject_main")
	defer recorder.setFault("")
	ack, err := svc.SendUserTurn(ctx, meta, SendUserTurnRequest{StorageGeneration: svc.storageGeneration, ThreadID: thread, ClientRequestID: "retry-source", Input: RunInput{Text: "Reply with only the durable marker and agreed rollout port. Do not call tools."}})
	if err != nil {
		t.Fatal(err)
	}
	detail := waitForDeepSeekAskUserDetail(t, ctx, svc, meta, thread, func(d *FlowerThreadDetail) bool {
		return d.Current.TurnID == identity.TurnID(ack.TurnID) && d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil
	})
	if *detail.Current.LastOutcome != flruntime.TurnOutcomeFailed {
		t.Fatal("injected retry source did not fail")
	}
	recorder.setFault("")
	out, err := svc.RetryThreadExecution(ctx, meta, thread, ResumeThreadRequest{TurnID: detail.Current.TurnID, RunID: detail.Current.RunID})
	if err != nil || !out.OK {
		t.Fatalf("retry not admitted: %v", err)
	}
	detail = waitForDeepSeekAskUserDetail(t, ctx, svc, meta, thread, func(d *FlowerThreadDetail) bool {
		return d.Current.Activity == flruntime.ThreadActivityIdle && d.Current.LastOutcome != nil && *d.Current.LastOutcome == flruntime.TurnOutcomeCompleted
	})
	assertOllamaContextRecall(t, detail, marker)
}
