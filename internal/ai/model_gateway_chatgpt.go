package ai

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"

	flprovider "github.com/floegence/floret/v7/provider"
	"github.com/floegence/redeven/internal/chatgpt"
	"github.com/openai/openai-go/v3/packages/param"
	oresponses "github.com/openai/openai-go/v3/responses"
	wirejson "github.com/segmentio/encoding/json"
)

const chatGPTStateKind = "openai_chatgpt_native_v1"
const chatGPTToolNamespace = "redeven"

// Floret owns output reconciliation; this bridge preserves SDK native bytes and
// maps typed structural failures into Redeven's durable diagnostic envelope.
type responsesCompletedItems struct {
	output      flprovider.ResponsesOutput
	diagnostics []responsesOutputDiagnostic
}

func (c *responsesCompletedItems) add(index int64, item oresponses.ResponseOutputItemUnion) error {
	return responsesOutputFailure(c.output.Add(index, json.RawMessage(item.RawJSON())))
}

func (c *responsesCompletedItems) complete(snapshot []oresponses.ResponseOutputItemUnion) ([]oresponses.ResponseOutputItemUnion, error) {
	raw := make([]json.RawMessage, len(snapshot))
	for i, item := range snapshot {
		raw[i] = json.RawMessage(item.RawJSON())
	}
	output, details, err := c.output.CompleteWithDiagnostics(raw)
	if err != nil {
		return nil, responsesOutputFailure(err)
	}
	c.diagnostics = nil
	for _, detail := range details {
		c.diagnostics = append(c.diagnostics, projectResponsesOutputDiagnostic(detail))
	}
	result := make([]oresponses.ResponseOutputItemUnion, len(output))
	for i, item := range output {
		if err := json.Unmarshal(item, &result[i]); err != nil {
			return nil, &providerValidationError{code: responseOutputInvalid, cause: err}
		}
	}
	return result, nil
}

func responsesOutputFailure(err error) error {
	var failure *flprovider.ResponsesOutputError
	if !errors.As(err, &failure) {
		return err
	}
	result := &providerValidationError{code: providerValidationCode(failure.Code), cause: err, outputIndex: failure.OutputIndex, outputFields: failure.Fields}
	if failure.Detail != nil {
		detail := projectResponsesOutputDiagnostic(*failure.Detail)
		result.outputDetail = &detail
	}
	return result
}

func chatGPTNamespaces(tools []oresponses.ToolUnionParam) ([]oresponses.ToolUnionParam, error) {
	out := make([]oresponses.ToolUnionParam, 0, 2)
	functions := []oresponses.NamespaceToolToolUnionParam{}
	for _, tool := range tools {
		if tool.OfFunction != nil {
			raw, err := json.Marshal(tool.OfFunction)
			if err != nil {
				return nil, err
			}
			var fn oresponses.NamespaceToolToolFunctionParam
			if err := json.Unmarshal(raw, &fn); err != nil {
				return nil, err
			}
			functions = append(functions, oresponses.NamespaceToolToolUnionParam{OfFunction: &fn})
		} else if tool.OfWebSearch != nil {
			out = append(out, tool)
		} else {
			return nil, chatgpt.Failure("subscription_sharing_unsupported_capability")
		}
	}
	if len(functions) > 0 {
		out = append(out, oresponses.ToolUnionParam{OfNamespace: &oresponses.NamespaceToolParam{Name: chatGPTToolNamespace, Description: "Redeven tools", Tools: functions}})
	}
	return out, nil
}

func canonicalResponsesInput(items oresponses.ResponseInputParam, namespace string) ([]json.RawMessage, error) {
	out := make([]json.RawMessage, 0, len(items))
	for _, item := range items {
		if namespace != "" && item.OfFunctionCall != nil {
			call := *item.OfFunctionCall
			call.Namespace = param.NewOpt(namespace)
			item.OfFunctionCall = &call
		}
		raw, err := encodeResponsesHistoryItem(item)
		if err != nil {
			return nil, err
		}
		out = append(out, raw)
	}
	return out, nil
}

func encodeResponsesHistoryItem(item oresponses.ResponseInputItemUnionParam) ([]byte, error) {
	call := item.OfFunctionCallOutput
	if call == nil || call.Output.OfResponseFunctionCallOutputItemArray == nil {
		return json.Marshal(item)
	}
	parts := call.Output.OfResponseFunctionCallOutputItemArray
	encoded := make([]json.RawMessage, 0, len(parts))
	for _, part := range parts {
		raw, err := part.MarshalJSON()
		if err != nil {
			return nil, err
		}
		encoded = append(encoded, raw)
	}
	metadata := *call
	metadata.Output = oresponses.ResponseInputItemFunctionCallOutputOutputUnionParam{OfString: param.NewOpt("")}
	item.OfFunctionCallOutput = &metadata
	fields, err := sdkWireFields(item)
	if err != nil {
		return nil, err
	}
	fields["output"], err = wirejson.Append(nil, encoded, wirejson.TrustRawMessage)
	if err != nil {
		return nil, err
	}
	return fields.encode()
}

// Native history and its published envelope are owned by Floret.
// SDK union values are much larger than their wire items. Convert bounded
// batches of whole messages, preserving order, namespaces and system text.
// Floret still validates the complete native sequence before any dispatch.
func (p *openAIProvider) canonicalResponseMessages(messages []Message, aliases providerToolContract) ([]json.RawMessage, string, error) {
	namespace := ""
	if p.chatGPT {
		namespace = chatGPTToolNamespace
	}
	out := make([]json.RawMessage, 0, len(messages)+1)
	var prompts []string
	for batch := range slices.Chunk(messages, 512) {
		items, system, err := buildOpenAIResponsesInput(batch, aliases, false)
		if err != nil {
			return nil, "", err
		}
		encoded, err := canonicalResponsesInput(items, namespace)
		if err != nil {
			return nil, "", err
		}
		out = append(out, encoded...)
		if system != "" {
			prompts = append(prompts, system)
		}
	}
	return out, strings.Join(prompts, "\n\n"), nil
}

func (p *openAIProvider) prepareResponsesHistory(req ModelGatewayRequest, canonical []json.RawMessage, aliases providerToolContract) (*flprovider.ResponsesHistory, error) {
	options := flprovider.ResponsesHistoryOptions{Kind: responsesNativeStateKind, ID: req.Model}
	if p.chatGPT {
		options.Kind, options.FunctionNamespace = chatGPTStateKind, chatGPTToolNamespace
	}
	var previous *flprovider.State
	if state := req.PreviousState; state != nil {
		// Published API-key states contain only an ID. Keep their existing explicit
		// continuation behavior; they contain no native bytes to reconstruct. New
		// responses always publish the upstream-owned complete native envelope.
		if !p.chatGPT && state.Kind == providerContinuationKindOpenAIResponses {
			if state.ID == "" || len(state.Attributes) != 0 || state.ReusePolicy != flprovider.StateReuseExactSurface {
				return nil, &providerValidationError{code: responseHistoryPreparationFailed}
			}
		} else {
			previous = &flprovider.State{Kind: state.Kind, ID: state.ID, ReusePolicy: state.ReusePolicy, Attributes: state.Attributes}
		}
	}
	if req.Compaction && previous != nil {
		// Only Floret can verify the original binding. The candidate and directive
		// are new messages, never part of the provider's prior visible output.
		render := func(messages []Message) ([]json.RawMessage, error) {
			raw, _, err := p.canonicalResponseMessages(messages, aliases)
			return raw, err
		}
		consumed, err := render(req.CompactionConsumed)
		if err != nil {
			return nil, err
		}
		fragmented, err := render(req.CompactionFragmented)
		if err != nil {
			return nil, err
		}
		history, err := options.PrepareCompaction(canonical, consumed, fragmented, previous)
		if err != nil {
			return nil, &providerValidationError{code: responseHistoryPreparationFailed, cause: err}
		}
		return history, nil
	}
	history, err := flprovider.PrepareResponsesHistory(options, canonical, previous)
	if err != nil {
		return nil, &providerValidationError{code: responseHistoryPreparationFailed, cause: err}
	}
	return history, nil
}

func responsesWireFields(params oresponses.ResponseNewParams, history *flprovider.ResponsesHistory) (frozenWireFields, error) {
	if history == nil {
		return sdkWireFields(params)
	}
	params.Input = oresponses.ResponseNewParamsInputUnion{}
	fields, err := sdkWireFields(params)
	if err != nil {
		return nil, err
	}
	// Floret has already validated and normalized these SDK and native replay items.
	input := history.Input()
	size := 2
	for _, item := range input {
		size += len(item) + 1
	}
	fields["input"], err = wirejson.Append(make([]byte, 0, size), input, wirejson.TrustRawMessage)
	return fields, err
}

const responsesNativeStateKind = "openai_responses_native_v1"

func (p *openAIProvider) responsesState(history *flprovider.ResponsesHistory, result ModelGatewayResult, completed oresponses.Response, aliases providerToolContract) (*ModelGatewayState, error) {
	parts := []ContentPart{}
	for _, call := range result.ToolCalls {
		raw, err := json.Marshal(call.Args)
		if err != nil {
			return nil, err
		}
		parts = append(parts, ContentPart{Type: "tool_call", ToolCallID: call.ID, ToolName: call.Name, ArgsJSON: string(raw)})
	}
	calls, _, err := buildOpenAIInput([]Message{{Role: "assistant", Content: parts}}, aliases)
	if err != nil {
		return nil, err
	}
	namespace := ""
	if p.chatGPT {
		namespace = chatGPTToolNamespace
	}
	callItems, err := canonicalResponsesInput(calls, namespace)
	if err != nil {
		return nil, err
	}
	output := []json.RawMessage{}
	for _, item := range completed.Output {
		raw := json.RawMessage(item.RawJSON())
		if !json.Valid(raw) {
			return nil, &providerValidationError{code: responseOutputInvalid}
		}
		output = append(output, raw)
	}
	if len(output) == 0 {
		return nil, &providerValidationError{code: responseOutputMissing}
	}
	state, err := history.CommitAssistant(completed.ID, result.Text, callItems, output)
	if err != nil {
		return nil, &providerValidationError{code: responseHistoryCommitFailed, cause: err}
	}
	return &ModelGatewayState{Kind: state.Kind, ID: state.ID, ReusePolicy: state.ReusePolicy, Attributes: state.Attributes}, nil
}

type responsesStreamContext struct {
	Request ModelGatewayRequest
	History *flprovider.ResponsesHistory
}
