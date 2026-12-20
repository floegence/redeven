package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	openai "github.com/openai/openai-go/v3"
)

func TestToolArgumentCorrectionFailureUsesSafeTypedReason(t *testing.T) {
	for _, failure := range []*flruntime.ThreadTurnFailure{
		{Code: flruntime.ThreadTurnFailureToolDispatch, Message: "tool argument correction exhausted", Reason: "tool_argument_correction_exhausted"},
		{Code: flruntime.ThreadTurnFailureControlError, Message: "control argument correction exhausted: Tool user_ask was called with invalid arguments: PRIVATE_COMMAND secret=PRIVATE_KEY. Rewrite the input to match the schema.", Reason: "tool_argument_correction_exhausted"},
	} {
		code, message := projectFloretTurnFailure(failure, runErrorCodeFloretEngineFailed)
		if code != "floret_tool_argument_correction_exhausted" || !strings.Contains(message, "Rejected calls did not execute") {
			t.Fatalf("code=%s message=%s", code, message)
		}
		detail := scopedFailureDetail(failure, "thread-safe", "turn-safe", "run-safe")
		var fields map[string]string
		if err := json.Unmarshal([]byte(detail), &fields); err != nil {
			t.Fatal(err)
		}
		if len(fields) != 6 || fields["reason"] != string(failure.Reason) || fields["failure_code"] != string(failure.Code) || fields["thread_id"] != "thread-safe" || fields["turn_id"] != "turn-safe" || fields["run_id"] != "run-safe" {
			t.Fatalf("detail=%s", detail)
		}
		if strings.Contains(message+detail, "PRIVATE") {
			t.Fatal("raw validation details leaked")
		}
		failure.Reason = ""
		generic, _ := projectFloretTurnFailure(failure, runErrorCodeFloretEngineFailed)
		if generic == code {
			t.Fatal("product guessed correction reason from raw text")
		}
	}
}

type timeoutNetError struct{}

func (timeoutNetError) Error() string   { return "dial timeout" }
func (timeoutNetError) Timeout() bool   { return true }
func (timeoutNetError) Temporary() bool { return true }

var _ net.Error = timeoutNetError{}

func TestContextPrefixDriftHasSpecificSafePresentation(t *testing.T) {
	code, message := projectFloretTurnFailure(&flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureContextPrefixDrift, Message: "PRIVATE history source"}, runErrorCodeFloretEngineFailed)
	if code != "floret_context_prefix_drift" || !strings.Contains(message, "context") || strings.Contains(message, "PRIVATE") {
		t.Fatalf("code=%s message=%s", code, message)
	}
}

func TestClassifyRunFailureCodeProviderErrors(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		err  error
		want string
	}{
		{name: "openai unauthorized", err: &openai.Error{StatusCode: http.StatusUnauthorized}, want: runErrorCodeProviderAuthFailed},
		{name: "openai forbidden", err: &openai.Error{StatusCode: http.StatusForbidden}, want: runErrorCodeProviderAuthFailed},
		{name: "openai rate limit", err: &openai.Error{StatusCode: http.StatusTooManyRequests}, want: runErrorCodeProviderRateLimited},
		{name: "openai model unavailable", err: &openai.Error{StatusCode: http.StatusNotFound}, want: runErrorCodeProviderModelUnavailable},
		{name: "openai server unavailable", err: &openai.Error{StatusCode: http.StatusBadGateway}, want: runErrorCodeProviderServerError},
		{name: "DeepSeek invalid request", err: &flprovider.ProviderHTTPError{Provider: "DeepSeek", StatusCode: http.StatusBadRequest, Code: "invalid_request_error", Message: "invalid schema"}, want: runErrorCodeProviderRequestInvalid},
		{name: "provider rejected request", err: &flprovider.ProviderHTTPError{Provider: "DeepSeek", StatusCode: http.StatusUnprocessableEntity, Code: "rejected", Message: "rejected"}, want: runErrorCodeProviderRequestRejected},
		{
			name: "openai compatible wrapped server unavailable",
			err:  errors.New(`POST "https://api.deepseek.com/chat/completions": 502 Bad Gateway {"error":{"message":"unavailable"}}`),
			want: runErrorCodeProviderServerError,
		},
		{name: "missing key", err: errors.New("missing api key for provider"), want: runErrorCodeProviderMissingKey},
		{name: "network timeout", err: timeoutNetError{}, want: runErrorCodeProviderRequestTimeout},
		{name: "context timeout", err: context.DeadlineExceeded, want: runErrorCodeProviderRequestTimeout},
		{name: "provider stream eof", err: errors.New("unexpected EOF"), want: runErrorCodeProviderStreamInterrupted},
		{name: "typed model gateway contract", err: &modelGatewayContractError{ToolCallIndex: 0, MissingFields: []string{"args"}}, want: runErrorCodeModelGatewayContract},
		{name: "historical model gateway contract", err: errors.New("flower tool call requires id, name, and args"), want: runErrorCodeModelGatewayContract},
		{name: "current model gateway contract", err: errors.New("Redi tool call requires id, name, and args"), want: runErrorCodeModelGatewayContract},
		{name: "unknown tool text preserves fallback", err: errors.New(`provider returned unregistered tool name "web_search"`), want: runErrorCodeFloretEngineFailed},
		{name: "floret effect authorization rejection", err: errors.New("effect is unauthorized"), want: runErrorCodeFloretEngineFailed},
		{name: "floret wrapped effect authorization rejection", err: errors.New("floret effect is unauthorized: effect is unauthorized"), want: runErrorCodeFloretEngineFailed},
		{name: "floret active turn admission", err: errors.New("thread already has an active turn"), want: runErrorCodeFloretAdmissionBlocked},
		{name: "floret authority consistency", err: errors.New("floret authority state is corrupt: session tree authority state is corrupt"), want: runErrorCodeFloretAuthorityConsistency},
		{name: "current runtime facts unavailable", err: flruntime.ErrModelContextUnavailable, want: runErrorCodeModelContextUnavailable},
		{name: "unknown preserves fallback", err: errors.New("other failure"), want: runErrorCodeFloretEngineFailed},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := classifyRunFailureCode(tt.err, runErrorCodeFloretEngineFailed)
			if got == runErrorCodeFloretEngineFailed {
				got = historicalRunFailureCode(tt.err.Error(), got)
			}
			if got != tt.want {
				t.Fatalf("classifyRunFailureCode() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestUserFacingRunErrorHidesFloretWrapperWhenProviderCodeExists(t *testing.T) {
	t.Parallel()

	msg := userFacingRunError(runErrorCodeProviderAuthFailed, "Floret hosted turn failed")
	if msg == "" {
		t.Fatalf("userFacingRunError returned empty message")
	}
	if msg == "Floret hosted turn failed" {
		t.Fatalf("userFacingRunError exposed internal Floret wrapper")
	}
}

func TestUserFacingRunErrorPresentsProviderStreamInterruption(t *testing.T) {
	t.Parallel()

	msg := userFacingRunError(runErrorCodeProviderStreamInterrupted, "unexpected EOF")
	if msg == "" {
		t.Fatalf("userFacingRunError returned empty message")
	}
	lower := strings.ToLower(msg)
	if strings.Contains(lower, "floret") || strings.Contains(lower, "orchestration") {
		t.Fatalf("msg=%q should not blame Floret orchestration", msg)
	}
	if !strings.Contains(lower, "provider") || !strings.Contains(lower, "stream") {
		t.Fatalf("msg=%q, want provider stream-oriented presentation", msg)
	}
}

func TestUserFacingRunErrorPresentsFloretAdmissionBlocked(t *testing.T) {
	t.Parallel()

	msg := userFacingRunError(runErrorCodeFloretAdmissionBlocked, "thread already has an active turn")
	if msg == "" {
		t.Fatalf("userFacingRunError returned empty message")
	}
	lower := strings.ToLower(msg)
	if !strings.Contains(lower, "active turn") || !strings.Contains(lower, "recovery") {
		t.Fatalf("msg=%q, want active turn recovery presentation", msg)
	}
}

func TestUserFacingRunErrorPresentsFloretControlContractFailure(t *testing.T) {
	t.Parallel()

	msg := userFacingRunError(runErrorCodeFloretControlContract, "invalid control signal shape")
	lower := strings.ToLower(msg)
	if strings.Contains(lower, "shape") {
		t.Fatalf("msg=%q exposed provider contract details", msg)
	}
	if !strings.Contains(lower, "valid question") || !strings.Contains(lower, "preserved") || !strings.Contains(lower, "retry") {
		t.Fatalf("msg=%q, want a preserved reply and actionable question-generation failure", msg)
	}
}

func TestUserFacingRunErrorPresentsModelGatewayContractFailure(t *testing.T) {
	t.Parallel()

	msg := userFacingRunError(runErrorCodeModelGatewayContract, "Redi tool call requires id, name, and args")
	lower := strings.ToLower(msg)
	if strings.Contains(lower, "requires id") || strings.Contains(lower, "flower tool call") {
		t.Fatalf("msg=%q exposed internal model gateway contract details", msg)
	}
	if !strings.Contains(lower, "model source") || !strings.Contains(lower, "no tool was run") {
		t.Fatalf("msg=%q, want model-source integrity presentation", msg)
	}
}

func TestUserFacingRunErrorHidesAuthorityFailureDetails(t *testing.T) {
	t.Parallel()

	msg := userFacingRunError(runErrorCodeFloretAuthorityConsistency, "floret authority state is corrupt")
	lower := strings.ToLower(msg)
	if strings.Contains(lower, "authority state is corrupt") || strings.Contains(lower, "session tree") {
		t.Fatalf("msg=%q exposed authority internals", msg)
	}
	if !strings.Contains(lower, "saved reply or tool result") || !strings.Contains(lower, "did not rerun") || !strings.Contains(lower, "completed actions") {
		t.Fatalf("msg=%q, want safe result-consistency guidance", msg)
	}
}

func TestFinalResponseOwnershipUsesConsistencyNotStorage(t *testing.T) {
	const message = "floret authority state is corrupt: final response is outside its canonical turn"
	for _, category := range []flruntime.ThreadTurnFailureCode{flruntime.ThreadTurnFailureStorage, flruntime.ThreadTurnFailureEngineContract} {
		failure := &flruntime.ThreadTurnFailure{Code: category, Message: message, Reason: flruntime.ThreadTurnFailureFinalResponseOwnership}
		code, text := projectFloretTurnFailure(failure, "")
		if code != runErrorCodeFloretAuthorityConsistency || strings.Contains(text, "disk") || !strings.Contains(canonicalFailureDetail(failure), string(failure.Reason)) {
			t.Fatalf("%s: %s", code, text)
		}
	}
	code, _ := projectFloretTurnFailure(&flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureStorage, Message: message}, "")
	if code != runErrorCodeStorage {
		t.Fatal("host inferred ownership from prose")
	}
	invalid := &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureStorage, Message: "private I/O error", Reason: flruntime.ThreadTurnFailureFinalResponseOwnership}
	if code, _ := projectFloretTurnFailure(invalid, ""); code != runErrorCodeStorage || canonicalFailureDetail(invalid) != "" {
		t.Fatal("invalid reason overrode storage evidence")
	}
}

func TestProjectFloretTurnFailureUsesTypedCanonicalCode(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		failure    *flruntime.ThreadTurnFailure
		wantCode   string
		hiddenText string
	}{
		{
			name: "expired terminal share from a released writer",
			failure: &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEngineContract,
				Message: "shared terminal unavailable for this turn or permission; do not substitute another terminal"},
			wantCode: runErrorCodeTerminalShare, hiddenText: "do not substitute",
		},
		{
			name: "unrelated contract failure mentioning a terminal",
			failure: &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureEngineContract,
				Message: "other failure: " + ErrTerminalShareUnavailable.Error()},
			wantCode: runErrorCodeFloretEngineFailed, hiddenText: "do not substitute",
		},
		{
			name: "engine contract",
			failure: &flruntime.ThreadTurnFailure{
				Code:    flruntime.ThreadTurnFailureEngineContract,
				Message: "provider attempt superseded with pending canonical tool batch",
			},
			wantCode: runErrorCodeFloretEngineFailed, hiddenText: "pending canonical tool batch",
		},
		{
			name: "storage",
			failure: &flruntime.ThreadTurnFailure{
				Code:    flruntime.ThreadTurnFailureStorage,
				Message: "private repository write failed",
			},
			wantCode: runErrorCodeStorage, hiddenText: "repository write",
		},
		{
			name: "control contract",
			failure: &flruntime.ThreadTurnFailure{
				Code:    flruntime.ThreadTurnFailureControlError,
				Message: "invalid control signal shape",
			},
			wantCode: runErrorCodeFloretControlContract, hiddenText: "shape",
		},
		{
			name: "legacy authority failure",
			failure: &flruntime.ThreadTurnFailure{
				Code:    flruntime.ThreadTurnFailureLegacyUnclassified,
				Message: "floret authority state is corrupt",
			},
			wantCode: runErrorCodeFloretAuthorityConsistency, hiddenText: "authority state is corrupt",
		},
		{
			name: "unknown effect outcome",
			failure: &flruntime.ThreadTurnFailure{
				Code:    flruntime.ThreadTurnFailureEffectOutcomeUnknown,
				Message: "Tool side effects could not be confirmed.",
			},
			wantCode: runErrorCodeFloretEffectOutcomeUnknown, hiddenText: "tool side effects",
		},
	}

	for _, testCase := range tests {
		t.Run(testCase.name, func(t *testing.T) {
			code, message := projectFloretTurnFailure(testCase.failure, "floret_turn_failed")
			if code != testCase.wantCode {
				t.Fatalf("code=%q, want %q", code, testCase.wantCode)
			}
			if message == "" || strings.Contains(strings.ToLower(message), strings.ToLower(testCase.hiddenText)) {
				t.Fatalf("message=%q exposed internal failure text %q", message, testCase.hiddenText)
			}
		})
	}
}

func TestProjectContextBudgetFailuresProvidesActionableCopyAndSafeDetails(t *testing.T) {
	for _, tc := range []struct {
		code   flruntime.ThreadTurnFailureCode
		want   string
		action string
	}{
		{flruntime.ThreadTurnFailureContextBudgetInvalid, runErrorCodeContextBudgetInvalid, "num_ctx"},
		{flruntime.ThreadTurnFailureContextFixedOverhead, runErrorCodeContextFixedOverhead, "tool definitions"},
		{flruntime.ThreadTurnFailureContextCompactionLimit, runErrorCodeContextCompactionLimit, "Shorten"},
	} {
		failure := &flruntime.ThreadTurnFailure{Code: tc.code, Message: "context_window_tokens=3891 reserved_output_tokens=4096 request_safe_limit=-205"}
		code, message := projectFloretTurnFailure(failure, "floret_turn_failed")
		if code != tc.want || !strings.Contains(message, tc.action) || strings.Contains(message, "orchestration") {
			t.Fatalf("code=%q message=%q", code, message)
		}
		if strings.ReplaceAll(canonicalFailureDetail(failure), "\n", " ") != failure.Message {
			t.Fatal("numeric budget diagnostic lost")
		}
	}
	for _, code := range []flruntime.ThreadTurnFailureCode{flruntime.ThreadTurnFailureStorage, flruntime.ThreadTurnFailureEngineContract, flruntime.ThreadTurnFailureEffectOutcomeUnknown} {
		if detail := canonicalFailureDetail(&flruntime.ThreadTurnFailure{Code: code, Message: "private provider data"}); detail != "" {
			t.Fatalf("private diagnostic exposed: %q", detail)
		}
	}
}

func TestContextBudgetDetailExcludesJoinedPrivateErrors(t *testing.T) {
	detail := canonicalFailureDetail(&flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureContextBudgetInvalid, Message: "invalid context budget: context_window_tokens=3891 reserved_output_tokens=4096 request_safe_limit=-205\nprivate cleanup secret=abc endpoint=https://private.invalid/?key=secret fixed_input_tokens=not-a-number"})
	if detail != "context_window_tokens=3891\nreserved_output_tokens=4096\nrequest_safe_limit=-205" {
		t.Fatalf("unsafe diagnostic: %q", detail)
	}
}

func TestUnknownCanonicalProviderFailureRetainsProviderRecoveryClassification(t *testing.T) {
	for _, message := range []string{"provider returned hosted tool web_search without declaration", "future provider protocol failure", "private provider data"} {
		failure := &flruntime.ThreadTurnFailure{Code: flruntime.ThreadTurnFailureProvider, Message: message}
		code, display := projectFloretTurnFailure(failure, runErrorCodeFloretEngineFailed)
		if code != runErrorCodeProviderRequestFailed || strings.Contains(display, "orchestration engine") || strings.Contains(display, message) {
			t.Fatalf("lost typed provider classification: %s %s", code, display)
		}
		detail := canonicalFailureDetail(failure)
		if !strings.Contains(detail, code) || strings.Contains(detail, message) {
			t.Fatalf("unsafe or missing provider diagnostic: %s", detail)
		}
	}
}

func TestCanonicalTimeoutDetailsDoNotOverrideIndependentFailures(t *testing.T) {
	now := time.Now()
	details := &flprovider.RequestTimeoutDetails{Stage: "output_idle", StartedAt: now, LastProgressAt: &now, TimedOutAt: now.Add(2 * time.Minute), LogicalRequestID: "logical", AttemptID: "attempt", AttemptEpoch: 1}
	for _, code := range []flruntime.ThreadTurnFailureCode{flruntime.ThreadTurnFailureProvider, flruntime.ThreadTurnFailureStorage, flruntime.ThreadTurnFailureEffectOutcomeUnknown} {
		failure := &flruntime.ThreadTurnFailure{Code: code, Message: "private diagnostic", ProviderTimeout: details}
		got, message := projectFloretTurnFailure(failure, runErrorCodeFloretEngineFailed)
		if code == flruntime.ThreadTurnFailureProvider {
			if got != runErrorCodeProviderRequestTimeout || !strings.Contains(canonicalFailureDetail(failure), "output_idle") {
				t.Fatalf("timeout code=%s detail=%s", got, canonicalFailureDetail(failure))
			}
		} else if got == runErrorCodeProviderRequestTimeout || canonicalFailureDetail(failure) != "" {
			t.Fatalf("independent failure overridden: %s", got)
		}
		if strings.Contains(message, "private diagnostic") {
			t.Fatal("private failure leaked")
		}
	}
}
