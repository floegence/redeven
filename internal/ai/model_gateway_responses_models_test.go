package ai

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/floegence/redeven/internal/config"
)

func TestOpenAIModelsUseResponsesWithToolsAndReviewedEffort(t *testing.T) {
	for _, tc := range []struct {
		model string
		level config.AIReasoningLevel
	}{
		{"gpt-6.1-terra", config.AIReasoningLevelOff},
		{"gpt-6.1-terra", config.AIReasoningLevelMax},
		{"gpt-6.2-sol", config.AIReasoningLevelMax},
		{"gpt-6.2-astra", config.AIReasoningLevelMax},
		{"gpt-6.3-astra", config.AIReasoningLevelMax},
	} {
		t.Run(tc.model+"/"+string(tc.level), func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body struct {
					Model     string `json:"model"`
					Reasoning struct {
						Effort string `json:"effort"`
					} `json:"reasoning"`
					Tools []map[string]any `json:"tools"`
				}
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Error(err)
					return
				}
				want := string(tc.level)
				if tc.level == config.AIReasoningLevelOff {
					want = "none"
				}
				if r.URL.Path != "/v1/responses" || body.Model != tc.model || body.Reasoning.Effort != want || len(body.Tools) != 1 || body.Tools[0]["type"] != "function" {
					t.Errorf("unsupported tool request: %s %+v", r.URL.Path, body)
				}
				w.Header().Set("Content-Type", "text/event-stream")
				fmt.Fprint(w, "data: {\"type\":\"response.completed\",\"response\":{\"id\":\"terra-response\",\"status\":\"completed\",\"output\":[{\"type\":\"message\",\"id\":\"answer\",\"role\":\"assistant\",\"content\":[{\"type\":\"output_text\",\"text\":\"Verified\",\"annotations\":[]}]}]}}\n\n")
			}))
			defer server.Close()
			gateway, err := newProviderAdapter("openai", server.URL+"/v1", "fixture", nil)
			if err != nil {
				t.Fatal(err)
			}
			result, err := gateway.StreamTurn(t.Context(), ModelGatewayRequest{
				Model: tc.model, Protocol: config.AIProviderProtocol("openai", config.AIWebSearchDisabled), Tools: []ToolDef{strictFixtureTool()},
				Messages: []Message{{Role: "user", Content: []ContentPart{{Type: "text", Text: "Verify the model"}}}},
				ProviderControls: ProviderControls{
					ReasoningSelection:  config.AIReasoningSelection{Level: tc.level},
					ReasoningCapability: config.AIReasoningCapabilityForModel("openai", tc.model),
				},
			}, nil)
			if err != nil || result.Text != "Verified" {
				t.Fatalf("response = %q, error = %v", result.Text, err)
			}
		})
	}
}
