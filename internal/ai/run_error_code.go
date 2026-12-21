package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/chatgpt"
	openai "github.com/openai/openai-go/v3"
)

const (
	runErrorCodeChatGPTReview               = "chatgpt_review_required"
	runErrorCodeChatGPTTemporary            = "chatgpt_temporarily_unavailable"
	runErrorCodeChatGPTStorage              = "chatgpt_storage_unavailable"
	runErrorCodeChatGPTUsage                = "chatgpt_usage_unavailable"
	runErrorCodeChatGPTAuthorization        = "chatgpt_authorization_required"
	runErrorCodeChatGPTPermission           = "chatgpt_plan_permission_required"
	runErrorCodeProviderAuthFailed          = "provider_auth_failed"
	runErrorCodeProviderMissingKey          = "provider_missing_key"
	runErrorCodeProviderRateLimited         = "provider_rate_limited"
	runErrorCodeProviderUpstreamRateLimited = "provider_upstream_rate_limited"
	runErrorCodeProviderServerError         = "provider_server_error"
	runErrorCodeProviderUnreachable         = "provider_unreachable"
	runErrorCodeProviderRequestTimeout      = "provider_request_timeout"
	runErrorCodeProviderStreamInterrupted   = "provider_stream_interrupted"
	runErrorCodeProviderModelUnavailable    = "provider_model_unavailable"
	runErrorCodeProviderRequestInvalid      = "provider_request_invalid"
	runErrorCodeProviderRequestFailed       = "provider_request_failed"
	runErrorCodeProviderRequestRejected     = "provider_request_rejected"
	runErrorCodeProviderRequestTooLarge     = "provider_request_too_large"
	runErrorCodeModelGatewayContract        = "model_gateway_contract_failed"
	runErrorCodeModelContextUnavailable     = "model_context_unavailable"
	runErrorCodeContextBudgetInvalid        = "context_budget_invalid"
	runErrorCodeContextFixedOverhead        = "context_fixed_overhead"
	runErrorCodeHostedToolsConflict         = "compaction_hosted_tools_conflict"
	runErrorCodeContextCompactionLimit      = "context_compaction_limit"
	runErrorCodeTerminalShare               = "terminal_share_unavailable"
	runErrorCodeFloretEngineFailed          = "floret_engine_failed"
	runErrorCodeFloretContextPrefixDrift    = "floret_context_prefix_drift"
	runErrorCodeRepeatedTools               = "floret_repeated_tool_calls"
	runErrorCodeNoProgress                  = "floret_no_progress"
	runErrorCodeDuplicateCallID             = "floret_duplicate_tool_call_id"
	runErrorCodeStopHookLoop                = "floret_stop_hook_loop"
	runErrorCodeToolArgumentCorrection      = "floret_tool_argument_correction_exhausted"
	runErrorCodeToolDispatch                = "floret_tool_dispatch_failed"
	runErrorCodeStorage                     = "floret_storage_failed"
	runErrorCodeAuthorization               = "floret_authorization_failed"
	runErrorCodeFloretControlContract       = "floret_control_contract_failed"
	runErrorCodeFloretAdmissionBlocked      = "floret_thread_admission_blocked"
	runErrorCodeFloretAuthorityConsistency  = "floret_authority_consistency_failed"
	runErrorCodeFloretEffectOutcomeUnknown  = "floret_effect_outcome_unknown"
)

func userFacingRunError(code string, fallback string) string {
	fallback = strings.TrimSpace(fallback)
	switch strings.TrimSpace(code) {
	case runErrorCodeChatGPTReview:
		return "ChatGPT rejected this connection. Review the connection or authorize it again in provider settings."
	case runErrorCodeChatGPTTemporary:
		return "The ChatGPT connection is temporarily unavailable. It will recover automatically when the service is reachable."
	case runErrorCodeChatGPTStorage:
		return "ChatGPT credentials could not be saved safely. Repair local account storage and retry in provider settings."
	case runErrorCodeChatGPTUsage:
		return "ChatGPT plan usage is unavailable for this request. Manage your usage or try again later."
	case runErrorCodeChatGPTAuthorization:
		return "Your ChatGPT connection needs authorization. Open provider settings and sign in again."
	case runErrorCodeChatGPTPermission:
		return "Allow access to your ChatGPT plan in provider settings before using this model."
	case runErrorCodeProviderAuthFailed:
		return "The selected AI provider rejected the saved credentials. Open Settings and update the Local AI Profile key."
	case runErrorCodeProviderMissingKey:
		return "The selected AI provider is missing an API key. Open Settings and complete the Local AI Profile."
	case runErrorCodeProviderRateLimited:
		return "The selected AI provider is rate limiting this request. Try again later or choose another model."
	case runErrorCodeProviderUpstreamRateLimited:
		return "The model's upstream provider is temporarily rate limiting OpenRouter's shared capacity. Try again shortly, choose another model, or connect your own provider API key in OpenRouter."
	case runErrorCodeProviderServerError:
		return "The model provider returned a server error. Try again shortly."
	case runErrorCodeProviderUnreachable:
		return "The selected AI provider could not be reached. Check the provider endpoint and network connection."
	case runErrorCodeProviderRequestTimeout:
		return "The model request timed out. Retry or choose another model. Check provider settings if it keeps happening."
	case runErrorCodeProviderStreamInterrupted:
		return "The selected AI provider ended the response stream unexpectedly. Try again, or check the provider endpoint if this keeps happening."
	case runErrorCodeProviderModelUnavailable:
		return "The selected model is not available from this provider. Choose another model in the Local AI Profile."
	case runErrorCodeProviderRequestInvalid:
		return "The selected AI provider rejected Redi's request format. Update Redeven and retry."
	case runErrorCodeProviderRequestFailed:
		return "The model request could not be completed. Retry, or check the current model source if it keeps happening."
	case runErrorCodeProviderRequestTooLarge:
		return "This request exceeds the image or request-size limit. Original screenshots and completed actions are saved. Use fewer images or a cropped detail, then retry after changing the input or model."
	case runErrorCodeProviderRequestRejected:
		return "The selected AI provider rejected Redi's request. Check the diagnostic details and try again later."
	case runErrorCodeModelGatewayContract:
		return "The model source returned an incomplete tool call. No tool was run. Try again or choose another model."
	case runErrorCodeModelContextUnavailable:
		return "Redi could not collect current runtime facts. Repair the reported source and retry. " + fallback
	case runErrorCodeContextBudgetInvalid:
		return "The output allowance leaves no room for input. Increase the model's configured context window or lower its output limit, then retry. For Ollama, set num_ctx in the Modelfile and reload the model."
	case runErrorCodeContextFixedOverhead:
		return "The system instructions and tool definitions exceed the model's available context. Increase the serving context window or choose a model with more context, then retry. Compressing chat history cannot resolve this."
	case runErrorCodeHostedToolsConflict:
		return "Disable hosted search or choose a compatible model, then retry compression. Your conversation has been preserved."
	case runErrorCodeContextCompactionLimit:
		return "The conversation still exceeds the model's context limit after compression. Shorten the input or choose a model with more context, then retry."
	case runErrorCodeRepeatedTools:
		return "This turn stopped after repeated identical tool requests. Confirmed results and completed child reports are preserved. Review the details, then add guidance or retry."
	case runErrorCodeNoProgress:
		return "The agent made no progress, so this turn was stopped. Saved results are preserved. Add guidance or retry."
	case runErrorCodeDuplicateCallID:
		return "The model returned duplicate tool call IDs. Saved results are preserved. Retry or choose another model."
	case runErrorCodeStopHookLoop:
		return "A stop hook repeatedly requested continuation. Saved results are preserved. Check the hook configuration before retrying."
	case runErrorCodeToolArgumentCorrection:
		return "The model repeatedly generated calls that do not match the tool specifications, so this turn was stopped. Rejected calls did not execute; confirmed results are preserved."
	case runErrorCodeToolDispatch:
		return "A tool could not execute. Confirmed results are preserved. Check the tool and retry."
	case runErrorCodeStorage:
		return "Conversation storage failed. Check available disk space and storage access before retrying."
	case runErrorCodeAuthorization:
		return "Tool authorization could not be verified. Check permissions and retry."
	case runErrorCodeTerminalShare:
		return "Terminal sharing ended. Choose a terminal to share again or retry without sharing."
	case runErrorCodeFloretEngineFailed:
		return "Redi could not finish this turn because the orchestration engine failed."
	case runErrorCodeFloretContextPrefixDrift:
		return "Redi could not restore the conversation context. Saved results are preserved. Retry to continue."
	case runErrorCodeFloretControlContract:
		return "Redi could not generate a valid question. The reply so far has been preserved. Retry to continue."
	case runErrorCodeFloretAdmissionBlocked:
		return "Redi could not start the next turn because the runtime still reports an active turn. Restart recovery did not complete, so the turn was not admitted."
	case runErrorCodeFloretAuthorityConsistency:
		return "Redi could not verify the saved reply or tool result. This check did not rerun any tools. Check completed actions before continuing."
	case runErrorCodeFloretEffectOutcomeUnknown:
		return "Some operations may have completed, but their results could not be confirmed. The task was stopped to avoid duplicate execution. Verify the actual effects before starting new work; this turn cannot be retried."
	default:
		if fallback != "" {
			return fallback
		}
		return "Redi could not finish this reply."
	}
}

func classifyRunFailureCode(err error, fallback string) string {
	if err == nil {
		return strings.TrimSpace(fallback)
	}
	if errors.Is(err, errModelGatewayMissingKey) {
		return runErrorCodeProviderMissingKey
	}
	if errors.Is(err, flruntime.ErrModelContextUnavailable) {
		return runErrorCodeModelContextUnavailable
	}
	if diagnostic, ok := parseProviderFailure(err.Error()); ok {
		return providerDiagnosticRunCode(diagnostic)
	}
	var accountError *chatgpt.Error
	if errors.As(err, &accountError) {
		if code := chatGPTRunFailureCode(accountError.Code); code != "" {
			return code
		}
	}
	var accountRequest *chatgpt.RequestError
	if errors.As(err, &accountRequest) {
		if code := chatGPTRunFailureCode(accountRequest.Code); code != "" {
			return code
		}
		if accountRequest.Status == http.StatusUnauthorized {
			return runErrorCodeChatGPTReview
		}
		if accountRequest.Status == http.StatusForbidden {
			return runErrorCodeChatGPTReview
		}
		if code := providerHTTPStatusRunErrorCode(accountRequest.Status); code != "" {
			return code
		}
	}
	var openAIError *openai.Error
	if errors.As(err, &openAIError) && openAIError != nil {
		if code := providerHTTPStatusRunErrorCode(openAIError.StatusCode); code != "" {
			return code
		}
	}
	var providerHTTPError *flprovider.ProviderHTTPError
	if errors.As(err, &providerHTTPError) && providerHTTPError != nil {
		if providerHTTPError.StatusCode >= 400 && providerHTTPError.StatusCode < 500 {
			if strings.EqualFold(strings.TrimSpace(providerHTTPError.Code), "invalid_request_error") || providerHTTPError.StatusCode == http.StatusBadRequest {
				return runErrorCodeProviderRequestInvalid
			}
			return runErrorCodeProviderRequestRejected
		}
		if code := providerHTTPStatusRunErrorCode(providerHTTPError.StatusCode); code != "" {
			return code
		}
	}
	var gatewayContractError *modelGatewayContractError
	if errors.As(err, &gatewayContractError) {
		return runErrorCodeModelGatewayContract
	}
	if errors.Is(err, context.Canceled) {
		return strings.TrimSpace(fallback)
	}
	advice := flprovider.RetryAdviceForError(err)
	switch advice.Category {
	case flprovider.RetryStreamInterrupted:
		return runErrorCodeProviderStreamInterrupted
	case flprovider.RetryTimeout:
		return runErrorCodeProviderRequestTimeout
	case flprovider.RetryTransient:
		return runErrorCodeProviderUnreachable
	}
	var netErr net.Error
	var urlErr *url.Error
	if errors.As(err, &netErr) || errors.As(err, &urlErr) {
		return runErrorCodeProviderUnreachable
	}
	return strings.TrimSpace(fallback)
}

// Historical strings are presentation-only; they never establish retry advice.
func historicalRunFailureCode(message string, fallback string) string {
	text := strings.ToLower(strings.TrimSpace(message))
	if _, code, ok := strings.Cut(text, "chatgpt: "); ok {
		if result := chatGPTRunFailureCode(strings.TrimSpace(code)); result != "" {
			return result
		}
	}
	if status, ok := providerHTTPStatusFromSDKError(text); ok {
		if code := providerHTTPStatusRunErrorCode(status); code != "" {
			return code
		}
	}
	switch {
	case text == "":
		return strings.TrimSpace(fallback)
	case strings.Contains(text, "missing api key") || strings.Contains(text, "missing provider key") || strings.Contains(text, "api key resolver"):
		return runErrorCodeProviderMissingKey
	case strings.Contains(text, "invalid api key") || strings.Contains(text, "incorrect api key") ||
		(strings.Contains(text, "provider") && (strings.Contains(text, "unauthorized") || strings.Contains(text, "forbidden"))) ||
		(strings.Contains(text, "provider") && strings.Contains(text, "credential")) ||
		(strings.Contains(text, "provider") && strings.Contains(text, "authentication")):
		return runErrorCodeProviderAuthFailed
	case strings.Contains(text, "rate limit") || strings.Contains(text, "too many requests") || strings.Contains(text, "quota"):
		return runErrorCodeProviderRateLimited
	case strings.Contains(text, "model") && (strings.Contains(text, "not found") || strings.Contains(text, "not available") || strings.Contains(text, "unsupported") || strings.Contains(text, "does not exist")):
		return runErrorCodeProviderModelUnavailable
	case strings.Contains(text, "connection refused") || strings.Contains(text, "no such host") || strings.Contains(text, "timeout") || strings.Contains(text, "deadline exceeded") || strings.Contains(text, "runtime-control returned http 5"):
		return runErrorCodeProviderUnreachable
	case strings.HasSuffix(text, "failed to read frame header: eof") || strings.Contains(text, "unexpected eof") || strings.Contains(text, "stream closed") || strings.Contains(text, "response stream"):
		return runErrorCodeProviderStreamInterrupted
	case strings.Contains(text, "redi tool call requires id, name, and args") ||
		strings.Contains(text, "flower tool call requires id, name, and args") || strings.Contains(text, "model gateway result tool call"):
		return runErrorCodeModelGatewayContract
	case strings.Contains(text, "thread already has an active turn"):
		return runErrorCodeFloretAdmissionBlocked
	case strings.Contains(text, "floret authority state is corrupt") || strings.Contains(text, "session tree authority state is corrupt"):
		return runErrorCodeFloretAuthorityConsistency
	default:
		return strings.TrimSpace(fallback)
	}
}

func projectRunFailure(raw string, fallbackCode string) (string, string) {
	raw = strings.TrimSpace(raw)
	// Structured provider evidence is authoritative. Legacy prose heuristics
	// must not reinterpret safe detail codes or messages inside the envelope.
	if diagnostic, ok := parseProviderFailure(raw); ok {
		code := providerDiagnosticRunCode(diagnostic)
		return code, userFacingRunError(code, "")
	}
	code := classifyRunFailureCode(errors.New(raw), fallbackCode)
	if code == fallbackCode {
		code = historicalRunFailureCode(raw, fallbackCode)
	}
	if strings.EqualFold(raw, "ChatGPT:") {
		if code == fallbackCode {
			code = runErrorCodeProviderRequestFailed
		}
		return code, userFacingRunError(code, "")
	}
	return code, userFacingRunError(code, raw)
}

// projectFloretTurnFailure is the only product presentation boundary for
// canonical Floret turn failures. Floret v7 always supplies typed failures.
func projectFloretTurnFailure(failure *flruntime.ThreadTurnFailure, fallbackCode string) (string, string) {
	if failure == nil {
		return fallbackCode, userFacingRunError(fallbackCode, "")
	}
	message := strings.TrimSpace(failure.Message)
	if message == runErrorCodeHostedToolsConflict {
		return message, userFacingRunError(message, "")
	}
	if code := floretFailureReasonCode(failure); code != "" {
		return code, userFacingRunError(code, "")
	}
	switch failure.Code {
	case flruntime.ThreadTurnFailureModelContextUnavailable:
		// A live reservation can be revoked before the first provider snapshot.
		if message == flruntime.ErrModelContextUnavailable.Error()+": "+ErrTerminalShareUnavailable.Error() {
			return runErrorCodeTerminalShare, userFacingRunError(runErrorCodeTerminalShare, "")
		}
		return runErrorCodeModelContextUnavailable, userFacingRunError(runErrorCodeModelContextUnavailable, message)
	case flruntime.ThreadTurnFailureProvider:
		if failure.ProviderTimeout != nil {
			return runErrorCodeProviderRequestTimeout, userFacingRunError(runErrorCodeProviderRequestTimeout, "")
		}
		if message == "provider output was content filtered" {
			return runErrorCodeProviderRequestRejected, message
		}
		return projectRunFailure(message, runErrorCodeProviderRequestFailed)
	case flruntime.ThreadTurnFailureContextBudgetInvalid:
		return runErrorCodeContextBudgetInvalid, userFacingRunError(runErrorCodeContextBudgetInvalid, "")
	case flruntime.ThreadTurnFailureContextFixedOverhead:
		return runErrorCodeContextFixedOverhead, userFacingRunError(runErrorCodeContextFixedOverhead, "")
	case flruntime.ThreadTurnFailureContextCompactionLimit:
		return runErrorCodeContextCompactionLimit, userFacingRunError(runErrorCodeContextCompactionLimit, "")
	case flruntime.ThreadTurnFailureControlError:
		return runErrorCodeFloretControlContract, userFacingRunError(runErrorCodeFloretControlContract, message)
	case flruntime.ThreadTurnFailureEffectOutcomeUnknown:
		return runErrorCodeFloretEffectOutcomeUnknown, userFacingRunError(runErrorCodeFloretEffectOutcomeUnknown, message)
	case flruntime.ThreadTurnFailureInterrupted:
		return "floret_turn_interrupted", "Redi's runtime stopped before this reply finished. Start a new reply to continue."
	case flruntime.ThreadTurnFailureCancelled:
		return "", ""
	case flruntime.ThreadTurnFailureToolDispatch:
		return runErrorCodeToolDispatch, userFacingRunError(runErrorCodeToolDispatch, "")
	case flruntime.ThreadTurnFailureStorage:
		return runErrorCodeStorage, userFacingRunError(runErrorCodeStorage, "")
	case flruntime.ThreadTurnFailureAuthorizationUnavailable, flruntime.ThreadTurnFailureAuthorizationContract:
		return runErrorCodeAuthorization, userFacingRunError(runErrorCodeAuthorization, "")
	case flruntime.ThreadTurnFailureEngineContract:
		// Released writers stored the exact host preparation error under engine_contract.
		// This display mapping never authorizes a retry or selects a terminal.
		if message == ErrTerminalShareUnavailable.Error() {
			return runErrorCodeTerminalShare, userFacingRunError(runErrorCodeTerminalShare, "")
		}
		if message == errReturnModelUnavailable.Error() {
			return runErrorCodeProviderModelUnavailable, userFacingRunError(runErrorCodeProviderModelUnavailable, "")
		}
		return runErrorCodeFloretEngineFailed, userFacingRunError(runErrorCodeFloretEngineFailed, "")
	case flruntime.ThreadTurnFailureContextPrefixDrift:
		return runErrorCodeFloretContextPrefixDrift, userFacingRunError(runErrorCodeFloretContextPrefixDrift, "")
	case flruntime.ThreadTurnFailureLegacyUnclassified:
		return projectRunFailure(message, fallbackCode)
	default:
		return runErrorCodeFloretEngineFailed, userFacingRunError(runErrorCodeFloretEngineFailed, message)
	}
}

func providerHTTPStatusRunErrorCode(status int) string {
	switch status {
	case http.StatusRequestEntityTooLarge:
		return runErrorCodeProviderRequestTooLarge
	case http.StatusBadRequest, http.StatusUnprocessableEntity:
		return runErrorCodeProviderRequestInvalid
	case http.StatusUnauthorized, http.StatusForbidden:
		return runErrorCodeProviderAuthFailed
	case http.StatusTooManyRequests:
		return runErrorCodeProviderRateLimited
	case http.StatusNotFound:
		return runErrorCodeProviderModelUnavailable
	default:
		if status >= 500 && status <= 599 {
			return runErrorCodeProviderServerError
		}
		if status >= 400 && status <= 499 {
			return runErrorCodeProviderRequestRejected
		}
		return ""
	}
}

func providerHTTPStatusFromSDKError(text string) (int, bool) {
	text = strings.TrimSpace(text)
	methodEnd := strings.IndexByte(text, ' ')
	if methodEnd <= 0 {
		return 0, false
	}
	switch text[:methodEnd] {
	case "get", "post", "put", "patch", "delete":
	default:
		return 0, false
	}
	rest := strings.TrimSpace(text[methodEnd+1:])
	if !strings.HasPrefix(rest, `"`) {
		return 0, false
	}
	quoteEnd := strings.Index(rest[1:], `"`)
	if quoteEnd < 0 {
		return 0, false
	}
	rawURL := rest[1 : quoteEnd+1]
	parsed, err := url.Parse(rawURL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || strings.TrimSpace(parsed.Host) == "" {
		return 0, false
	}
	statusText := strings.TrimSpace(rest[quoteEnd+2:])
	if !strings.HasPrefix(statusText, ":") {
		return 0, false
	}
	fields := strings.Fields(strings.TrimSpace(statusText[1:]))
	if len(fields) == 0 {
		return 0, false
	}
	status, err := strconv.Atoi(fields[0])
	if err != nil || status < 400 || status > 599 {
		return 0, false
	}
	return status, true
}

// Only validated provider envelopes, engine-authored content-filter copy and
// typed failure fields cross this boundary. Raw upstream bodies stay private.
func floretFailureReasonCode(failure *flruntime.ThreadTurnFailure) string {
	if failure == nil || failure.Validate() != nil {
		return ""
	}
	switch failure.Reason {
	case flruntime.ThreadTurnFailureFinalResponseOwnership:
		return runErrorCodeFloretAuthorityConsistency
	case flruntime.ThreadTurnFailureToolArgumentCorrectionExhausted:
		return runErrorCodeToolArgumentCorrection
	case flruntime.ThreadTurnFailureRepeatedToolCalls:
		return runErrorCodeRepeatedTools
	case flruntime.ThreadTurnFailureNoProgress:
		return runErrorCodeNoProgress
	case flruntime.ThreadTurnFailureDuplicateToolCallID:
		return runErrorCodeDuplicateCallID
	case flruntime.ThreadTurnFailureStopHookLoop:
		return runErrorCodeStopHookLoop
	default:
		return ""
	}
}
func canonicalFailureDetail(failure *flruntime.ThreadTurnFailure) string {
	if failure == nil {
		return ""
	}
	if code := floretFailureReasonCode(failure); code != "" {
		fields := map[string]any{"code": code, "failure_code": string(failure.Code), "reason": string(failure.Reason)}
		if failure.ToolRepetition != nil {
			fields["tool_repetition"] = failure.ToolRepetition
		}
		raw, _ := json.MarshalIndent(fields, "", "  ")
		return string(raw)
	}
	switch failure.Code {
	case flruntime.ThreadTurnFailureProvider:
		if failure.ProviderTimeout != nil && failure.ProviderTimeout.Validate() == nil {
			var original *flprovider.FailureDetails
			if diagnostic, ok := parseProviderFailure(failure.Message); ok {
				original = diagnostic.Original
			} else {
				original = flprovider.FailureDetailsForError(errors.New(failure.Message))
			}
			raw, _ := json.MarshalIndent(struct {
				Code     string                            `json:"code"`
				Timeout  *flprovider.RequestTimeoutDetails `json:"timeout"`
				Original *flprovider.FailureDetails        `json:"original,omitempty"`
			}{runErrorCodeProviderRequestTimeout, failure.ProviderTimeout, original}, "", "  ")
			return string(raw)
		}
		if detail := providerFailureDetail(failure.Message); detail != "" {
			return detail
		}
		code, _ := projectFloretTurnFailure(failure, runErrorCodeProviderRequestFailed)
		diagnostic := providerFailureDiagnostic{Provider: "unknown", Code: code, Shape: "unknown"}
		if failure.Message == "provider output was content filtered" {
			diagnostic.Code, diagnostic.Message = "content_filter", "provider output was content filtered"
		}
		raw, _ := json.MarshalIndent(diagnostic, "", "  ")
		return string(raw)
	case flruntime.ThreadTurnFailureContextBudgetInvalid,
		flruntime.ThreadTurnFailureContextFixedOverhead,
		flruntime.ThreadTurnFailureContextCompactionLimit:
		// Only allow numeric budget fields through the product boundary, even
		// if a cleanup error was joined to the typed failure upstream.
		allowed := map[string]bool{
			"context_window_tokens": true, "reserved_output_tokens": true,
			"projected_input_tokens": true, "request_safe_limit": true,
			"fixed_input_tokens": true, "compacted_context_target_tokens": true,
		}
		var fields []string
		for _, field := range strings.Fields(failure.Message) {
			key, value, ok := strings.Cut(field, "=")
			if !ok || !allowed[key] {
				continue
			}
			number, err := strconv.ParseInt(value, 10, 64)
			if err != nil {
				continue
			}
			fields = append(fields, key+"="+strconv.FormatInt(number, 10))
			delete(allowed, key)
		}
		return strings.Join(fields, "\n")
	default:
		return ""
	}
}

// scopedFailureDetail adds only canonical execution identity to allowlisted diagnostics.
func scopedFailureDetail(failure *flruntime.ThreadTurnFailure, threadID, turnID, runID string) string {
	detail := canonicalFailureDetail(failure)
	if failure == nil || detail == "" || floretFailureReasonCode(failure) == "" {
		return detail
	}
	var fields map[string]any
	if json.Unmarshal([]byte(detail), &fields) != nil {
		return ""
	}
	for key, value := range map[string]string{"thread_id": threadID, "turn_id": turnID, "run_id": runID} {
		if value != "" {
			fields[key] = value
		}
	}
	raw, _ := json.MarshalIndent(fields, "", "  ")
	return string(raw)
}

func chatGPTRunFailureCode(code string) string {
	switch code {
	case "subscription_sharing_usage_unavailable":
		return runErrorCodeChatGPTTemporary
	case "subscription_sharing_usage_limit_exceeded":
		return runErrorCodeChatGPTUsage
	case "plan_permission_required", "chatpass_v2_scope_not_authorized":
		return runErrorCodeChatGPTPermission
	}
	if code == "temporarily_unavailable" {
		return runErrorCodeChatGPTTemporary
	}
	if code == "storage_unavailable" || code == "logout_cleanup_failed" {
		return runErrorCodeChatGPTStorage
	}
	if code == "subscription_sharing_invalid_user" || chatgpt.Failure(code).Action == "review_connection" {
		return runErrorCodeChatGPTReview
	}
	if chatgpt.Failure(code).Action == "sign_in" {
		return runErrorCodeChatGPTAuthorization
	}
	return ""
}
