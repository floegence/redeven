package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	flprovider "github.com/floegence/floret/v7/provider"
	fltools "github.com/floegence/floret/v7/tools"
)

func TestPreparedImageWireMatchesCompleteSchemaOrdering(t *testing.T) {
	imageURL := "data:image/png;base64," + strings.Repeat("AB+/", 32768)
	for _, declarations := range []string{"", `[]`, `[{"type":"namespace","name":"local","tools":[{"type":"function","name":"edit","parameters":{"properties":{"content":{},"file_path":{}},"required":["file_path","content"]}}]}]`} {
		body := map[string]any{"input": []any{map[string]any{"role": "user", "content": []any{map[string]string{"type": "input_image", "image_url": imageURL}}}}, "stream": false, "extra": "<&>\n", "extra<&>\u2028": json.RawMessage(` { "escaped": "<&>", "n": 9007199254740993 } `)}
		if declarations != "" {
			body["tools"] = json.RawMessage(declarations)
		}
		prepared, err := newPreparedModelWire("openai", "gpt-4o", flprovider.RequestFormatOpenAIResponses, body, ModelGatewayRequest{}, providerToolContract{}, nil)
		if err != nil {
			t.Fatal(err)
		}
		body["stream"] = true
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		want, err := flprovider.OrderToolSchemas(flprovider.RequestFormatOpenAIResponses, raw)
		if err != nil || !bytes.Equal(prepared.payload, want) {
			t.Fatalf("prepared request differs from full-envelope ordering: %v", err)
		}
		limited, err := prepared.withMaxOutputTokens(t.Context(), 321)
		if err != nil {
			t.Fatal(err)
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(want, &fields); err != nil {
			t.Fatal(err)
		}
		fields["max_output_tokens"] = json.RawMessage("321")
		refitted, err := json.Marshal(fields)
		if err != nil || !bytes.Equal(refitted, limited.(*preparedModelWire).payload) || !bytes.Equal(prepared.payload, want) {
			t.Fatalf("refit changed frozen SDK content: %v", err)
		}
	}
}

func TestStrictToolRequiredOrderPreservesDeclaredProperties(t *testing.T) {
	for _, strict := range []bool{false, true} {
		raw := json.RawMessage(`{"type":"object","properties":{"content":{"type":"string"},"file_path":{"type":"string"},"z":{"type":["string","null"]},"a":{"type":"boolean"}},"required":["file_path","content"],"additionalProperties":false}`)
		defs, aliases, err := prepareOpenAIToolSchemas([]ToolDef{{Name: "file_write", InputSchema: raw, Strict: true}}, strict)
		if err != nil {
			t.Fatal(err)
		}
		var schema struct{ Required []string }
		if err := json.Unmarshal(defs[0].InputSchema, &schema); err != nil {
			t.Fatal(err)
		}
		want := []string{"file_path", "content"}
		if strict {
			want = append(want, "a", "z")
		}
		if !reflect.DeepEqual(schema.Required, want) {
			t.Fatalf("strict=%v required=%v want=%v", strict, schema.Required, want)
		}
		if strict {
			restored := aliases.restoreArguments("file_write", map[string]any{"file_path": "a.txt", "content": "body", "a": nil, "z": nil})
			if _, ok := restored["a"]; ok {
				t.Fatal("adapter-added null did not restore omission")
			}
			if _, ok := restored["z"]; !ok {
				t.Fatal("declared nullable value lost")
			}
		}
		if !bytes.Equal(raw, json.RawMessage(`{"type":"object","properties":{"content":{"type":"string"},"file_path":{"type":"string"},"z":{"type":["string","null"]},"a":{"type":"boolean"}},"required":["file_path","content"],"additionalProperties":false}`)) {
			t.Fatal("caller schema mutated")
		}
	}
}

func TestFileToolSchemasKeepDeclaredOrderAcrossStrictAndFrozenReplay(t *testing.T) {
	for _, def := range builtInToolDefinitions() {
		if def.Name != "file_write" {
			continue
		}
		// Transport-only target selection is removed by the existing runtime surface.
		var schema map[string]any
		if err := json.Unmarshal(def.InputSchema, &schema); err != nil {
			t.Fatal(err)
		}
		delete(schema["properties"].(map[string]any), "target_id")
		var err error
		def.InputSchema, err = json.Marshal(schema)
		if err != nil {
			t.Fatal(err)
		}
		def.Strict = true
		for _, strict := range []bool{false, true} {
			defs, _, err := prepareOpenAIToolSchemas([]ToolDef{def}, strict)
			if err != nil {
				t.Fatal(err)
			}
			if err = json.Unmarshal(defs[0].InputSchema, &schema); err != nil {
				t.Fatal(err)
			}
			order, err := fltools.InputPropertyOrder(schema)
			if err != nil {
				t.Fatal(err)
			}
			want := []string{"file_path", "content"}
			if !reflect.DeepEqual(order, want) {
				t.Fatalf("%s strict=%v order=%v", def.Name, strict, order)
			}
			var sent []byte
			params := map[string]any{"input": []any{map[string]any{"role": "user", "content": "edit"}}, "tools": []any{map[string]any{"type": "function", "name": "file_write", "parameters": schema}}}
			prepared, err := newPreparedModelWire("openai", "gpt-4o", flprovider.RequestFormatOpenAIResponses, params, ModelGatewayRequest{}, providerToolContract{}, func(_ context.Context, _ ModelGatewayRequest, raw []byte, _ func(StreamEvent)) (ModelGatewayResult, error) {
				sent = bytes.Clone(raw)
				return ModelGatewayResult{}, nil
			})
			if err != nil {
				t.Fatal(err)
			}
			frozen := bytes.Clone(prepared.payload)
			if !bytes.Contains(frozen, []byte(`"properties":{"file_path":`)) {
				t.Fatalf("final wire order: %s", frozen)
			}
			replay, err := prepared.replay(t.Context(), flprovider.Request{})
			if err != nil {
				t.Fatal(err)
			}
			if _, err = replay.StreamTurn(t.Context(), nil); err != nil || !bytes.Equal(frozen, sent) {
				t.Fatalf("retry changed wire: %v", err)
			}
			if err = prepared.Close(); err != nil {
				t.Fatal(err)
			}
		}
	}
}
