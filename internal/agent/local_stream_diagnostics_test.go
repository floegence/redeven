package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"testing"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
)

func TestLocalStreamDiagnosticsReportsBurstWithoutPayload(t *testing.T) {
	var output bytes.Buffer
	diagnostics := localStreamDiagnostics{log: slog.New(slog.NewJSONHandler(&output, nil)), channel: "channel"}
	private := errors.New("sensitive request payload")
	for range 599 {
		diagnostics.failure("dispatch", private)
	}
	handler := diagnostics.observe("terminal", func(context.Context, flowersec.IncomingStream) error { return context.Canceled })
	if err := handler(t.Context(), flowersec.IncomingStream{}); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	diagnostics.flush(true)
	diagnostics.failure("dispatch", private)
	diagnostics.flush(true)
	var record struct {
		Failures map[string]int `json:"errors_since_report"`
		Opened   map[string]int `json:"observed_handler_opens_total"`
		Active   int            `json:"observed_handlers_active"`
	}
	if err := json.Unmarshal(output.Bytes(), &record); err != nil {
		t.Fatal(err)
	}
	if record.Failures["dispatch:unspecified"] != 599 || record.Failures["terminal:canceled"] != 1 || record.Opened["terminal"] != 1 || record.Active != 0 || bytes.Contains(output.Bytes(), []byte(private.Error())) {
		t.Fatal("incorrect or sensitive diagnostics", output.String())
	}
}
