package ai

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	flprovider "github.com/floegence/floret/v7/provider"
	"github.com/floegence/redeven/internal/config"
	responses "github.com/openai/openai-go/v3/responses"
)

func (p *openAIProvider) httpMeasurementIdentity(model string) string {
	kimi := p.providerType == "kimi_code" && model == "k3.1-pro" && config.IsKimiCodeEndpoint(p.transportIdentity.Endpoint) && p.measurementCredential != ""
	compatible := p.providerType == "openai" && !p.chatGPT && p.measurementCredential != "" && p.transportIdentity.Endpoint != ""
	if (!p.officialOpenAI && !kimi && !compatible) || p.transportIdentity.Account == "" {
		return ""
	}
	return "http:" + openAIHash([]any{p.transportIdentity, p.measurementCredential})
}
func (p *openAIProvider) preparedMeasurementIdentity(req ModelGatewayRequest) string {
	if p.chatGPT && p.officialOpenAI && p.responsesPool != nil && p.responsesPool.selection(openAIRequestRoute(p.transportIdentity, req)) == "" && (req.ReusePolicy == nil || req.ReusePolicy.ProviderStateAllowed) {
		p.responsesPool.mu.Lock()
		defer p.responsesPool.mu.Unlock()
		e := p.responsesPool.entries[openAIConnectionKey{p.transportIdentity, req.Model, string(req.PromptScopeID)}]
		if e != nil && e.conn != nil && !e.busy && time.Since(e.opened) < p.responsesPool.lifetime {
			return "ws:" + openAIHash(p.transportIdentity) + ":" + e.measurementID
		}
	}
	return p.httpMeasurementIdentity(req.Model)
}

func (p *openAIProvider) confirmedResponsesInput(model json.RawMessage, completed responses.Response, response *http.Response) bool {
	if response == nil || response.Request == nil || response.Request.URL == nil || response.Request.URL.String() != p.transportIdentity.Endpoint+"/responses" {
		return false
	}
	var requested string
	if json.Unmarshal(model, &requested) != nil || requested != completed.Model || completed.Truncation != "disabled" || completed.PreviousResponseID != "" {
		return false
	}
	usage := completed.Usage
	if !usage.JSON.InputTokens.Valid() || !usage.JSON.OutputTokens.Valid() || !usage.JSON.TotalTokens.Valid() || usage.InputTokens <= 0 || usage.TotalTokens-usage.OutputTokens != usage.InputTokens {
		return false
	}
	for _, item := range completed.Output {
		switch item.Type {
		case "message", "reasoning", "function_call":
		default:
			return false
		}
	}
	return true
}

func attributedResponsesInput(body map[string]json.RawMessage, completed responses.Response) bool {
	type itemUsage struct {
		Input  *int64 `json:"input_tokens"`
		Output *int64 `json:"output_tokens"`
	}
	var report struct {
		Attribution struct {
			Items  map[string]itemUsage `json:"items"`
			Fields map[string]itemUsage `json:"request_fields"`
		} `json:"attribution"`
	}
	var input []struct {
		ID   string `json:"id"`
		Type string `json:"type"`
	}
	if json.Unmarshal([]byte(completed.Usage.RawJSON()), &report) != nil || json.Unmarshal(body["input"], &input) != nil || len(input) == 0 || len(report.Attribution.Items) != len(input)+len(completed.Output) {
		return false
	}
	if tools := body["tools"]; len(tools) != 0 && string(tools) != "[]" {
		count, ok := report.Attribution.Fields["tools"]
		if !ok || count.Input == nil || *count.Input <= 0 {
			return false
		}
	}
	if instructions := body["instructions"]; len(instructions) != 0 && string(instructions) != `""` {
		count := report.Attribution.Fields["instructions"]
		if count.Input == nil || *count.Input <= 0 {
			return false
		}
	}
	remainingInput, remainingOutput := completed.Usage.InputTokens, completed.Usage.OutputTokens
	consume := func(count itemUsage, output bool) bool {
		if count.Input == nil || count.Output == nil || *count.Input < 0 || *count.Input > remainingInput || *count.Output < 0 || *count.Output > remainingOutput || !output && *count.Output != 0 {
			return false
		}
		remainingInput -= *count.Input
		remainingOutput -= *count.Output
		return true
	}
	items := report.Attribution.Items
	for _, item := range completed.Output {
		count, ok := items[item.ID]
		if !ok || item.ID == "" || !consume(count, true) {
			return false
		}
		delete(items, item.ID)
	}
	generated := map[string]int{}
	for _, item := range input {
		switch item.Type {
		case "", "message", "function_call", "function_call_output", "reasoning":
		default:
			return false
		}
		if item.ID != "" {
			count, ok := items[item.ID]
			if !ok || !consume(count, false) {
				return false
			}
			delete(items, item.ID)
		} else {
			prefix := map[string]string{"": "msg", "message": "msg", "reasoning": "rs", "function_call": "fc", "function_call_output": "fco"}[item.Type]
			generated[prefix]++
		}
	}
	for id, count := range items {
		prefix, suffix, ok := strings.Cut(id, "_")
		if !ok || suffix == "" || generated[prefix] == 0 || !consume(count, false) {
			return false
		}
		generated[prefix]--
	}
	for field, count := range report.Attribution.Fields {
		if field == "" || !consume(count, false) {
			return false
		}
	}
	return remainingInput == 0 && remainingOutput == 0
}

// These facts come from this response or this socket's handshake. A protocol
// name, configured model or a prior HTTP response cannot establish inclusion.
func (p *openAIProvider) responseMeasurement(payload []byte, completed responses.Response, result ModelGatewayResult, lease *openAIConnectionLease, response *http.Response) *flprovider.RequestMeasurement {
	identity := p.httpMeasurementIdentity(completed.Model)
	if identity == "" || completed.Status != "completed" || completed.ID == "" || !result.Usage.InputTokensReported || !result.Usage.Available {
		return nil
	}
	included := false
	if lease != nil {
		identity = "ws:" + openAIHash(p.transportIdentity) + ":" + lease.entry.measurementID
		included = lease.entry.reasoningIncluded
	} else if response != nil && p.officialOpenAI {
		included = response.Header.Values("x-reasoning-included") != nil
	}
	var body map[string]json.RawMessage
	if json.Unmarshal(payload, &body) != nil || len(body["previous_response_id"]) > 0 {
		return nil
	}
	attributed := false
	reference := false
	if !p.officialOpenAI {
		if lease != nil || !p.confirmedResponsesInput(body["model"], completed, response) {
			return nil
		}
		if p.providerType != "kimi_code" {
			attributed = attributedResponsesInput(body, completed)
			if !attributed {
				var report map[string]json.RawMessage
				if json.Unmarshal([]byte(completed.Usage.RawJSON()), &report) != nil || report["attribution"] != nil {
					return nil
				}
				reference = true
			}
		}
	}
	// Hosted execution can aggregate hidden calls. It has no complete-input proof.
	if string(body["truncation"]) == "\"auto\"" {
		return nil
	}
	var tools []struct{ Type string }
	if json.Unmarshal(body["tools"], &tools) != nil && len(body["tools"]) > 0 {
		return nil
	}
	for _, tool := range tools {
		if tool.Type != "function" && tool.Type != "namespace" && !((attributed || reference) && tool.Type == "web_search") {
			return nil
		}
	}
	rendered := flprovider.RenderedRequest{Provider: p.providerType, Model: completed.Model, Format: flprovider.RequestFormatOpenAIResponses, Payload: payload}
	if !included && hasEncryptedReasoning(payload) {
		if !attributed && !reference {
			return nil
		}
		reference = true
	}
	prefix, err := flprovider.RenderedMeasurementPrefix(rendered, identity, "input")
	if err != nil {
		return nil
	}
	evidence := &flprovider.RequestMeasurement{CompleteInput: true, OpaqueInput: included, Input: prefix, ResponseID: completed.ID}
	if reference {
		evidence.CompleteInput, evidence.OpaqueInput = false, false
		evidence.Input.Boundary = flprovider.ExecutionInputBoundary
	}
	if result.ProviderState == nil || !result.Usage.OutputTokensReported || len(completed.Output) == 0 || !(p.chatGPT && result.ProviderState.Kind == chatGPTStateKind || reference && result.ProviderState.Kind == responsesNativeStateKind) {
		return evidence
	}
	var input []json.RawMessage
	if json.Unmarshal(body["input"], &input) != nil {
		return evidence
	}
	for _, item := range completed.Output {
		input = append(input, json.RawMessage(item.RawJSON()))
	}
	body["input"], _ = json.Marshal(input)
	rendered.Payload, _ = json.Marshal(body)
	if !reference && !included && hasEncryptedReasoning(rendered.Payload) {
		return evidence
	}
	evidence.ResponseEnd, _ = flprovider.RenderedMeasurementPrefix(rendered, identity, "response_end")
	return evidence
}

func hasEncryptedReasoning(payload []byte) bool {
	var value any
	if json.Unmarshal(payload, &value) != nil {
		return true
	}
	var contains func(any) bool
	contains = func(value any) bool {
		switch v := value.(type) {
		case map[string]any:
			for key, item := range v {
				if key == "encrypted_content" || key == "redacted_thinking" {
					return true
				}
				if contains(item) {
					return true
				}
			}
		case []any:
			for _, item := range v {
				if contains(item) {
					return true
				}
			}
		}
		return false
	}
	return contains(value)
}
