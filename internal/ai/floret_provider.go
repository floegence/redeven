package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"

	flidentity "github.com/floegence/floret/v7/identity"
	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/config"
)

type floretProviderAdapter struct {
	images   modelImageMemo
	base     ModelGateway
	identity flprovider.Identity

	providerType  string
	modelName     string
	webSearch     string
	outputControl flprovider.OutputControl

	controls                   ProviderControls
	budgets                    TurnBudgets
	googleInteractions         *googleInteractionsGatewayConfig
	attachmentResolver         func(context.Context, flprovider.Attachment) (ContentPart, error)
	requestAttachmentResolver  func(context.Context, flprovider.Request, flprovider.Attachment) (ContentPart, error)
	supportsImageInput         bool
	supportsFileInput          bool
	supportsAttachmentToolRead bool
	admitRequest               func(context.Context, flprovider.Request) (context.Context, func(), error)
	onToolDecision             func([]flprovider.Message)
}

type floretProviderAdapterOption func(*floretProviderAdapter)

// A transport that can freeze its wire request owns both its budget and its
// stream. Hosts must not substitute an estimate of the intermediate DTO.
type modelGatewayRequestPreparer interface {
	prepareTurn(context.Context, ModelGatewayRequest) (preparedModelGatewayTurn, error)
}

type preparedModelGatewayTurn interface {
	StreamTurn(context.Context, func(StreamEvent)) (ModelGatewayResult, error)
	TokenEstimate() flprovider.TokenEstimate
	RenderedPayloadFingerprint() string
	Close() error
}

var errModelGatewayPreparationUnsupported = errors.New("model gateway preparation unsupported")

type preparedFloretModelRequest struct {
	mu                  sync.Mutex
	adapter             *floretProviderAdapter
	providerRequest     flprovider.Request
	frozenProviderInput []byte
	deferredMessages    int
	request             ModelGatewayRequest
	transport           preparedModelGatewayTurn
	estimate            flprovider.TokenEstimate
	fingerprint         string
	compaction          bool
	streamed            bool
	closed              bool
}

func newFloretProviderAdapter(base ModelGateway, providerType string, modelName string, controls ProviderControls, budgets TurnBudgets, webSearch string, options ...floretProviderAdapterOption) *floretProviderAdapter {
	adapter := &floretProviderAdapter{
		base:         base,
		providerType: strings.ToLower(strings.TrimSpace(providerType)),
		modelName:    strings.TrimSpace(modelName),
		webSearch:    strings.TrimSpace(webSearch),
		controls:     controls,
		budgets:      budgets,
	}
	if gateway, ok := base.(*openAIProvider); ok {
		adapter.googleInteractions = gateway.googleInteractions
	}
	if adapter.googleInteractions != nil {
		adapter.controls.ReasoningCapability = googleInteractionsReasoningCapability(adapter.controls.ReasoningCapability)
	}
	switch adapter.providerType {
	case "chatgpt":
		adapter.outputControl = flprovider.OutputControlServer
	case DesktopModelSourceProviderType: // The remote model snapshot must declare control.
	default:
		adapter.outputControl = flprovider.OutputControlClient
	}
	for _, option := range options {
		if option != nil {
			option(adapter)
		}
	}
	return adapter
}

func (p *floretProviderAdapter) Identity() flprovider.Identity {
	if p == nil {
		return flprovider.Identity{}
	}
	return p.identity
}

func (p *floretProviderAdapter) Capabilities() flprovider.Capabilities {
	if p == nil {
		return flprovider.Capabilities{}
	}
	result := floretModelGatewayCapabilities(p.controls.ReasoningCapability)
	result.OutputControl = p.outputControl
	return result
}

func withFloretAttachmentResolver(resolver func(context.Context, flruntime.MessageAttachment) (ContentPart, error), supportsImageInput bool, supportsFileInput bool) floretProviderAdapterOption {
	return func(adapter *floretProviderAdapter) {
		if adapter == nil {
			return
		}
		if resolver != nil {
			adapter.attachmentResolver = func(ctx context.Context, attachment flprovider.Attachment) (ContentPart, error) {
				return resolver(ctx, runtimeAttachmentFromProvider(attachment))
			}
		}
		adapter.supportsImageInput = supportsImageInput
		adapter.supportsFileInput = supportsFileInput
	}
}

func withFloretAttachmentToolRead(enabled bool) floretProviderAdapterOption {
	return func(adapter *floretProviderAdapter) {
		if adapter != nil {
			adapter.supportsAttachmentToolRead = enabled
		}
	}
}

func withFloretRequestAdmission(admit func(context.Context, flprovider.Request) (context.Context, func(), error)) floretProviderAdapterOption {
	return func(adapter *floretProviderAdapter) {
		if adapter != nil && admit != nil {
			adapter.admitRequest = admit
		}
	}
}

func (p *floretProviderAdapter) Stream(ctx context.Context, req flprovider.Request) (<-chan flprovider.Event, error) {
	return p.stream(ctx, req, false)
}

// Thread samples can retain local Responses declarations only when the
// prediction route forbids execution. Compaction uses its own preparer.
func (p *floretProviderAdapter) restrictThreadSampleTools(req *flprovider.Request) bool {
	wire, local := p.base.(*openAIProvider)
	responses := local && p.stateCompatibilityRoute() == "openai-responses" && wire.providerType != "kimi_code" && p.googleInteractions == nil
	if !responses || !wire.allowThreadSampleHostedTools() || p.webSearch != providerWebSearchModeOpenAIResponsesBuiltin {
		req.HostedTools = nil
	}
	if !responses || wire.chatGPT {
		req.Tools = nil
	}
	return responses
}

func (p *floretProviderAdapter) stream(ctx context.Context, req flprovider.Request, sample bool) (<-chan flprovider.Event, error) {
	if p == nil || p.base == nil {
		return nil, errors.New("nil floret provider adapter")
	}
	if sample {
		if req.ReusePolicy == nil || req.ReusePolicy.PreferContinuation || req.PreviousState != nil && (!req.ReusePolicy.ProviderStateAllowed || req.PreviousState.ReusePolicy != flprovider.StateReuseCanonicalHistory) {
			return nil, errors.New("thread sample only permits verified local history")
		}
		if !p.restrictThreadSampleTools(&req) {
			req.PreviousState = nil
			policy := *req.ReusePolicy
			policy.ProviderStateAllowed = false
			req.ReusePolicy = &policy
		}
	}
	if p.googleInteractions != nil {
		prepared, err := p.Prepare(ctx, req)
		if err != nil {
			return floretProviderErrorStream(err), nil
		}
		stream, err := prepared.Stream(ctx)
		if err != nil {
			_ = prepared.Close()
			return floretProviderErrorStream(providerTransportFailure(err, p.providerType)), nil
		}
		return closePreparedProviderStream(ctx, stream, prepared), nil
	}
	turnReq, err := p.turnRequest(ctx, req)
	if err != nil {
		out := make(chan flprovider.Event, 1)
		out <- flprovider.Event{Type: flprovider.EventError, Err: err, Reason: err.Error()}
		close(out)
		return out, nil
	}
	turnReq.threadSample = sample
	return p.streamPreparedTurn(ctx, req, sample, func(ctx context.Context, onEvent func(StreamEvent)) (ModelGatewayResult, error) {
		return p.base.StreamTurn(ctx, turnReq, onEvent)
	}), nil
}

func (p *floretProviderAdapter) Prepare(ctx context.Context, req flprovider.Request) (flprovider.PreparedRequest, error) {
	return p.prepare(ctx, req, false, nil, nil)
}

// PrepareCompaction preserves native history and tool definitions for replay.
// Floret blocks local dispatch. The executing gateway must isolate hosted tools.
func (p *floretProviderAdapter) PrepareCompaction(ctx context.Context, req flprovider.Request, consumed, fragmented []flprovider.Message) (flprovider.PreparedRequest, error) {
	if len(req.Messages) == 0 || req.Messages[len(req.Messages)-1].Role != flprovider.RoleUser || req.ReusePolicy == nil || req.ReusePolicy.PreferContinuation {
		return nil, errors.New("invalid compaction input or continuation policy")
	}
	return p.prepare(ctx, req, true, consumed, fragmented)
}

func (p *floretProviderAdapter) prepare(ctx context.Context, req flprovider.Request, compaction bool, consumed, fragmented []flprovider.Message) (flprovider.PreparedRequest, error) {
	if p == nil || p.base == nil {
		return nil, errors.New("nil floret provider adapter")
	}
	// Attempt identity changes on replay. Freeze the other fields exactly
	// once, then decode into a zero value so no caller-owned backing array
	// or map can be reused by the decoder.
	attemptID, epoch := req.AttemptID, req.AttemptEpoch
	req.AttemptID, req.AttemptEpoch = "", 0
	frozenProviderInput, err := req.MarshalJSON()
	if err != nil {
		return nil, err
	}
	req = flprovider.Request{Messages: make([]flprovider.Message, 0, len(req.Messages))}
	if err := json.Unmarshal(frozenProviderInput, &req); err != nil {
		return nil, err
	}
	req.AttemptID, req.AttemptEpoch = attemptID, epoch
	// Keep the ordinary declarations, aliases, and native state together.
	original := req
	if compaction && req.PreviousState == nil {
		policy := *req.ReusePolicy
		policy.ProviderStateAllowed = false
		req.ReusePolicy = &policy
	}
	if p.googleInteractions != nil {
		return p.prepareGoogleInteractions(ctx, original, req, frozenProviderInput, compaction, consumed, fragmented)
	}
	turnReq, err := p.turnRequest(ctx, req)
	if err != nil {
		return nil, err
	}
	turnReq.Compaction = compaction
	turnReq.ownedMessages = true
	if compaction && req.PreviousState != nil {
		// These inputs are bound to the historical native state. Only the protocol
		// owner can map them to wire item boundaries. Keep them outside Messages.
		turnReq.CompactionConsumed, err = p.renderCompactionHistory(ctx, req, consumed)
		if err != nil {
			return nil, err
		}
		turnReq.CompactionFragmented, err = p.renderCompactionHistory(ctx, req, fragmented)
		if err != nil {
			return nil, err
		}
	}
	req = original
	// The frozen replay bytes own every message. Release the decoded copy
	// before sizing a large wire payload. Only admission or output refitting
	// needs those messages again, and oversized requests never reach admission.
	deferred := 0
	if len(req.Messages) >= 4096 {
		deferred = len(req.Messages)
		req.Messages = nil
	}
	if preparer, ok := p.base.(modelGatewayRequestPreparer); ok {
		transport, err := preparer.prepareTurn(ctx, turnReq)
		if err != nil && !errors.Is(err, errModelGatewayPreparationUnsupported) {
			return nil, providerTransportFailure(err, p.providerType)
		}
		if err == nil {
			return &preparedFloretModelRequest{
				adapter: p, compaction: compaction, providerRequest: req, frozenProviderInput: frozenProviderInput, deferredMessages: deferred, transport: transport,
				estimate: transport.TokenEstimate(), fingerprint: transport.RenderedPayloadFingerprint(),
			}, nil
		}
	}
	if compaction {
		return nil, errors.New("compaction requires a gateway with frozen request preparation")
	}
	payload, err := json.Marshal(turnReq)
	if err != nil {
		return nil, fmt.Errorf("marshal prepared model request: %w", err)
	}
	if err := flprovider.CheckRequestBytes(payload, flowerModelRequestMaxBytes); err != nil {
		return nil, providerTransportFailure(err, p.providerType)
	}
	var frozen ModelGatewayRequest
	if err := json.Unmarshal(payload, &frozen); err != nil {
		return nil, fmt.Errorf("freeze prepared model request: %w", err)
	}
	estimate, err := estimateGatewayInput(p.providerType, frozen)
	if err != nil {
		return nil, err
	}
	digest := sha256.Sum256(payload)
	return &preparedFloretModelRequest{
		adapter: p, compaction: compaction, providerRequest: req, frozenProviderInput: frozenProviderInput, deferredMessages: deferred, request: frozen, estimate: estimate, fingerprint: fmt.Sprintf("sha256:%x", digest[:]),
	}, nil
}

// Each protocol converts messages one-to-one. Run validation inputs through
// the same alias and attachment resolver, then keep them out of model input.
func (r ModelGatewayRequest) nativeSourceMessages() []Message {
	if !r.Compaction || r.PreviousState == nil {
		return r.Messages
	}
	n := len(r.Messages)
	messages := append(r.Messages[:n:n], r.CompactionConsumed...)
	return append(messages, r.CompactionFragmented...)
}

func (r ModelGatewayRequest) splitNativeInput(req *flprovider.Request) ([]flprovider.Message, []flprovider.Message) {
	if !r.Compaction || r.PreviousState == nil {
		return nil, nil
	}
	all := req.Messages
	n := len(r.Messages)
	end := n + len(r.CompactionConsumed)
	req.Messages = all[:n:n]
	return all[n:end:end], all[end:]
}

// Fail before dispatch if the selected protocol cannot freeze a read-only
// summary. A normal prepared turn would leave tool execution enabled.
func prepareNativeRequest(ctx context.Context, gateway flprovider.Gateway, request flprovider.Request, compaction bool, consumed, fragmented []flprovider.Message) (flprovider.PreparedRequest, error) {
	if compaction {
		writer, ok := gateway.(flprovider.CompactionPreparer)
		if !ok {
			return nil, errors.New("provider cannot prepare a read-only summary")
		}
		return writer.PrepareCompaction(ctx, request, consumed, fragmented)
	}
	preparer, ok := gateway.(flprovider.RequestPreparer)
	if !ok {
		return nil, errors.New("provider cannot prepare a model request")
	}
	return preparer.Prepare(ctx, request)
}

func (p *floretProviderAdapter) renderCompactionHistory(ctx context.Context, req flprovider.Request, messages []flprovider.Message) ([]Message, error) {
	if len(messages) == 0 {
		return nil, nil
	}
	req.Messages = messages
	turn, err := p.turnRequest(ctx, req)
	return turn.Messages, err
}

func (p *floretProviderAdapter) prepareGoogleInteractions(ctx context.Context, req, nativeRequest flprovider.Request, frozenProviderInput []byte, compaction bool, consumed, fragmented []flprovider.Message) (flprovider.PreparedRequest, error) {
	if p == nil || p.googleInteractions == nil || p.identity.StateCompatibilityKey == "" {
		return nil, errors.New("Google Interactions provider identity is unavailable")
	}
	if p.controls.Temperature != nil || p.controls.TopP != nil {
		return nil, errors.New("Google Interactions does not support temperature or top_p controls")
	}
	if responseFormat := strings.ToLower(strings.TrimSpace(p.controls.ResponseFormat)); responseFormat != "" && responseFormat != "text" {
		return nil, fmt.Errorf("Google Interactions does not support response format %q", responseFormat)
	}
	if cacheControl := strings.ToLower(strings.TrimSpace(p.controls.CacheControl)); cacheControl != "" && cacheControl != "off" {
		return nil, fmt.Errorf("Google Interactions does not support cache control %q", cacheControl)
	}
	if nativeRequest.PreviousState != nil && nativeRequest.PreviousState.Kind == legacyGeminiChatToolStateKind {
		nativeRequest.PreviousState = nil
	}
	resolved := make(map[string]googleInteractionsResolvedAttachment)
	prepareMessages := func(messages []flprovider.Message) ([]flprovider.Message, error) {
		messages = append([]flprovider.Message(nil), messages...)
		for index := range messages {
			message := &messages[index]
			for attachmentIndex, attachment := range message.Attachments {
				_, notice, err := p.prepareGoogleInteractionAttachment(ctx, resolved, attachment)
				if err != nil {
					return nil, fmt.Errorf("prepare Google message %d attachment %d: %w", index, attachmentIndex, err)
				}
				if notice != "" {
					message.Text = appendAttachmentNotice(message.Text, notice)
				}
			}
			if message.ToolResult != nil {
				result := *message.ToolResult
				message.ToolResult = &result
				for attachmentIndex, attachment := range message.ToolResult.Attachments {
					_, notice, err := p.prepareGoogleInteractionAttachment(ctx, resolved, attachment)
					if err != nil {
						return nil, fmt.Errorf("prepare Google message %d tool-result attachment %d: %w", index, attachmentIndex, err)
					}
					if notice != "" {
						message.ToolResult.Text = appendAttachmentNotice(message.ToolResult.Text, notice)
					}
				}
			}
		}
		return messages, nil
	}
	var err error
	nativeRequest.Messages, err = prepareMessages(nativeRequest.Messages)
	if err != nil {
		return nil, err
	}
	consumed, err = prepareMessages(consumed)
	if err != nil {
		return nil, err
	}
	fragmented, err = prepareMessages(fragmented)
	if err != nil {
		return nil, err
	}
	resolver := func(_ context.Context, attachment flprovider.Attachment) (flprovider.GoogleInteractionsAttachment, error) {
		resolvedAttachment, ok := resolved[strings.TrimSpace(attachment.ResourceRef)]
		if !ok || resolvedAttachment.name != attachment.Name || resolvedAttachment.mimeType != normalizeMediaType(attachment.MIMEType) || resolvedAttachment.sizeBytes != attachment.SizeBytes {
			return flprovider.GoogleInteractionsAttachment{}, errors.New("Google attachment is not bound to the prepared request")
		}
		return cloneGoogleInteractionsAttachment(resolvedAttachment.content), nil
	}
	gateway, err := newGoogleInteractionsGateway(p.googleInteractions.baseURL, p.googleInteractions.apiKey, p.modelName, p.identity.StateCompatibilityKey, p.controls.ReasoningCapability, resolver)
	if err != nil {
		return nil, err
	}
	prepared, err := prepareNativeRequest(ctx, gateway, nativeRequest, compaction, consumed, fragmented)
	if err != nil {
		return nil, providerTransportFailure(err, p.providerType)
	}
	transport := &floretPreparedTurn{PreparedRequest: prepared, providerName: p.providerType}
	return &preparedFloretModelRequest{
		adapter: p, compaction: compaction, providerRequest: req, frozenProviderInput: frozenProviderInput, transport: transport,
		estimate: transport.TokenEstimate(), fingerprint: transport.RenderedPayloadFingerprint(),
	}, nil
}

func closePreparedProviderStream(ctx context.Context, stream <-chan flprovider.Event, prepared flprovider.PreparedRequest) <-chan flprovider.Event {
	out := make(chan flprovider.Event, 32)
	go func() {
		defer close(out)
		defer prepared.Close()
		for {
			select {
			case <-ctx.Done():
				return
			case event, ok := <-stream:
				if !ok {
					return
				}
				select {
				case <-ctx.Done():
					return
				case out <- event:
				}
			}
		}
	}()
	return out
}

func (p *floretProviderAdapter) prepareGoogleInteractionAttachment(ctx context.Context, resolved map[string]googleInteractionsResolvedAttachment, attachment flprovider.Attachment) (flprovider.GoogleInteractionsAttachment, string, error) {
	resourceRef := strings.TrimSpace(attachment.ResourceRef)
	if resourceRef == "" {
		return flprovider.GoogleInteractionsAttachment{}, "", errors.New("Google attachment has no resource reference")
	}
	if prior, ok := resolved[resourceRef]; ok {
		if prior.name != attachment.Name || prior.mimeType != normalizeMediaType(attachment.MIMEType) || prior.sizeBytes != attachment.SizeBytes {
			return flprovider.GoogleInteractionsAttachment{}, "", errors.New("Google attachment metadata changed during preparation")
		}
		return cloneGoogleInteractionsAttachment(prior.content), "", nil
	}
	if p.attachmentResolver == nil {
		return flprovider.GoogleInteractionsAttachment{}, "", errors.New("Google attachment resolver is unavailable")
	}
	part, err := p.attachmentResolver(ctx, attachment)
	if err != nil {
		return flprovider.GoogleInteractionsAttachment{}, "", err
	}
	if strings.EqualFold(strings.TrimSpace(part.Type), "attachment_manifest") {
		if strings.TrimSpace(part.Text) == "" {
			return flprovider.GoogleInteractionsAttachment{}, "", errors.New("Google attachment resolver returned an empty manifest")
		}
		content := flprovider.GoogleInteractionsAttachment{Kind: "text", Text: part.Text}
		resolved[resourceRef] = googleInteractionsResolvedAttachment{name: attachment.Name, mimeType: normalizeMediaType(attachment.MIMEType), sizeBytes: attachment.SizeBytes, content: content}
		return cloneGoogleInteractionsAttachment(content), "", nil
	}
	if isModelImagePart(part) {
		part.Type = "image"
	}
	if err := p.validateResolvedAttachment(part); err != nil {
		return flprovider.GoogleInteractionsAttachment{}, "", err
	}
	prepared, notice, err := p.images.prepare(ctx, part)
	if err != nil {
		return flprovider.GoogleInteractionsAttachment{}, "", providerTransportFailure(err, p.providerType)
	}
	content, err := googleInteractionsAttachmentFromContentPart(prepared)
	if err != nil {
		return flprovider.GoogleInteractionsAttachment{}, "", err
	}
	resolved[resourceRef] = googleInteractionsResolvedAttachment{name: attachment.Name, mimeType: normalizeMediaType(attachment.MIMEType), sizeBytes: attachment.SizeBytes, content: content}
	return cloneGoogleInteractionsAttachment(content), notice, nil
}

func appendAttachmentNotice(text, notice string) string {
	if strings.TrimSpace(text) == "" {
		return notice
	}
	return text + "\n" + notice
}

func floretProviderErrorStream(err error) <-chan flprovider.Event {
	out := make(chan flprovider.Event, 1)
	out <- flprovider.Event{Type: flprovider.EventError, Err: err, Reason: err.Error()}
	close(out)
	return out
}

// Remote/custom gateways expose model input but do not expose their final server
// rendering. Keep that limitation explicit in upstream estimate provenance.
func estimateGatewayInput(providerType string, req ModelGatewayRequest) (flprovider.TokenEstimate, error) {
	type modelTool struct {
		Name        string          `json:"name"`
		Description string          `json:"description,omitempty"`
		InputSchema json.RawMessage `json:"input_schema,omitempty"`
	}
	definitions := make([]modelTool, 0, len(req.Tools))
	for _, tool := range req.Tools {
		definitions = append(definitions, modelTool{Name: tool.Name, Description: tool.Description, InputSchema: tool.InputSchema})
	}
	modelMessages := append([]Message(nil), req.Messages...)
	for i := range modelMessages {
		modelMessages[i].Attribution = nil
	}
	payload, err := json.Marshal(struct {
		Messages []Message   `json:"messages"`
		Tools    []modelTool `json:"tools"`
	}{modelMessages, definitions})
	if err != nil {
		return flprovider.TokenEstimate{}, err
	}
	return flprovider.EstimateRenderedRequest(flprovider.RenderedRequest{Provider: providerType, Model: req.Model, Format: flprovider.RequestFormatJSON, Payload: payload, Attribution: renderedContextAttribution(flprovider.RequestFormatJSON, payload, req, providerToolContract{})})
}

func (p *floretProviderAdapter) streamPreparedTurn(ctx context.Context, providerReq flprovider.Request, readOnly bool, execute func(context.Context, func(StreamEvent)) (ModelGatewayResult, error)) <-chan flprovider.Event {
	out := make(chan flprovider.Event, 32)
	go func() {
		defer close(out)
		var err error
		requestContext := ctx
		releaseRequest := func() {}
		if p.admitRequest != nil {
			requestContext, releaseRequest, err = p.admitRequest(ctx, providerReq)
			if err != nil {
				sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventError, Err: err, Reason: err.Error()})
				return
			}
		}
		defer releaseRequest()
		var streamedText strings.Builder
		var streamedReasoning strings.Builder
		onEvent := func(ev StreamEvent) {
			switch ev.Type {
			case StreamEventTransport:
				sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventTransport, Transport: ev.Transport})
			case StreamEventHostedTool:
				if ev.HostedToolEvent != nil {
					sendFloretProviderEvent(ctx, out, *ev.HostedToolEvent)
				}
			case StreamEventTextDelta:
				if ev.Text == "" {
					return
				}
				streamedText.WriteString(ev.Text)
				sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventDelta, OutputPart: ev.OutputPart, Text: ev.Text})
			case StreamEventThinkingDelta:
				if ev.Text == "" {
					return
				}
				streamedReasoning.WriteString(ev.Text)
				sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventReasoning, OutputPart: ev.OutputPart, Text: ev.Text})
			case StreamEventToolCallStart:
				if stream := floretToolCallStreamFromFlower(ev.ToolCall); stream != nil {
					sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventToolCallStart, OutputPart: ev.OutputPart, ToolCallStream: stream})
				}
			case StreamEventToolCallDelta:
				if stream := floretToolCallStreamFromFlower(ev.ToolCall); stream != nil {
					sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventToolCallDelta, OutputPart: ev.OutputPart, Text: ev.Text, ToolCallStream: stream})
				}
			case StreamEventToolCallEnd:
				if stream := floretToolCallStreamFromFlower(ev.ToolCall); stream != nil {
					sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventToolCallEnd, OutputPart: ev.OutputPart, ToolCallStream: stream})
				}
			}
		}
		result, err := execute(requestContext, onEvent)
		awaitWorkspaceRevocation(ctx, requestContext)
		if err != nil {
			if usage := floretUsageFromFlower(result.Usage); usage.Available {
				sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventUsage, Usage: usage})
			}
			err = providerTransportFailure(err, p.providerType)
			sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventError, Err: err, Reason: err.Error()})
			return
		}
		if err := validateModelGatewayResult(result); err != nil {
			wrapped := fmt.Errorf("model gateway result: %w", err)
			sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventError, Err: wrapped, Reason: wrapped.Error()})
			return
		}
		if streamedText.Len() == 0 && result.Text != "" {
			sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventDelta, Text: result.Text})
		}
		if strings.TrimSpace(streamedReasoning.String()) == "" && strings.TrimSpace(result.Reasoning) != "" {
			sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventReasoning, Text: result.Reasoning})
		}
		if len(result.Sources) > 0 {
			sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventSources, Sources: flowerSourcesToFloret(result.Sources)})
		}
		if len(result.ToolCalls) > 0 {
			for _, call := range result.ToolCalls {
				for _, hosted := range providerReq.HostedTools {
					if call.Name == hosted.Name {
						err := fmt.Errorf("provider returned a local function call for hosted tool %q", hosted.Name)
						sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventError, Err: err, Reason: err.Error()})
						return
					}
				}
			}
			toolCalls, err := floretToolCallsFromFlower(result.ToolCalls)
			if err != nil {
				sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventError, Err: err, Reason: err.Error()})
				return
			}
			if !readOnly && p.onToolDecision != nil && len(providerReq.Tools) > 0 && requestContext.Err() == nil {
				p.onToolDecision(providerReq.Messages)
			}
			sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventToolCalls, ToolCalls: toolCalls})
		}
		usage := floretUsageFromFlower(result.Usage)
		if result.Measurement != nil {
			evidence := *result.Measurement
			if evidence.AttemptID != providerReq.AttemptID {
				evidence.CompleteInput = false
			}
			usage.Measurement = &evidence
		}
		if usage.Available {
			sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventUsage, Usage: usage})
		}
		if readOnly {
			// An auxiliary response cannot become the continuation of a business turn.
			result.ResponseID, result.ProviderState = "", nil
		}
		responseState, err := flowerProviderStateToFloret(result.ProviderState)
		if err != nil {
			sendFloretProviderEvent(ctx, out, flprovider.Event{Type: flprovider.EventError, Err: err, Reason: err.Error()})
			return
		}
		terminal := flprovider.Event{
			Type:          flprovider.EventDone,
			ResponseID:    result.ResponseID,
			Reason:        normalizeReplyFinishReason(result.FinishReason),
			ResponseState: responseState,
		}
		if terminal.Reason == "length" {
			terminal.Type = flprovider.EventTruncated
		}
		sendFloretProviderEvent(ctx, out, terminal)
	}()
	return out
}

func (p *preparedFloretModelRequest) admissionRequest() (flprovider.Request, error) {
	req := p.providerRequest
	if p.deferredMessages != 0 {
		var input struct {
			Messages []flprovider.Message `json:"messages"`
		}
		input.Messages = make([]flprovider.Message, 0, p.deferredMessages)
		if err := json.Unmarshal(p.frozenProviderInput, &input); err != nil {
			return flprovider.Request{}, err
		}
		if len(input.Messages) != p.deferredMessages {
			return flprovider.Request{}, errors.New("frozen provider message count changed")
		}
		req.Messages = input.Messages
	}
	return req, nil
}

func (p *preparedFloretModelRequest) Stream(ctx context.Context) (<-chan flprovider.Event, error) {
	if p == nil {
		return nil, errors.New("nil prepared model request")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return nil, errors.New("prepared model request is closed")
	}
	if p.streamed {
		return nil, errors.New("prepared model request was already streamed")
	}
	if p.adapter == nil {
		return nil, errors.New("prepared model request adapter is unavailable")
	}
	req, err := p.admissionRequest()
	if err != nil {
		return nil, err
	}
	p.streamed = true
	if p.transport != nil {
		return p.adapter.streamPreparedTurn(ctx, req, p.compaction, p.transport.StreamTurn), nil
	}
	base, request := p.adapter.base, p.request
	return p.adapter.streamPreparedTurn(ctx, req, p.compaction, func(ctx context.Context, onEvent func(StreamEvent)) (ModelGatewayResult, error) {
		return base.StreamTurn(ctx, request, onEvent)
	}), nil
}

func (p *preparedFloretModelRequest) TokenEstimate() flprovider.TokenEstimate {
	if p == nil {
		return flprovider.TokenEstimate{}
	}
	return cloneModelTokenEstimate(p.estimate)
}

func (p *preparedFloretModelRequest) RenderedPayloadFingerprint() string {
	if p == nil {
		return ""
	}
	return p.fingerprint
}

func (p *preparedFloretModelRequest) CountPreparedInput(ctx context.Context) (int64, bool) {
	if c, ok := p.transport.(flprovider.PreparedInputCounter); ok {
		return c.CountPreparedInput(ctx)
	}
	return 0, false
}

func (p *preparedFloretModelRequest) Close() error {
	if p == nil {
		return nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return nil
	}
	p.closed = true
	// Keep the frozen adapter and provider request so PrepareRetry can create a
	// fresh single-use transport after this handle has been consumed.
	if p.transport != nil {
		err := p.transport.Close()
		return err
	}
	return nil
}

// PrepareRetry creates a fresh prepared transport from the immutable request
// snapshot retained by this handle. It never re-reads host files or capabilities.
func (p *preparedFloretModelRequest) PrepareRetry(ctx context.Context, next flprovider.Request) (flprovider.PreparedRequest, error) {
	if p == nil || p.adapter == nil {
		return nil, errors.New("prepared model request adapter is unavailable")
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if next.RunID != p.providerRequest.RunID || next.PromptScopeID != p.providerRequest.PromptScopeID {
		return nil, errors.New("provider retry changed execution scope")
	}
	input := next
	input.AttemptID = ""
	input.AttemptEpoch = 0
	raw, err := input.MarshalJSON()
	if err != nil {
		return nil, err
	}
	if !bytes.Equal(raw, p.frozenProviderInput) {
		return nil, errors.New("provider retry changed frozen input")
	}

	p.mu.Lock()
	defer p.mu.Unlock()
	result := &preparedFloretModelRequest{adapter: p.adapter, compaction: p.compaction, providerRequest: next, frozenProviderInput: p.frozenProviderInput, estimate: p.estimate, fingerprint: p.fingerprint}
	if p.transport != nil {
		replay, ok := p.transport.(interface {
			replay(context.Context, flprovider.Request) (preparedModelGatewayTurn, error)
		})
		if !ok {
			return nil, errors.New("prepared transport does not support frozen replay")
		}
		var err error
		result.transport, err = replay.replay(ctx, next)
		if err != nil {
			return nil, err
		}
	} else {
		raw, err := json.Marshal(p.request)
		if err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &result.request); err != nil {
			return nil, err
		}
		result.request.AttemptID, result.request.AttemptEpoch = next.AttemptID, next.AttemptEpoch
	}
	return result, nil
}

var _ flprovider.Gateway = (*floretProviderAdapter)(nil)
var _ flprovider.RequestPreparer = (*floretProviderAdapter)(nil)
var _ flprovider.PreparedRequest = (*preparedFloretModelRequest)(nil)

func floretToolCallStreamFromFlower(call *PartialToolCall) *flprovider.ToolCallStream {
	if call == nil {
		return nil
	}
	id := strings.TrimSpace(call.ID)
	name := strings.TrimSpace(call.Name)
	if id == "" || name == "" {
		return nil
	}
	return &flprovider.ToolCallStream{
		ID:   id,
		Name: name,
	}
}

func flowerSourcesToFloret(in []SourceRef) []flprovider.Source {
	out := make([]flprovider.Source, 0, len(in))
	for _, src := range in {
		if strings.TrimSpace(src.Title) == "" && strings.TrimSpace(src.URL) == "" {
			continue
		}
		out = append(out, flprovider.Source{
			Title:      strings.TrimSpace(src.Title),
			URL:        src.URL,
			StartIndex: src.StartIndex,
			EndIndex:   src.EndIndex,
		})
	}
	return out
}

func (p *floretProviderAdapter) turnRequest(ctx context.Context, req flprovider.Request) (ModelGatewayRequest, error) {
	var reusePolicy *flprovider.RequestReusePolicy
	if req.ReusePolicy != nil {
		copy := *req.ReusePolicy
		reusePolicy = &copy
	}
	controls := p.controls
	// Floret request-level reasoning is authoritative, including an explicit
	// zero selection used by short requests such as automatic titles.
	controls.ReasoningSelection = config.NormalizeAIReasoningSelection(req.Reasoning)

	resolver := p.attachmentResolver
	if p.requestAttachmentResolver != nil {
		resolver = func(ctx context.Context, attachment flprovider.Attachment) (ContentPart, error) {
			return p.requestAttachmentResolver(ctx, req, attachment)
		}
	}
	messages, err := p.floretMessagesToFlowerWithResolver(ctx, req.Messages, resolver)
	if err != nil {
		return ModelGatewayRequest{}, err
	}
	tools, err := flowerToolsFromFloret(req.Tools)
	if err != nil {
		return ModelGatewayRequest{}, err
	}

	budgets := p.budgets
	if req.MaxOutputTokens > 0 {
		budgets.MaxOutputToken = int(req.MaxOutputTokens)
	}
	webSearch, err := p.requestWebSearchMode(req.HostedTools)
	if err != nil {
		return ModelGatewayRequest{}, err
	}
	var previousState *ModelGatewayState
	// The actual provider owns state interpretation, including across Desktop RPC.
	if previous := req.PreviousState; previous != nil {
		previousState = &ModelGatewayState{Kind: previous.Kind, ID: previous.ID, ReusePolicy: previous.ReusePolicy, Attributes: cloneStringMap(previous.Attributes)}
	}
	protocol := p.stateCompatibilityRoute()
	if webSearch != providerWebSearchModeDisabled {
		// Floret may restore a native tool from an earlier Turn configuration.
		// Its frozen wire shape owns transport; tool-free titles use the
		// adapter's resolved transport without enabling search.
		protocol = config.AIProviderProtocol(p.providerType, webSearch)
	}
	if p.providerType == DesktopModelSourceProviderType {
		// The Desktop executor owns the actual provider and its transport.
		protocol = ""
	}
	turn := ModelGatewayRequest{
		ThreadID: req.ThreadID, TurnID: req.TurnID, TraceID: req.TraceID, LogicalRequestID: req.LogicalRequestID, AttemptID: req.AttemptID, AttemptEpoch: req.AttemptEpoch,
		Step:  req.Step,
		RunID: req.RunID, PromptScopeID: req.PromptScopeID, PreviousState: previousState, ReusePolicy: reusePolicy,
		Model:            p.modelName,
		Messages:         messages,
		Tools:            tools,
		Budgets:          budgets,
		ProviderControls: controls,
		WebSearchMode:    webSearch,
		Protocol:         protocol,
	}
	if p.providerType == platformGatewayProviderType && turn.AttemptID == "" {
		// Floret auxiliary operations provide a stable operation RunID but no
		// effect-attempt identity. Bind their complete semantic request to that
		// identity so recovery cannot replay an identical provider execution.
		raw, err := json.Marshal(turn)
		if err != nil {
			return ModelGatewayRequest{}, err
		}
		digest := sha256.Sum256(raw)
		if turn.LogicalRequestID == "" {
			turn.LogicalRequestID = flidentity.LogicalRequestID(fmt.Sprintf("aux_%x", digest))
		}
		turn.AttemptID = fmt.Sprintf("aux_%x:attempt:1", digest)
		turn.AttemptEpoch = 1
	}
	return turn, nil
}

func (p *floretProviderAdapter) stateCompatibilityRoute() string {
	if p == nil {
		return ""
	}
	return config.AIProviderProtocol(p.providerType, p.webSearch)
}

func (p *floretProviderAdapter) requestWebSearchMode(hosted []flprovider.HostedToolDefinition) (string, error) {
	if len(hosted) == 0 {
		return providerWebSearchModeDisabled, nil
	}
	if len(hosted) != 1 || hosted[0].Name != "web_search" || hosted[0].Type != "web_search" || len(hosted[0].Parameters) != 0 {
		return "", errors.New("invalid provider web search tool surface")
	}
	mode := p.webSearch
	if len(hosted[0].Options) > 0 {
		var ok bool
		mode, ok = hosted[0].Options["wire_shape"].(string)
		if !ok || len(hosted[0].Options) != 1 {
			return "", errors.New("invalid web search wire shape")
		}
	}

	// Only the Desktop executor can validate a frozen native declaration
	// against the selected local profile. Never infer one from the client.
	if p.providerType == DesktopModelSourceProviderType && len(hosted[0].Options) > 0 && mode != "" && mode != providerWebSearchModeDisabled {
		return mode, nil
	}
	supportedMode := config.NativeAIWebSearchMode(p.providerType)
	if p.providerType == "deepseek" {
		cap, _ := flprovider.DeepSeekModelCapabilities(p.modelName)
		supportedMode = cap.HostedWebSearchWireShape
	}
	if mode == "" || supportedMode != mode {
		return "", fmt.Errorf("unsupported %s hosted search mode %q", p.providerType, mode)
	}
	return mode, nil
}

func sendFloretProviderEvent(ctx context.Context, out chan<- flprovider.Event, ev flprovider.Event) {
	select {
	case <-ctx.Done():
	case out <- ev:
	}
}

func (p *floretProviderAdapter) floretMessagesToFlowerWithResolver(ctx context.Context, messages []flprovider.Message, resolver func(context.Context, flprovider.Attachment) (ContentPart, error)) ([]Message, error) {
	out := make([]Message, 0, len(messages))
	for i, msg := range messages {
		if err := msg.Validate(); err != nil {
			return nil, fmt.Errorf("invalid Floret model message %d: %w", i, err)
		}
		n := len(msg.ToolCalls) + len(msg.Attachments)
		if msg.ToolResult != nil {
			n += 1 + len(msg.ToolResult.Attachments)
		}
		if msg.Text != "" {
			n++
		}
		if msg.Reasoning != "" {
			n++
		}
		parts := make([]ContentPart, 0, n)
		if msg.Text != "" {
			parts = append(parts, ContentPart{Type: "text", Text: msg.Text})
		}
		var imageNotices []string
		attachments := msg.Attachments
		if msg.ToolResult != nil {
			attachments = append(append([]flprovider.Attachment(nil), attachments...), msg.ToolResult.Attachments...)
		}
		for attachmentIndex, attachment := range attachments {
			if p == nil || resolver == nil {
				return nil, fmt.Errorf("floret model message %d attachment %d has no host resolver", i, attachmentIndex)
			}
			part, err := resolver(ctx, attachment)
			if err != nil {
				return nil, fmt.Errorf("resolve Floret model message %d attachment %d: %w", i, attachmentIndex, err)
			}
			if strings.EqualFold(strings.TrimSpace(part.Type), "attachment_manifest") {
				if strings.TrimSpace(part.Text) == "" {
					return nil, errors.New("attachment resolver returned an empty attachment manifest")
				}
				if msg.ToolResult != nil {
					imageNotices = append(imageNotices, part.Text)
				} else {
					parts = append(parts, ContentPart{Type: "text", Text: part.Text})
				}
				continue
			}
			if isModelImagePart(part) {
				part.Type = "image"
			}
			if err := p.validateResolvedAttachment(part); err != nil {
				return nil, err
			}
			part, notice, err := p.images.prepare(ctx, part)
			if err != nil {
				return nil, providerTransportFailure(err, p.providerType)
			}
			if notice != "" {
				if msg.ToolResult != nil {
					imageNotices = append(imageNotices, notice)
				} else {
					parts = append(parts, ContentPart{Type: "text", Text: notice})
				}
			}
			parts = append(parts, part)
		}
		if msg.Reasoning != "" {
			parts = append(parts, ContentPart{Type: "reasoning", Text: msg.Reasoning})
		}
		for _, call := range msg.ToolCalls {
			parts = append(parts, ContentPart{
				Type:       "tool_call",
				ToolCallID: call.ID,
				ToolName:   call.Name,
				ArgsJSON:   call.Args,
				JSON:       []byte(call.Args),
			})
		}
		if msg.ToolResult != nil {
			// Keep model-image notices inside their owning tool result.
			text := msg.ToolResult.Text
			if len(imageNotices) > 0 {
				text += "\n" + strings.Join(imageNotices, "\n")
			}
			parts = append(parts, ContentPart{
				Type:       "tool_result",
				ToolCallID: msg.ToolResult.CallID,
				ToolName:   msg.ToolResult.ToolName,
				Text:       text,
			})
		}
		out = append(out, Message{Role: string(msg.Role), Content: parts, Attribution: cloneMessageAttribution(msg.Attribution)})
	}
	return out, nil
}

func (p *floretProviderAdapter) validateResolvedAttachment(part ContentPart) error {
	modelName := ""
	if p != nil {
		modelName = p.modelName
	}
	switch strings.ToLower(strings.TrimSpace(part.Type)) {
	case "image":
		if p == nil || !p.supportsImageInput {
			return fmt.Errorf("model %q does not support image input", modelName)
		}
	case "file":
		if p == nil || !p.supportsFileInput {
			return fmt.Errorf("model %q does not support file input", modelName)
		}
	default:
		return fmt.Errorf("attachment resolver returned unsupported content type %q", part.Type)
	}
	if strings.TrimSpace(part.FileURI) == "" || strings.TrimSpace(part.MimeType) == "" {
		return errors.New("attachment resolver returned incomplete provider content")
	}
	return p.validateResolvedAttachmentForProvider(part)
}

func floretToolCallsFromFlower(calls []ToolCall) ([]flprovider.ToolCall, error) {
	if err := validateModelGatewayResult(ModelGatewayResult{ToolCalls: calls}); err != nil {
		return nil, err
	}
	out := make([]flprovider.ToolCall, 0, len(calls))
	for _, call := range calls {
		id := strings.TrimSpace(call.ID)
		name := strings.TrimSpace(call.Name)
		if call.ArgsJSON != "" {
			out = append(out, flprovider.ToolCall{ID: id, Name: name, Args: call.ArgsJSON})
			continue
		}
		b, err := json.Marshal(call.Args)
		if err != nil || !json.Valid(b) {
			return nil, fmt.Errorf("invalid Redi tool args for %s", name)
		}
		out = append(out, flprovider.ToolCall{ID: id, Name: name, Args: string(b)})
	}
	return out, nil
}

func flowerToolsFromFloret(defs []fltools.ToolDefinition) ([]ToolDef, error) {
	out := make([]ToolDef, 0, len(defs))
	for _, def := range defs {
		name := strings.TrimSpace(def.Name)
		if name == "" || def.InputSchema == nil {
			return nil, errors.New("floret tool definition requires name and input schema")
		}
		b, err := json.Marshal(def.InputSchema)
		if err != nil || !json.Valid(b) {
			return nil, fmt.Errorf("invalid Floret tool schema for %s", name)
		}
		var schema any
		if err := json.Unmarshal(b, &schema); err != nil || !validateToolSchemaValue(schema) {
			return nil, fmt.Errorf("invalid Floret tool schema for %s: required must be an array when present", name)
		}
		out = append(out, ToolDef{
			Name:        name,
			Source:      annotationString(def.Annotations, "source"),
			Namespace:   annotationString(def.Annotations, "namespace"),
			Strict:      def.Strict,
			Description: strings.TrimSpace(def.Description),
			InputSchema: b,
		})
	}
	return out, nil
}

func validateToolSchemaValue(value any) bool {
	switch typed := value.(type) {
	case map[string]any:
		for key, item := range typed {
			if key == "required" {
				if item == nil {
					return false
				}
				if _, ok := item.([]any); !ok {
					return false
				}
			}
			if !validateToolSchemaValue(item) {
				return false
			}
		}
	case []any:
		for _, item := range typed {
			if !validateToolSchemaValue(item) {
				return false
			}
		}
	}
	return true
}

func flowerProviderStateToFloret(state *ModelGatewayState) (*flprovider.State, error) {
	if state == nil {
		return nil, nil
	}
	kind := strings.TrimSpace(state.Kind)
	id := strings.TrimSpace(state.ID)
	if kind == "" || id == "" {
		return nil, errors.New("Redi provider state requires kind and id")
	}
	switch state.ReusePolicy {
	case flprovider.StateReuseExactSurface, flprovider.StateReuseCanonicalHistory:
	default:
		return nil, errors.New("unsupported provider state reuse policy")
	}
	return &flprovider.State{Kind: kind, ID: id, ReusePolicy: state.ReusePolicy, Attributes: cloneStringMap(state.Attributes)}, nil
}

func floretUsageFromFlower(usage TurnUsage) flprovider.Usage {
	out := flprovider.Usage{
		OutputTokensReported: usage.OutputTokensReported,
		InputTokensReported:  usage.InputTokensReported, InputTokenScope: usage.InputTokenScope,
		TotalTokens: usage.TotalTokens, TotalTokensReported: usage.TotalTokensReported, OutputIncludesReasoning: usage.OutputIncludesReasoning,
		Source: "native", Available: usage.Available || usage.TotalTokensReported || usage.TotalTokens > 0 || usage.InputTokens > 0 || usage.OutputTokens > 0 || usage.ReasoningTokens > 0 || usage.CacheReadTokens > 0 || usage.CacheWriteTokens > 0,
		InputTokens:             usage.InputTokens,
		OutputTokens:            usage.OutputTokens,
		ReasoningTokens:         usage.ReasoningTokens,
		CacheReadTokens:         usage.CacheReadTokens,
		CacheReadTokensReported: usage.CacheReadTokensReported,
		CacheWriteTokens:        usage.CacheWriteTokens,
	}
	return out.Normalized()
}

func cloneStringMap(in map[string]string) map[string]string {
	if len(in) == 0 {
		return nil
	}
	out := make(map[string]string, len(in))
	for key, value := range in {
		out[key] = value
	}
	return out
}

func runtimeAttachmentFromProvider(attachment flprovider.Attachment) flruntime.MessageAttachment {
	out := flruntime.MessageAttachment{
		ResourceRef: attachment.ResourceRef,
		Name:        attachment.Name,
		MIMEType:    attachment.MIMEType,
		SizeBytes:   attachment.SizeBytes,
	}
	if attachment.TextStats != nil {
		out.TextStats = &flruntime.MessageAttachmentTextStats{
			UnicodeCodePointCount: attachment.TextStats.UnicodeCodePointCount,
			LogicalLineCount:      attachment.TextStats.LogicalLineCount,
		}
	}
	return out
}

// WithMaxOutputTokens derives a new single-use handle from frozen input only.
func (p *preparedFloretModelRequest) WithMaxOutputTokens(ctx context.Context, limit int64) (flprovider.PreparedRequest, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if limit <= 0 {
		return nil, errors.New("output limit must be positive")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.streamed {
		return nil, errors.New("prepared model request already used or closed")
	}
	if p.adapter.Capabilities().OutputControl != flprovider.OutputControlClient {
		return nil, errors.New("provider cannot enforce client output limit")
	}
	req, err := p.admissionRequest()
	if err != nil {
		return nil, err
	}
	req.MaxOutputTokens = limit
	input := req
	input.AttemptID = ""
	input.AttemptEpoch = 0
	raw, err := input.MarshalJSON()
	if err != nil {
		return nil, err
	}
	result := &preparedFloretModelRequest{adapter: p.adapter, compaction: p.compaction, providerRequest: req, frozenProviderInput: raw, estimate: p.estimate}
	if p.transport != nil {
		limiter, ok := p.transport.(interface {
			withMaxOutputTokens(context.Context, int64) (preparedModelGatewayTurn, error)
		})
		if !ok {
			return nil, errors.New("prepared transport lacks frozen output control")
		}
		result.transport, err = limiter.withMaxOutputTokens(ctx, limit)
		if err != nil {
			return nil, err
		}
		result.fingerprint = result.transport.RenderedPayloadFingerprint()
	} else {
		result.request = p.request
		result.request.Budgets.MaxOutputToken = int(limit)
		payload, err := json.Marshal(result.request)
		if err != nil {
			return nil, err
		}
		result.fingerprint = fmt.Sprintf("sha256:%x", sha256.Sum256(payload))
	}
	return result, nil
}

func (p *preparedFloretModelRequest) InputMeasurementPrefix() flprovider.MeasurementPrefix {
	if measured, ok := p.transport.(flprovider.PreparedRequestMeasurement); ok {
		return measured.InputMeasurementPrefix()
	}
	return flprovider.MeasurementPrefix{}
}
func (p *preparedFloretModelRequest) MeasurementSuffix(prefix flprovider.MeasurementPrefix) ([]byte, bool) {
	if measured, ok := p.transport.(flprovider.PreparedRequestMeasurement); ok {
		return measured.MeasurementSuffix(prefix)
	}
	return nil, false
}
