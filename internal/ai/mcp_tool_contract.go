package ai

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"

	"github.com/google/jsonschema-go/jsonschema"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func resolveMCPOutputSchema(raw json.RawMessage) (*jsonschema.Resolved, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	if len(raw) > 32<<10 {
		return nil, errors.New("MCP output schema exceeds the definition limit")
	}
	var schema jsonschema.Schema
	if err := json.Unmarshal(raw, &schema); err != nil {
		return nil, errors.New("MCP output schema is invalid")
	}
	// No loader: schemas cannot fetch arbitrary URLs or files while validating.
	resolved, err := schema.Resolve(nil)
	if err != nil {
		return nil, errors.New("MCP output schema cannot be resolved locally")
	}
	return resolved, nil
}

func discoveredMCPTool(tool *mcp.Tool) (mcpToolRecord, error) {
	if tool == nil {
		return mcpToolRecord{}, errors.New("MCP returned an empty tool definition")
	}
	record := mcpToolRecord{Name: tool.Name, Description: tool.Description}
	var err error
	record.Schema, err = json.Marshal(tool.InputSchema)
	if err != nil {
		return record, errors.New("MCP input schema is invalid")
	}
	if tool.OutputSchema != nil {
		record.OutputSchema, err = json.Marshal(tool.OutputSchema)
		if err != nil {
			return record, errors.New("MCP output schema is invalid")
		}
	}
	return record, validateMCPTools([]mcpToolRecord{record})
}

func equalMCPSchema(left, right json.RawMessage) bool {
	if len(left) == 0 || len(right) == 0 {
		return len(left) == len(right)
	}
	var a, b any
	return json.Unmarshal(left, &a) == nil && json.Unmarshal(right, &b) == nil && reflect.DeepEqual(a, b)
}

func verifyMCPToolContract(ctx context.Context, session *mcp.ClientSession, selected mcpToolRecord) error {
	count := 0
	found := false
	for tool, err := range discoveredMCPTools(ctx, session) {
		count++
		if err != nil || count > 128 {
			return errors.New("MCP tool contract could not be verified before execution")
		}
		if tool == nil || tool.Name != selected.Name {
			continue
		}
		current, err := discoveredMCPTool(tool)
		if err != nil || found || current.Description != selected.Description || !equalMCPSchema(current.Schema, selected.Schema) || !equalMCPSchema(current.OutputSchema, selected.OutputSchema) {
			return errors.New("MCP tool contract changed; check the connection and select the tool again")
		}
		found = true
	}
	if !found {
		return errors.New("MCP tool is no longer available")
	}
	return nil
}

func validateMCPToolArguments(tool mcpToolRecord, args map[string]any) error {
	var schema jsonschema.Schema
	if json.Unmarshal(tool.Schema, &schema) != nil {
		return errors.New("MCP input schema is invalid")
	}
	resolved, err := schema.Resolve(nil)
	if err != nil {
		return errors.New("MCP input schema cannot be resolved locally")
	}
	raw, err := json.Marshal(args)
	var normalized any
	if err != nil || len(raw) > 1<<20 || json.Unmarshal(raw, &normalized) != nil || resolved.Validate(normalized) != nil {
		return errors.New("MCP arguments do not satisfy the selected tool schema")
	}
	return nil
}

func validateMCPToolOutput(tool mcpToolRecord, result *mcp.CallToolResult) error {
	if result == nil {
		return errors.New("MCP tool returned no result; inspect current state before another action")
	}
	if result.IsError || len(tool.OutputSchema) == 0 {
		return nil
	}
	schema, err := resolveMCPOutputSchema(tool.OutputSchema)
	if err == nil && result.StructuredContent != nil {
		// Normalize SDK values to JSON; validation must not depend on Go types.
		raw, encodeErr := json.Marshal(result.StructuredContent)
		var value any
		if encodeErr == nil && json.Unmarshal(raw, &value) == nil && schema.Validate(value) == nil {
			return nil
		}
	}
	return errors.New("MCP tool completed, but its structured result violates the declared output schema; inspect current state before another action")
}
