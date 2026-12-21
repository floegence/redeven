package ai

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"sync"

	flprovider "github.com/floegence/floret/v7/provider"
	wirejson "github.com/segmentio/encoding/json"
)

type frozenWireFields map[string]json.RawMessage

func readFrozenWireFields(raw []byte) (frozenWireFields, error) {
	var fields frozenWireFields
	rest, err := wirejson.Parse(raw, &fields, wirejson.DontCopyRawMessage)
	if err != nil {
		return nil, err
	}
	if len(rest) != 0 || fields == nil {
		return nil, errors.New("expected one frozen request object")
	}
	return fields, nil
}

func (fields frozenWireFields) encode() ([]byte, error) {
	size := 2
	for key, raw := range fields {
		size += len(key) + len(raw) + 4
	}
	return wirejson.Append(make([]byte, 0, size), map[string]json.RawMessage(fields), wirejson.SortMapKeys|wirejson.EscapeHTML|wirejson.TrustRawMessage)
}

type preparedModelWire struct {
	request                               ModelGatewayRequest
	measurementForRequest                 func(ModelGatewayRequest) string
	measurementIdentity                   string
	measurementFormat                     flprovider.RequestFormat
	measurementProvider, measurementModel string
	mu                                    sync.Mutex
	consumed                              bool
	outputField                           string
	countInput                            func(context.Context, []byte) (int64, bool)
	payload                               []byte
	estimate                              flprovider.TokenEstimate
	fingerprint                           string
	execute                               func(context.Context, ModelGatewayRequest, []byte, func(StreamEvent)) (ModelGatewayResult, error)
}

// Freeze the SDK-rendered body once. Estimation and dispatch use these exact
// bytes, including tool aliases, reasoning controls and restored signatures.
func sdkWireFields(params any) (frozenWireFields, error) {
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, err
	}
	return readFrozenWireFields(raw)
}

func newPreparedModelWire(providerType, model string, format flprovider.RequestFormat, params any, req ModelGatewayRequest, aliases providerToolContract, execute func(context.Context, ModelGatewayRequest, []byte, func(StreamEvent)) (ModelGatewayResult, error)) (*preparedModelWire, error) {
	body, err := sdkWireFields(params)
	if err != nil {
		return nil, err
	}
	return prepareModelWireFields(providerType, model, format, body, req, aliases, execute)
}

func prepareModelWireFields(providerType, model string, format flprovider.RequestFormat, body frozenWireFields, req ModelGatewayRequest, aliases providerToolContract, execute func(context.Context, ModelGatewayRequest, []byte, func(StreamEvent)) (ModelGatewayResult, error)) (*preparedModelWire, error) {
	body["stream"] = json.RawMessage("true")
	if tools, ok := body["tools"]; ok {
		envelope := map[string]json.RawMessage{"tools": tools}
		toolPayload, err := json.Marshal(envelope)
		if err != nil {
			return nil, err
		}
		ordered, err := flprovider.OrderToolSchemas(format, toolPayload)
		if err != nil {
			return nil, err
		}
		if err := json.Unmarshal(ordered, &envelope); err != nil {
			return nil, err
		}
		body["tools"] = envelope["tools"]
	}
	raw, err := body.encode()
	if err != nil {
		return nil, err
	}
	if err := flprovider.CheckRequestBytes(raw, flowerModelRequestMaxBytes); err != nil {
		return nil, err
	}
	estimate, err := flprovider.EstimateRenderedRequest(flprovider.RenderedRequest{Provider: providerType, Model: model, Format: format, Payload: raw, Attribution: renderedContextAttribution(format, raw, req, aliases)})
	if err != nil {
		return nil, err
	}
	field := "max_tokens"
	if format == flprovider.RequestFormatOpenAIResponses {
		field = "max_output_tokens"
	} else if _, ok := body["max_completion_tokens"]; ok {
		field = "max_completion_tokens"
	}
	return &preparedModelWire{request: req, outputField: field, payload: raw, estimate: estimate, fingerprint: fmt.Sprintf("sha256:%x", sha256.Sum256(raw)), execute: execute}, nil
}
func (p *preparedModelWire) TokenEstimate() flprovider.TokenEstimate {
	return cloneModelTokenEstimate(p.estimate)
}
func (p *preparedModelWire) RenderedPayloadFingerprint() string { return p.fingerprint }
func (p *preparedModelWire) CountPreparedInput(ctx context.Context) (int64, bool) {
	p.mu.Lock()
	used, count, body := p.consumed, p.countInput, p.payload
	p.mu.Unlock()
	if used || count == nil {
		return 0, false
	}
	return count(ctx, body)
}
func (p *preparedModelWire) StreamTurn(ctx context.Context, onEvent func(StreamEvent)) (ModelGatewayResult, error) {
	p.mu.Lock()
	execute, payload := p.execute, p.payload
	consumed := p.consumed
	p.consumed = true
	p.mu.Unlock()
	if consumed || execute == nil {
		return ModelGatewayResult{}, errors.New("prepared provider request already used or closed")
	}
	return execute(ctx, p.request, payload, onEvent)
}
func (p *preparedModelWire) Close() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.consumed = true
	return nil
}

// Replay retains the exact rendered body and rebinds execution identity. Closing
// a single-use handle releases its execution right, not its frozen model input.
func (p *preparedModelWire) replay(ctx context.Context, next flprovider.Request) (preparedModelGatewayTurn, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	req := p.request
	req.AttemptID = next.AttemptID
	req.AttemptEpoch = next.AttemptEpoch
	measurement := p.measurementIdentity
	if p.measurementForRequest != nil {
		measurement = p.measurementForRequest(req)
	}
	return &preparedModelWire{request: req, measurementForRequest: p.measurementForRequest, measurementIdentity: measurement, measurementFormat: p.measurementFormat, measurementProvider: p.measurementProvider, measurementModel: p.measurementModel, outputField: p.outputField, payload: bytes.Clone(p.payload), estimate: p.estimate, fingerprint: p.fingerprint, execute: p.execute}, nil
}

func (p *preparedModelWire) withMaxOutputTokens(ctx context.Context, limit int64) (preparedModelGatewayTurn, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if limit <= 0 {
		return nil, errors.New("output limit must be positive")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.consumed {
		return nil, errors.New("prepared wire already used or closed")
	}
	body, err := readFrozenWireFields(p.payload)
	if err != nil {
		return nil, err
	}
	body[p.outputField], _ = json.Marshal(limit)
	raw, err := body.encode()
	if err != nil {
		return nil, err
	}
	if err := flprovider.CheckRequestBytes(raw, flowerModelRequestMaxBytes); err != nil {
		return nil, err
	}
	return &preparedModelWire{request: p.request, measurementForRequest: p.measurementForRequest, measurementIdentity: p.measurementIdentity, measurementFormat: p.measurementFormat, measurementProvider: p.measurementProvider, measurementModel: p.measurementModel, outputField: p.outputField, payload: raw, estimate: p.estimate, fingerprint: fmt.Sprintf("sha256:%x", sha256.Sum256(raw)), execute: p.execute}, nil
}

func cloneModelTokenEstimate(value flprovider.TokenEstimate) flprovider.TokenEstimate {
	value.Characters = value.Characters.Clone()
	if value.Breakdown.Details != nil {
		details := *value.Breakdown.Details
		details.Items = append(details.Items[:0:0], details.Items...)
		value.Breakdown.Details = &details
	}
	return value
}

func (p *preparedModelWire) renderedMeasurement() flprovider.RenderedRequest {
	return flprovider.RenderedRequest{Provider: p.measurementProvider, Model: p.measurementModel, Format: p.measurementFormat, Payload: p.payload}
}
func (p *preparedModelWire) InputMeasurementPrefix() flprovider.MeasurementPrefix {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.measurementIdentity == "" {
		return flprovider.MeasurementPrefix{}
	}
	prefix, _ := flprovider.RenderedMeasurementPrefix(p.renderedMeasurement(), p.measurementIdentity, "input")
	return prefix
}
func (p *preparedModelWire) MeasurementSuffix(prefix flprovider.MeasurementPrefix) ([]byte, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return flprovider.RenderedMeasurementSuffix(p.renderedMeasurement(), p.measurementIdentity, prefix)
}
