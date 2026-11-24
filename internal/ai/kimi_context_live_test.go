package ai

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"strings"
	"testing"
	"time"

	flconfig "github.com/floegence/floret/v7/config"
	"github.com/floegence/floret/v7/observation"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/storage"
	"github.com/floegence/redeven/internal/config"
)

type kimiContextSamples chan observation.ContextStatus

func (samples kimiContextSamples) EmitEvent(event flruntime.Event) {
	if event.ContextStatus != nil {
		samples <- *event.ContextStatus
	}
}

func liveKimiContextProvider(t *testing.T) (*openAIProvider, string) {
	t.Helper()
	key := os.Getenv("REDEVEN_KIMI_CONTEXT_TEST_KEY")
	if key == "" {
		t.Skip("requires explicit Kimi Code qualification credentials")
	}
	endpoint := os.Getenv("REDEVEN_KIMI_CONTEXT_TEST_ENDPOINT")
	if !config.IsKimiCodeEndpoint(endpoint) {
		t.Fatal("expected an official Kimi Code endpoint")
	}
	base, err := newProviderAdapter("kimi_code", endpoint, key, nil)
	if err != nil {
		t.Fatal(err)
	}
	configureOpenAIConnections(base, "qualification", endpoint, "api_key:", nil)
	return base.(*openAIProvider), endpoint
}

func syntheticKimiImage(t *testing.T, width, height, index int) (ContentPart, int64) {
	t.Helper()
	bitmap := image.NewGray(image.Rect(0, 0, width, height))
	for row := range height {
		for column := range width {
			bitmap.SetGray(column, row, color.Gray{Y: uint8(index*17 + column/32 + row/24)})
		}
	}
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, bitmap); err != nil {
		t.Fatal(err)
	}
	return ContentPart{Type: "image", MimeType: "image/png", FileURI: "data:image/png;base64," + base64.StdEncoding.EncodeToString(encoded.Bytes())}, int64(encoded.Len())
}

func TestKimiCodeLiveContextCalibration(t *testing.T) {
	const model = "k3.1-pro"
	base, endpoint := liveKimiContextProvider(t)
	images := make(map[string]ContentPart)
	var attachments []flruntime.MessageAttachment
	for index := range 6 {
		part, size := syntheticKimiImage(t, 960, 720, index)
		name := fmt.Sprintf("sample-%d.png", index)
		attachments = append(attachments, flruntime.MessageAttachment{ResourceRef: name, Name: name, MIMEType: "image/png", SizeBytes: size})
		images[name] = part
	}
	adapter := newFloretProviderAdapter(base, "kimi_code", model, ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: "low"}, ReasoningCapability: config.AIReasoningCapabilityForModel("kimi_code", model)}, TurnBudgets{}, "", withFloretAttachmentResolver(func(_ context.Context, a flruntime.MessageAttachment) (ContentPart, error) {
		part, ok := images[a.ResourceRef]
		if !ok {
			return ContentPart{}, fmt.Errorf("unknown synthetic image")
		}
		return part, nil
	}, true, false))
	identity, err := redevenFloretGatewayIdentity("qualification", "kimi_code", endpoint, model, adapter.stateCompatibilityRoute(), "api_key")
	adapter.identity = identity
	if err != nil {
		t.Fatal(err)
	}
	samples := make(kimiContextSamples, 256)
	agent, err := flruntime.NewAgent(flconfig.AgentConfig{Profile: flconfig.AgentProfile{ID: "qualification", Name: "Qualification"}, SystemPrompt: "Answer only ACK. Synthetic inputs are disposable.", Context: flconfig.ContextPolicy{ContextWindowTokens: 24000, ModelMaxOutputTokens: 4096, MaxOutputTokens: 2048, RecentUserTokens: 256, RecentTailTokens: 512, ReservedSummaryTokens: 1024}}, adapter, flruntime.WithAgentEventSink(samples), flruntime.WithAgentProviderRetryPolicy(flruntime.ProviderRetryPolicy{Disabled: true}))
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Minute)
	defer cancel()
	host, err := flruntime.Open(ctx, flruntime.Options{Storage: storage.Memory()})
	if err != nil {
		t.Fatal(err)
	}
	defer host.Shutdown(context.Background())
	service, err := host.ThreadService(flruntime.AgentFactoryFunc(func(context.Context, flruntime.AgentRequest) (*flruntime.Agent, error) { return agent, nil }))
	if err != nil {
		t.Fatal(err)
	}
	thread, err := service.Create(ctx, flruntime.CreateThreadInput{RequestKey: "create"})
	if err != nil {
		t.Fatal(err)
	}
	for round := 0; round < 8; round++ {
		input := flruntime.UserInput{Text: strings.Repeat("Disposable synthetic record alpha beta gamma. ", 650) + "Reply ACK."}
		if round == 0 {
			input = flruntime.UserInput{Text: "Synthetic images. Reply ACK.", Attachments: attachments[:4]}
		}
		if round == 1 {
			input = flruntime.UserInput{Text: "Two further synthetic images. Reply ACK.", Attachments: attachments[4:]}
		}
		if _, err := service.Send(ctx, flruntime.SendInput{ThreadID: thread.ThreadID, RequestKey: flruntime.RequestKey(fmt.Sprintf("send-%d", round)), Input: input}); err != nil {
			t.Fatal(err)
		}
		for {
			view, err := service.View(ctx, thread.ThreadID)
			if err != nil {
				t.Fatal(err)
			}
			if view.Activity == flruntime.ThreadActivityIdle && view.LastOutcome != nil {
				if *view.LastOutcome != flruntime.TurnOutcomeCompleted {
					t.Fatalf("outcome=%s failure=%+v", *view.LastOutcome, view.Failure)
				}
				break
			}
			select {
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			case <-time.After(100 * time.Millisecond):
			}
		}
		snapshot, err := service.(flruntime.ThreadContextReader).Context(ctx, thread.ThreadID)
		if err != nil {
			t.Fatal(err)
		}
		var projected, confirmed observation.ContextStatus
		for len(samples) > 0 {
			sample := <-samples
			switch sample.Phase {
			case observation.ContextPhaseProjectedRequest:
				projected = sample
			case observation.ContextPhaseProviderUsage:
				confirmed = sample
			}
		}
		pressure := projected.ContextPressure
		t.Logf("round=%d full=%d projected=%d native=%d cached=%d threshold=%d source=%s compactions=%d", round+1, projected.RequestEstimate.EstimatedInputTokens, pressure.ProjectedInputTokens, confirmed.Usage.WindowInputTokens, confirmed.Usage.CacheReadTokens, pressure.ThresholdTokens, pressure.Source, len(snapshot.Compactions))
		if confirmed.Usage.WindowInputTokens <= 0 || confirmed.ContextPressure.Source != "provider_usage" {
			t.Fatal("no qualified provider input")
		}
		if round == 1 && (len(snapshot.Compactions) != 0 || pressure.Source != "usage_anchored_delta" || projected.RequestEstimate.EstimatedInputTokens < pressure.ThresholdTokens || pressure.ProjectedInputTokens >= pressure.ThresholdTokens) {
			t.Fatal("did not avoid a full-estimate false positive using the measured prefix")
		}
		if len(snapshot.Compactions) > 0 {
			op := snapshot.Compactions[0]
			if round < 2 || len(snapshot.Compactions) != 1 || op.Reason != "threshold" || op.Decision == nil || !op.Decision.Pressure.CompactionNeeded || op.Decision.Pressure.ProjectedInputTokens < op.Decision.Pressure.ThresholdTokens || op.Status != "compacted" {
				t.Fatalf("unexpected compaction reason=%s status=%s", op.Reason, op.Status)
			}
			t.Logf("trigger=%d threshold=%d status=%s", op.Decision.Pressure.ProjectedInputTokens, op.Decision.Pressure.ThresholdTokens, op.Status)
			return
		}
	}
	t.Fatal("growing input did not trigger automatic compaction")
}

func TestKimiCodeLiveFullWindowToolReplay(t *testing.T) {
	base, _ := liveKimiContextProvider(t)
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Minute)
	defer cancel()
	const threshold = 224132
	const model = "k3.1-pro"
	request := ModelGatewayRequest{Model: model, AttemptID: "first", Budgets: TurnBudgets{MaxOutputToken: 1024}, ProviderControls: ProviderControls{ReasoningSelection: config.AIReasoningSelection{Level: "low"}}, Tools: []ToolDef{{Name: "save_fixture", InputSchema: json.RawMessage(`{"type":"object","properties":{"content":{"type":"string"}}}`)}}, Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "Synthetic replay. The files have already been saved. Do not call any tools. Reply only ACK."}}}}}
	for index := range 2 {
		args, err := json.Marshal(map[string]string{"content": strings.Repeat("export const value = [10, 21, 32, 43];\n", 3740)})
		if err != nil {
			t.Fatal(err)
		}
		id := fmt.Sprintf("save-%d", index)
		request.Messages = append(request.Messages, Message{Role: "assistant", Content: []ContentPart{{Type: "tool_call", ToolCallID: id, ToolName: "save_fixture", ArgsJSON: string(args)}}}, Message{Role: "tool", Content: []ContentPart{{Type: "tool_result", ToolName: "save_fixture", ToolCallID: id, Text: "Saved."}}})
	}
	var pictures []ContentPart
	for index, dims := range [][2]int{{2048, 1536}, {1920, 1440}, {2048, 1664}, {1920, 1536}, {1600, 960}, {480, 1000}} {
		part, _ := syntheticKimiImage(t, dims[0], dims[1], index)
		pictures = append(pictures, part)
	}
	request.Messages = append(request.Messages, Message{Role: "user", Content: append([]ContentPart{{Type: "text", Text: "Synthetic desktop previews. Reply ACK."}}, pictures[:4]...)})
	first, err := base.prepareTurn(ctx, request)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	initial := first.TokenEstimate().EstimatedInputTokens
	if initial >= threshold || initial < 150000 {
		t.Fatalf("synthetic history has wrong scale: %d", initial)
	}
	result, err := first.StreamTurn(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.Measurement == nil || result.Measurement.Input != first.(flprovider.PreparedRequestMeasurement).InputMeasurementPrefix() || len(result.ToolCalls) != 0 {
		t.Fatal("tool history did not qualify for input measurement")
	}
	request.AttemptID = "second"
	request.Messages = append(request.Messages, Message{Role: "assistant", Content: []ContentPart{{Type: "reasoning", Text: result.Reasoning}, {Type: "text", Text: result.Text}}}, Message{Role: "user", Content: append([]ContentPart{{Type: "text", Text: "Synthetic desktop and mobile previews. Reply ACK."}}, pictures[4:]...)})
	next, err := base.prepareTurn(ctx, request)
	if err != nil {
		t.Fatal(err)
	}
	defer next.Close()
	full := next.TokenEstimate().EstimatedInputTokens
	suffix, ok := next.(flprovider.PreparedRequestMeasurement).MeasurementSuffix(result.Measurement.Input)
	if !ok || len(suffix) == 0 {
		t.Fatal("unchanged synthetic tool history did not match")
	}
	delta, err := flprovider.EstimateRenderedRequest(flprovider.RenderedRequest{Provider: "kimi_code", Model: model, Format: flprovider.RequestFormatOpenAIResponses, Payload: suffix})
	if err != nil {
		t.Fatal(err)
	}
	projected := result.Usage.InputTokens + result.Usage.CacheReadTokens + result.Usage.CacheWriteTokens + delta.EstimatedInputTokens
	if projected >= threshold || full < threshold {
		t.Fatalf("fixture did not straddle threshold: first=%d full=%d calibrated=%d", initial, full, projected)
	}
	second, err := next.StreamTurn(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	native := second.Usage.InputTokens + second.Usage.CacheReadTokens + second.Usage.CacheWriteTokens
	if second.Measurement == nil || native <= 0 || native >= threshold || len(second.ToolCalls) != 0 {
		t.Fatal("uncompressed follow-up did not pass native validation")
	}
	t.Logf("window=249036 threshold=%d first_full=%d full=%d calibrated=%d native=%d cached=%d", threshold, initial, full, projected, native, second.Usage.CacheReadTokens)
}
