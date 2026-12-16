package ai

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"

	flprovider "github.com/floegence/floret/v7/provider"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/config"
)

const legacyGeminiChatToolStateKind = "gemini_openai_tool_signatures_v1"

type googleInteractionsGatewayConfig struct {
	baseURL string
	apiKey  string
}

type googleInteractionsResolvedAttachment struct {
	name      string
	mimeType  string
	sizeBytes int64
	content   flprovider.GoogleInteractionsAttachment
}

func googleInteractionsReasoningCapability(capability config.AIReasoningCapability) config.AIReasoningCapability {
	capability = capability.Normalize()
	switch capability.WireShape {
	case "openai_chat_reasoning_effort", "gemini_thinking_level":
		capability.WireShape = "google_interactions_thinking_level"
	case "gemini_openai_thinking_budget":
		capability.Kind = "always_on"
		capability.WireShape = "google_interactions_default"
		capability.SupportedLevels = nil
		capability.DefaultLevel = ""
		capability.DisableSupported = false
		capability.BudgetShape = ""
		capability.MinBudgetTokens = 0
		capability.MaxBudgetTokens = 0
	}
	return capability.Normalize()
}

func newGoogleInteractionsGateway(baseURL, apiKey, modelName, stateCompatibilityKey string, reasoning config.AIReasoningCapability, resolver func(context.Context, flprovider.Attachment) (flprovider.GoogleInteractionsAttachment, error)) (flprovider.Gateway, error) {
	capabilities := floretModelGatewayCapabilities(googleInteractionsReasoningCapability(reasoning))
	capabilities.AttachmentPayload = flprovider.AttachmentDescriptors
	return flprovider.NewGoogleInteractions(flprovider.GoogleInteractionsOptions{
		Model: modelName, BaseURL: config.GoogleProviderBaseURL(baseURL), APIKey: apiKey,
		StateCompatibilityKey: stateCompatibilityKey, Capabilities: capabilities, ResolveAttachment: resolver,
	})
}

func googleInteractionsAttachmentFromContentPart(part ContentPart) (flprovider.GoogleInteractionsAttachment, error) {
	kind := strings.ToLower(strings.TrimSpace(part.Type))
	mimeType := normalizeMediaType(part.MimeType)
	if strings.TrimSpace(part.FileURI) == "" || mimeType == "" {
		return flprovider.GoogleInteractionsAttachment{}, errors.New("resolved Google attachment has no content or MIME type")
	}
	attachmentKind := "document"
	if kind == "image" || kind == "file" && strings.HasPrefix(mimeType, "image/") {
		attachmentKind = "image"
	} else if kind != "file" {
		return flprovider.GoogleInteractionsAttachment{}, fmt.Errorf("unsupported Google attachment content type %q", part.Type)
	}
	if strings.HasPrefix(part.FileURI, "data:") {
		metadata, encoded, found := strings.Cut(part.FileURI, ",")
		if !found || !strings.Contains(strings.ToLower(metadata), ";base64") {
			return flprovider.GoogleInteractionsAttachment{}, errors.New("Google attachment data URI must use base64 encoding")
		}
		data, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil || len(data) == 0 {
			return flprovider.GoogleInteractionsAttachment{}, errors.New("Google attachment data URI is invalid")
		}
		return flprovider.GoogleInteractionsAttachment{Kind: attachmentKind, MIMEType: mimeType, Data: data}, nil
	}
	parsed, err := url.Parse(part.FileURI)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return flprovider.GoogleInteractionsAttachment{}, errors.New("Google attachment URI is invalid")
	}
	return flprovider.GoogleInteractionsAttachment{Kind: attachmentKind, MIMEType: mimeType, URI: part.FileURI}, nil
}

func cloneGoogleInteractionsAttachment(in flprovider.GoogleInteractionsAttachment) flprovider.GoogleInteractionsAttachment {
	in.Data = append([]byte(nil), in.Data...)
	return in
}

func googleInteractionsSupportsDocument(mimeType string) bool {
	if isTextLikeMimeType(mimeType) {
		return true
	}
	switch normalizeMediaType(mimeType) {
	case "application/pdf", "text/csv", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
		"application/vnd.ms-powerpoint", "application/vnd.oasis.opendocument.presentation",
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword",
		"application/vnd.oasis.opendocument.text", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		"application/vnd.ms-excel", "application/vnd.oasis.opendocument.spreadsheet":
		return true
	default:
		return false
	}
}

func (p *openAIProvider) prepareGoogleInteractionsTurn(ctx context.Context, request ModelGatewayRequest) (preparedModelGatewayTurn, error) {
	if request.Protocol != "" && request.Protocol != "google-interactions-v1" {
		return nil, fmt.Errorf("unsupported Google protocol %q", request.Protocol)
	}
	if request.ProviderControls.Temperature != nil || request.ProviderControls.TopP != nil {
		return nil, errors.New("Google Interactions does not support temperature or top_p controls")
	}
	if responseFormat := strings.ToLower(strings.TrimSpace(request.ProviderControls.ResponseFormat)); responseFormat != "" && responseFormat != "text" {
		return nil, fmt.Errorf("Google Interactions does not support response format %q", responseFormat)
	}
	if cacheControl := strings.ToLower(strings.TrimSpace(request.ProviderControls.CacheControl)); cacheControl != "" && cacheControl != "off" {
		return nil, fmt.Errorf("Google Interactions does not support cache control %q", cacheControl)
	}
	if request.WebSearchMode != "" && request.WebSearchMode != config.AIWebSearchDisabled {
		return nil, fmt.Errorf("Google Interactions does not support hosted web search mode %q", request.WebSearchMode)
	}
	providerRequest, attachments, err := googleInteractionsProviderRequest(request)
	if err != nil {
		return nil, err
	}
	baseURL := config.GoogleProviderBaseURL(p.googleInteractions.baseURL)
	identityMaterial := strings.Join([]string{"google", baseURL, request.Model, p.googleInteractions.apiKey}, "\x00")
	identityDigest := sha256.Sum256([]byte(identityMaterial))
	bridge := newFloretProviderAdapter(p, "google", request.Model, request.ProviderControls, TurnBudgets{}, "")
	bridge.identity = flprovider.Identity{Provider: "google", Model: request.Model, StateCompatibilityKey: fmt.Sprintf("google-interactions:%x", identityDigest[:])}
	bridge.supportsImageInput, bridge.supportsFileInput = true, true
	bridge.attachmentResolver = func(_ context.Context, attachment flprovider.Attachment) (ContentPart, error) {
		part, ok := attachments[strings.TrimSpace(attachment.ResourceRef)]
		if !ok || attachment.Name != "attachment" || attachment.MIMEType != normalizeMediaType(part.MimeType) || attachment.SizeBytes != 0 {
			return ContentPart{}, errors.New("Google attachment is not bound to the prepared model request")
		}
		return part, nil
	}
	var prepared flprovider.PreparedRequest
	if request.Compaction {
		consumed, fragmented := request.splitNativeInput(&providerRequest)
		prepared, err = bridge.PrepareCompaction(ctx, providerRequest, consumed, fragmented)
	} else {
		prepared, err = bridge.Prepare(ctx, providerRequest)
	}
	if err != nil {
		return nil, err
	}
	transport := prepared.(*preparedFloretModelRequest).transport
	if transport == nil {
		_ = prepared.Close()
		return nil, errors.New("Google Interactions prepared transport is unavailable")
	}
	return transport, nil
}

func googleInteractionsProviderRequest(request ModelGatewayRequest) (flprovider.Request, map[string]ContentPart, error) {
	providerRequest := flprovider.Request{
		RunID: request.RunID, ThreadID: request.ThreadID, TurnID: request.TurnID, TraceID: request.TraceID,
		PromptScopeID: request.PromptScopeID, LogicalRequestID: request.LogicalRequestID,
		AttemptID: request.AttemptID, AttemptEpoch: request.AttemptEpoch, Step: request.Step,
		MaxOutputTokens: int64(request.Budgets.MaxOutputToken), Reasoning: request.ProviderControls.ReasoningSelection,
	}
	if request.ReusePolicy != nil {
		policy := *request.ReusePolicy
		providerRequest.ReusePolicy = &policy
	}
	if request.PreviousState != nil {
		state := request.PreviousState
		providerRequest.PreviousState = &flprovider.State{Kind: state.Kind, ID: state.ID, ReusePolicy: state.ReusePolicy, Attributes: cloneStringMap(state.Attributes)}
	}
	for _, definition := range request.Tools {
		var schema map[string]any
		if len(definition.InputSchema) > 0 {
			if err := json.Unmarshal(definition.InputSchema, &schema); err != nil {
				return flprovider.Request{}, nil, fmt.Errorf("decode Google tool %q schema: %w", definition.Name, err)
			}
		}
		if schema == nil {
			schema = map[string]any{"type": "object"}
		}
		providerRequest.Tools = append(providerRequest.Tools, fltools.ToolDefinition{
			Name: definition.Name, Description: definition.Description, InputSchema: schema, Strict: definition.Strict,
			Annotations: map[string]any{"source": definition.Source, "namespace": definition.Namespace},
		})
	}
	attachments := make(map[string]ContentPart)
	for messageIndex, message := range request.nativeSourceMessages() {
		converted := flprovider.Message{Role: flprovider.MessageRole(message.Role), Attribution: cloneMessageAttribution(message.Attribution)}
		var toolResult *flprovider.ToolResult
		var toolResultAttachments []flprovider.Attachment
		for partIndex, part := range message.Content {
			switch strings.ToLower(strings.TrimSpace(part.Type)) {
			case "text":
				converted.Text += part.Text
			case "reasoning":
				converted.Reasoning += part.Text
			case "tool_call":
				arguments := part.ArgsJSON
				if arguments == "" && len(part.JSON) > 0 {
					arguments = string(part.JSON)
				}
				if arguments == "" {
					arguments = "{}"
				}
				converted.ToolCalls = append(converted.ToolCalls, flprovider.ToolCall{ID: part.ToolCallID, Name: part.ToolName, Args: arguments})
			case "tool_result":
				if toolResult != nil {
					return flprovider.Request{}, nil, fmt.Errorf("Google model message %d has multiple tool results", messageIndex)
				}
				toolResult = &flprovider.ToolResult{CallID: part.ToolCallID, ToolName: part.ToolName, Text: part.Text}
			case "image", "file":
				reference := fmt.Sprintf("google-prepared-input:%d:%d", messageIndex, partIndex)
				attachments[reference] = part
				descriptor := flprovider.Attachment{ResourceRef: reference, Name: "attachment", MIMEType: normalizeMediaType(part.MimeType)}
				if converted.Role == flprovider.RoleTool {
					toolResultAttachments = append(toolResultAttachments, descriptor)
				} else {
					converted.Attachments = append(converted.Attachments, descriptor)
				}
			default:
				return flprovider.Request{}, nil, fmt.Errorf("unsupported Google model content part %q", part.Type)
			}
		}
		if len(toolResultAttachments) > 0 && toolResult == nil {
			return flprovider.Request{}, nil, fmt.Errorf("Google tool message %d attachment has no tool result", messageIndex)
		}
		if toolResult != nil {
			toolResult.Attachments = append(toolResult.Attachments, toolResultAttachments...)
		}
		converted.ToolResult = toolResult
		providerRequest.Messages = append(providerRequest.Messages, converted)
	}
	return providerRequest, attachments, nil
}
