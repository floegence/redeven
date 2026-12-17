package ai

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os/exec"
	"path/filepath"
	"strings"

	aitools "github.com/floegence/redeven/internal/ai/tools"
	"sync"
	"time"
)

// A script owns only an ephemeral namespace. Its operations remain inside the
// one admitted tool invocation and the target's existing control gate.
type computerScriptKey struct{ thread, turn, target string }
type computerScriptProcess struct {
	observations computerObservationOutput
	mu           sync.Mutex
	cmd          *exec.Cmd
	stdin        io.WriteCloser
	lines        chan computerScriptMessage
	done         chan struct{}
	stopOnce     sync.Once
	cancelMu     sync.Mutex
	cancel       context.CancelFunc
}
type computerScriptMessage struct {
	Type            string          `json:"type"`
	ID              string          `json:"id"`
	ProtocolVersion int             `json:"protocol_version"`
	Operation       map[string]any  `json:"operation"`
	Result          map[string]any  `json:"result"`
	Values          json.RawMessage `json:"values"`
	Error           string          `json:"error"`
}

var errComputerEffectUnknown = errors.New("computer effect outcome is unknown")

func (r *ComputerUseRuntime) scriptProcess(key computerScriptKey) (*computerScriptProcess, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return nil, errors.New("computer runtime is closed")
	}
	if p := r.scripts[key]; p != nil {
		return p, nil
	}
	if len(r.scripts) >= 8 {
		return nil, errors.New("computer script limit reached")
	}
	var node, helper string
	for _, adapter := range r.executors {
		if browser, ok := adapter.(*PlaywrightTargetExecutor); ok {
			node, helper = browser.NodeBinary, filepath.Join(filepath.Dir(browser.HelperPath), "redevenComputerScript.mjs")
			break
		}
	}
	if !filepath.IsAbs(node) || !filepath.IsAbs(helper) {
		return nil, &TargetStartupError{Code: "TARGET_SETUP_REQUIRED", Reason: "script_resources_missing"}
	}
	arguments := []string{"--max-old-space-size=128", helper}
	target, err := r.registry.ResolveTarget(context.Background(), key.target)
	if err != nil {
		return nil, computerScriptTargetResolutionFailure(err, key.target)
	}
	if strings.HasPrefix(target.Kind, "browser.") {
		arguments = append(arguments, "--browser-target")
	}
	cmd := exec.Command(node, arguments...)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		_ = stdin.Close()
		_ = stdout.Close()
		return nil, err
	}
	p := &computerScriptProcess{cmd: cmd, stdin: stdin, lines: make(chan computerScriptMessage, 1), done: make(chan struct{})}
	go func() {
		defer close(p.lines)
		scanner := bufio.NewScanner(stdout)
		scanner.Buffer(make([]byte, 4096), 1<<20)
		for scanner.Scan() {
			var msg computerScriptMessage
			if json.Unmarshal(scanner.Bytes(), &msg) != nil {
				return
			}
			select {
			case p.lines <- msg:
			case <-p.done:
				return
			}
		}
	}()
	if r.scripts == nil {
		r.scripts = make(map[computerScriptKey]*computerScriptProcess)
	}
	r.scripts[key] = p
	return p, nil
}

func (p *computerScriptProcess) stop() {
	p.stopOnce.Do(func() {
		p.cancelMu.Lock()
		if p.cancel != nil {
			p.cancel()
		}
		p.cancelMu.Unlock()
		close(p.done)
		_ = p.stdin.Close()
		_ = p.cmd.Process.Kill()
		_ = p.cmd.Wait()
	})
}

func (r *ComputerUseRuntime) releaseScripts(match func(computerScriptKey) bool) {
	r.mu.Lock()
	var retired []*computerScriptProcess
	for key, p := range r.scripts {
		if match(key) {
			delete(r.scripts, key)
			retired = append(retired, p)
		}
	}
	r.mu.Unlock()
	for _, p := range retired {
		p.stop()
	}
}

func (r *ComputerUseRuntime) executeComputerScript(ctx context.Context, call TargetToolCall) (output TargetToolResult, outputErr error) {
	var args struct {
		Code        string `json:"code"`
		Description string `json:"description"`
	}
	if json.Unmarshal(call.Arguments, &args) != nil || strings.TrimSpace(args.Code) == "" || len(args.Code) > 65536 || strings.TrimSpace(args.Description) == "" || call.ThreadID == "" || call.TurnID == "" || call.revalidate == nil {
		return TargetToolResult{}, computerTargetFailure(call, "INVALID_REQUEST")
	}
	key := computerScriptKey{call.ThreadID, call.TurnID, call.TargetID}
	target, targetErr := r.registry.ResolveTarget(ctx, call.TargetID)
	if targetErr != nil {
		return TargetToolResult{Result: map[string]any{"execution_started": false, "action_executed": false}}, computerScriptTargetResolutionFailure(targetErr, call.TargetID)
	}
	r.releaseScripts(func(other computerScriptKey) bool { return other.thread == key.thread && other != key })
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	p, err := r.scriptProcess(key)
	if err != nil {
		return TargetToolResult{}, err
	}
	healthy := false
	defer func() {
		if !healthy {
			r.releaseScripts(func(candidate computerScriptKey) bool { return candidate == key })
		}
	}()
	p.mu.Lock()
	defer p.mu.Unlock()
	p.cancelMu.Lock()
	p.cancel = cancel
	p.cancelMu.Unlock()
	defer func() { p.cancelMu.Lock(); p.cancel = nil; p.cancelMu.Unlock() }()
	select {
	case <-p.done:
		if err := ctx.Err(); err != nil {
			return TargetToolResult{}, err
		}
		return TargetToolResult{}, errors.New("computer script was retired")
	default:
	}
	send := func(value any) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		body, err := json.Marshal(value)
		if err != nil {
			return err
		}
		_, err = p.stdin.Write(append(body, '\n'))
		if err != nil && ctx.Err() != nil {
			return ctx.Err()
		}
		return err
	}
	deadline, _ := ctx.Deadline()
	if err := send(map[string]any{"type": "execute", "id": call.ToolCallID, "code": args.Code, "timeout_ms": max(1, time.Until(deadline).Milliseconds())}); err != nil {
		return TargetToolResult{}, err
	}
	result := TargetToolResult{TargetID: call.TargetID, ActionSummary: args.Description}
	completed := []string{}
	var prefixLogs []any
	logBytes := 0
	var stopped error
	var pause *InteractionSafetyDecision
	var targetChange map[string]any
	var lastObservation any
	var emittedObservations []any
	var outputOrder []any
	var emittedImages []TargetToolAttachment
	emittedBytes := 0
	var observationScope string
	var argumentDiagnostic map[string]any
	var connectionDiagnostic map[string]any
	var failedInputProgress map[string]any
	var failedActionability map[string]any
	var failedOperationPhase string
	var ambiguousDownloads []any
	var lastFrameGeometry any
	var fullObservation bool
	observationInvalidated := false
	needsObservation := false
	currentObservation := false
	var completedReads []any
	var readOutcomes []any
	var executedActionIndices []int
	var invalidationFacts map[string]any
	var invalidatedWait map[string]any
	var observationFailureStage string
	var failureStage, failureReason string
	var navigationFailure *computerNavigationError
	operations := 0
	actionExecuted := false
	preparationExecuted := false
	failedOperationIndex := -1
	failedAction := ""
	requiredNavigationURL := ""
	// Prefix facts survive interpreter timeout, exhaustion and broken IPC.
	// Never fabricate completion of the operation whose outcome is unknown.
	defer func() {
		if output.Result == nil {
			output = result
			output.Result = map[string]any{"summary": args.Description, "completed_actions": completed, "action_executed": actionExecuted, "operations": operations, "completed": false, "script_error": "SCRIPT_STOPPED"}
		}
		output.executionFacts.completedActions = append([]string(nil), completed...)
		needsObservation = needsObservation || observationInvalidated || observationFailureStage != "" || errors.Is(outputErr, errComputerEffectUnknown) || pause != nil || targetChange != nil
		output.executionFacts.needsObservation = needsObservation
		if payload, ok := output.Result.(map[string]any); ok {
			if ambiguousDownloads != nil && pause == nil {
				payload["downloads"] = ambiguousDownloads
			}
			payload["context_reset"] = !healthy
			// Explicit output belongs to the confirmed prefix, not the current
			// observation. A later failed read/navigation cannot revoke it.
			// Sensitive takeover remains an invocation-wide content boundary.
			if pause == nil {
				payload["logs"] = prefixLogs
				payload["output_order"] = outputOrder
				output.Attachments = emittedImages
				if len(emittedObservations) > 0 {
					payload["observations"] = emittedObservations
				}
			} else {
				delete(payload, "logs")
				delete(payload, "observations")
				delete(payload, "output_order")
				delete(payload, "observation")
				output.Attachments = nil
			}
			payload["budget"] = map[string]any{"remaining_ms": max(0, time.Until(deadline).Milliseconds()), "remaining_operations": max(0, 50-operations), "remaining_log_bytes": max(0, 65536-logBytes), "log_limit_bytes": 65536}
			switch {
			case errors.Is(outputErr, context.Canceled):
				payload["stop_reason"] = "cancelled"
			case errors.Is(outputErr, context.DeadlineExceeded):
				payload["stop_reason"] = "deadline_exceeded"
			}
			// Resource exhaustion and effect certainty are independent facts. A
			// transport failure can consume the remaining deadline while the
			// operation's effect is still unknown; retain both facts.
			switch {
			case errors.Is(outputErr, context.DeadlineExceeded), payload["script_error"] == "SCRIPT_TIMEOUT":
				payload["budget_exhausted"] = "time"
			case payload["script_error"] == "SCRIPT_OPERATION_LIMIT":
				payload["budget_exhausted"] = "operations"
			case payload["script_error"] == "SCRIPT_OUTPUT_LIMIT" && computerOutputLimitFacts(payload["output_limit"]) != nil:
				payload["budget_exhausted"] = "output"
			}
			if connectionDiagnostic != nil {
				payload["connection_diagnostic"] = connectionDiagnostic
			}
			if failureStage != "" {
				payload["stage"] = failureStage
			}
			if failureReason != "" {
				payload["reason"] = failureReason
			}
			if preparationExecuted {
				payload["preparation_executed"] = true
			}
			if argumentDiagnostic != nil {
				payload["diagnostic"] = argumentDiagnostic
			}
			if failedActionability != nil {
				payload["actionability"] = failedActionability
			}
			if len(failedInputProgress) > 0 {
				payload["input_progress"] = failedInputProgress
			}
			if failedOperationPhase != "" {
				payload["failed_operation_phase"] = failedOperationPhase
			}
			if lastFrameGeometry != nil && pause == nil && targetChange == nil && !observationInvalidated && observationFailureStage == "" {
				payload["frame_geometry"] = lastFrameGeometry
			}
			if failedOperationIndex >= 0 {
				payload["failed_operation_index"] = failedOperationIndex
				payload["failed_action"] = failedAction
			}
			if len(completedReads) > 0 && pause == nil {
				payload["completed_reads"] = completedReads
			}
			if len(executedActionIndices) > 0 && pause == nil {
				payload["executed_action_indices"] = executedActionIndices
			}
			if len(readOutcomes) > 0 && pause == nil {
				payload["read_outcomes"] = readOutcomes
			}
			if invalidationFacts != nil {
				payload["invalidation"] = invalidationFacts
			}
			if invalidatedWait != nil {
				payload["wait"] = invalidatedWait
			}
			payload["needs_observation"] = needsObservation
			payload["observation_status"] = "not_observed"
			if currentObservation && !needsObservation {
				payload["observation_status"] = "current"
			}
			payload["observation_invalidated"] = observationInvalidated
			payload["effect_outcome_unknown"] = errors.Is(outputErr, errComputerEffectUnknown)
			if requiredNavigationURL != "" {
				payload["required_navigation_url"] = requiredNavigationURL
			}
		}
		if pause != nil {
			output.Safety = pause
			output.Attachments = nil
			if payload, ok := output.Result.(map[string]any); ok {
				delete(payload, "observation")
				delete(payload, "frame_geometry")
			}
		}
	}()
	for {
		var msg computerScriptMessage
		select {
		case <-ctx.Done():
			return result, ctx.Err()
		case msgValue, ok := <-p.lines:
			if !ok {
				if err := ctx.Err(); err != nil {
					return result, err
				}
				return result, errors.New("computer script connection closed")
			}
			msg = msgValue
		}
		switch msg.Type {
		case "ready":
			if msg.ProtocolVersion != 3 {
				return result, errors.New("computer script protocol mismatch")
			}
		case "log":
			var values []any
			if msg.ID != call.ToolCallID || json.Unmarshal(msg.Values, &values) != nil || values == nil || logBytes+len(msg.Values) > 65536 {
				return result, errors.New("invalid computer script output")
			}
			if stopped != nil || pause != nil || targetChange != nil {
				continue
			}
			logBytes += len(msg.Values)
			outputOrder = append(outputOrder, map[string]any{"kind": "log", "index": len(prefixLogs), "operation_index": operations - 1})
			prefixLogs = append(prefixLogs, values)
		case "operation":
			operations++
			failedOperationIndex, failedAction = operations-1, anyToString(msg.Operation["action"])
			if stopped != nil || pause != nil || operations > 50 || msg.ID == "" {
				return result, errors.New("computer script exceeded its operation boundary")
			}

			// Stop before a clearly exhausted read; check exact encoded size below.
			if (msg.Operation["action"] == "snapshot" || msg.Operation["action"] == "observe") && msg.Operation["emit"] != false {
				reserve := 40 * 1024
				if msg.Operation["full"] == true || msg.Operation["action"] == "observe" {
					reserve = 4 * 1024
				}
				if emittedBytes+reserve > 384*1024 {
					result.Result = map[string]any{"summary": args.Description, "completed_actions": completed, "action_executed": actionExecuted, "operations": operations, "completed": false, "script_error": "SCRIPT_OUTPUT_LIMIT", "output_limit": map[string]any{"stage": "before_observation", "delivered_observations": len(emittedObservations), "dispatch_status": "not_dispatched"}}
					return result, &computerScriptExecutionError{code: "SCRIPT_OUTPUT_LIMIT"}
				}
			}
			resolved := !computerBrowserTarget(target.Kind) || p.observations.resolveBrowserRefs(msg.Operation)
			inner, err := computerScriptOperation(call, msg.Operation)
			if !resolved {
				err = computerTargetFailure(call, "STALE_REFERENCE")
			}
			var observed TargetToolResult
			if msg.Operation["action"] == "help" {
				target, resolveErr := r.registry.ResolveTarget(ctx, call.TargetID)
				documentation, valid := computerScriptHelp(anyToString(msg.Operation["topic"]), computerBrowserTarget(target.Kind))
				err = resolveErr
				if err == nil && (!valid || len(msg.Operation) != 2) {
					err = computerTargetFailure(call, "INVALID_REQUEST")
				}
				if err == nil {
					err = call.revalidate(ctx)
				}
				observed.Result = map[string]any{"documentation": documentation}
			} else if err == nil {
				// Keep the target lease for the whole batch and serialize each
				// operation through its gate. Live viewers can sample between
				// operations without granting another thread control.
				var control *computerTargetControl
				var release func()
				control, release, err = r.acquireComputerControl(ctx, inner)
				if err == nil {
					observed, err = r.executeComputerToolLocked(ctx, inner, control)
					release()
				}
				if err != nil || takeoverResult(observed, err) {
					facts, _ := observed.Result.(map[string]any)
					diagnostic, _ := facts["connection_diagnostic"].(map[string]any)
					connectionDiagnostic = computerConnectionDiagnostic(diagnostic)
					failedInputProgress = computerInputProgress(facts["input_progress"])
					failedOperationPhase = computerActivityFailurePhase(facts)
				}
				if errors.Is(err, errComputerEffectUnknown) {
					if takeoverResult(observed, err) {
						safety := computerPauseSafety(observed, err)
						pause = &safety
					}
					// The failed operation's safe progress and same-target read
					// belong to this result alongside the completed prefix.
					facts, _ := observed.Result.(map[string]any)
					if facts["preparation_executed"] == true {
						preparationExecuted = true
					}
					result.Result = map[string]any{"summary": args.Description, "completed_actions": completed, "action_executed": actionExecuted, "operations": operations, "completed": false, "script_error": "SCRIPT_STOPPED"}
					payload := result.Result.(map[string]any)
					for _, key := range []string{"stage", "reason", "stop_reason", "target_state", "observation"} {
						if value, found := facts[key]; found {
							payload[key] = value
						}
					}
					result.ExecutionLocation = observed.ExecutionLocation
					return result, err
				}
			}
			// Explicit read recovery only: typed document invalidation, zero effects,
			// no control boundary and no automatic repeat. Never expose stale content.
			facts, _ := observed.Result.(map[string]any)
			var readFailure *targetToolPolicyError
			if msg.Operation["on_invalidated"] == "return" && computerOperationReturnsInvalidation(msg.Operation) && errors.As(err, &readFailure) && readFailure.code == "target_observation_unavailable" && facts["observation_invalidated"] == true && facts["reason"] == "document_changed" && facts["action_executed"] == false && facts["preparation_executed"] != true && len(computerInputProgress(facts["input_progress"])) == 0 && !takeoverResult(observed, err) && ctx.Err() == nil {
				if validationErr := call.revalidate(ctx); validationErr != nil {
					return result, validationErr
				}
				observationInvalidated, needsObservation, currentObservation = true, true, false
				lastObservation, lastFrameGeometry = nil, nil
				p.observations = computerObservationOutput{}
				observed.Result = map[string]any{"status": "invalidated", "reason": "document_changed", "observation_stage": facts["observation_stage"], "needs_observation": true, "observation_invalidated": true, "effect_outcome_unknown": false}
				if detail := computerInvalidationFacts(facts["invalidation"]); detail != nil {
					observed.Result.(map[string]any)["invalidation"] = detail
				}
				if detail := computerOperationDiagnostic(facts["diagnostic"]); detail != nil {
					observed.Result.(map[string]any)["diagnostic"] = detail
				}
				readOutcomes = append(readOutcomes, computerReadOutcome(msg.Operation, operations-1, "invalidated", observed.Result.(map[string]any)))
				if sendErr := send(map[string]any{"type": "operation_result", "id": msg.ID, "result": observed.Result}); sendErr != nil {
					return result, sendErr
				}
				failedOperationIndex, failedAction = -1, ""
				continue
			}
			if err != nil {
				stopped = err
				facts, _ := observed.Result.(map[string]any)
				failureStage = computerDiagnosticValue("stage", facts["stage"])
				if failure, ok := err.(*targetToolPolicyError); ok && failure.code == "ambiguous_download" {
					ambiguousDownloads, _ = facts["downloads"].([]any)
				}
				failureReason = computerDiagnosticValue("reason", facts["reason"])
				if errors.As(err, &navigationFailure) {
					lastObservation = nil
					result.Attachments = nil
					p.observations = computerObservationOutput{}
				}
				var failure *targetToolPolicyError
				if errors.As(err, &failure) && failure.code == "stale_reference" {
					needsObservation = true
				}
				if errors.As(err, &failure) && failure.code == "target_observation_unavailable" {
					payload, _ := observed.Result.(map[string]any)
					observationFailureStage = computerObservationStage(anyToString(payload["observation_stage"]))
					lastObservation = nil
					result.Attachments = nil
					p.observations = computerObservationOutput{}
				}
			}
			if takeoverResult(observed, err) {
				safety := computerPauseSafety(observed, err)
				pause = &safety
				stopped = ErrInteractionTakeoverRequired
			}
			if computerOperationReturnsInvalidation(msg.Operation) && pause == nil {
				status := "completed"
				if err != nil {
					status = "error"
				}
				readOutcomes = append(readOutcomes, computerReadOutcome(msg.Operation, operations-1, status, facts))
			}
			if payload, ok := observed.Result.(map[string]any); ok {
				argumentDiagnostic = computerOperationDiagnostic(payload["diagnostic"])
				invalidationFacts = computerInvalidationFacts(payload["invalidation"])
				if payload["observation_invalidated"] == true {
					invalidatedWait = computerWaitFacts(payload["wait"])
				}
				failedActionability = computerActionabilityFacts(payload["actionability"])
				if payload["needs_observation"] == true {
					needsObservation = true
				}
				if payload["preparation_executed"] == true {
					preparationExecuted = true
					observationInvalidated = true
					lastObservation = nil
				}
				requiredNavigationURL = anyToString(payload["required_navigation_url"])
				if payload["target_changed"] == true {
					targetChange = map[string]any{"target_changed": true, "opened_pages": payload["opened_pages"], "opener_tab_id": payload["opener_tab_id"]}
					stopped = errors.New("computer target changed")
					lastObservation = nil
					result.Attachments = nil
					p.observations = computerObservationOutput{}
				}
				if payload["action_executed"] == true {
					actionExecuted = true
					executedActionIndices = append(executedActionIndices, operations-1)
					needsObservation = true
					currentObservation = false
					lastObservation = nil
					lastFrameGeometry = nil
				}
				if value, ok := payload["frame_geometry"]; ok {
					lastFrameGeometry = value
				}
				if err == nil && (observed.Safety == nil || observed.Safety.SafeToSendToModel) && (payload["observation"] != nil || len(observed.Attachments) > 0) {
					currentObservation, needsObservation, observationInvalidated = true, false, false
				}
				if err == nil && computerOperationReturnsInvalidation(msg.Operation) && payload["observation_invalidated"] != true && payload["target_changed"] != true && (observed.Safety == nil || observed.Safety.SafeToSendToModel) {
					read := map[string]any{"operation_index": operations - 1, "action": msg.Operation["action"]}
					for _, key := range []string{"scope", "source", "ref", "frame_id", "frame_document_id", "document_id"} {
						if value, ok := payload[key]; ok {
							read[key] = value
						}
					}
					completedReads = append(completedReads, read)
				}
				if observation, ok := payload["observation"]; ok {
					if tree, ok := observation.(map[string]any); ok {
						tree = cloneAnyMap(tree)
						tree["read_options_scope"] = "method_inventory"
						tree["read_options"] = []string{"node", "snapshot", "source", "screenshot"}
						if computerBrowserTarget(target.Kind) {
							tree["read_options"] = []string{"node", "snapshot", "source", "query", "count", "rows", "text", "screenshot"}
						}
						for _, field := range []string{"root_ref", "limit"} {
							if value, exists := msg.Operation[field]; exists {
								tree[field] = value
							}
						}
						for _, field := range []string{"url", "title"} {
							if value, exists := payload[field]; exists {
								tree[field] = value
							}
						}
						if msg.Operation["action"] == "snapshot" {
							delete(tree, "semantic_schema_version")
							if nodes, ok := tree["nodes"].([]any); ok {
								compact := make([]any, 0, len(nodes))
								for _, raw := range nodes {
									node, ok := raw.(map[string]any)
									if !ok {
										continue
									}
									node = cloneAnyMap(node)
									node["role"] = node["canonical_role"]
									delete(node, "canonical_role")
									// Keep the source role available in the returned node.
									compact = append(compact, node)
								}
								tree["nodes"] = compact
							}
						}
						observation, payload["observation"] = tree, tree
					}
					if msg.Operation["emit"] != false {
						lastObservation = observation
						scope, _ := json.Marshal([]any{msg.Operation["root_ref"], msg.Operation["limit"]})
						observationScope, fullObservation = string(scope), msg.Operation["full"] == true
						if err == nil && (observed.Safety == nil || observed.Safety.SafeToSendToModel) {
							nextObservations := p.observations
							var projection any
							if computerBrowserTarget(target.Kind) && msg.Operation["lean"] == true {
								projection = nextObservations.renderBrowser(observation, fullObservation)
							} else {
								nextObservations = computerObservationOutput{}
								projection = nextObservations.render(observation, observationScope, fullObservation)
							}
							emission := map[string]any{"operation_index": operations - 1, "target_id": call.TargetID, "observation": projection}
							encoded, encodeErr := json.Marshal(emission)
							if encodeErr != nil {
								return result, encodeErr
							}
							if emittedBytes+len(encoded) > 384*1024 {
								result.Result = map[string]any{"completed": false, "script_error": "SCRIPT_OUTPUT_LIMIT", "output_limit": map[string]any{"stage": "after_observation", "delivered_observations": len(emittedObservations), "observation_emitted": false}}
								return result, &computerScriptExecutionError{code: "SCRIPT_OUTPUT_LIMIT"}
							}
							p.observations = nextObservations
							emittedBytes += len(encoded)
							outputOrder = append(outputOrder, map[string]any{"kind": "observation", "index": len(emittedObservations), "operation_index": operations - 1})
							emittedObservations = append(emittedObservations, emission)
							lastObservation = projection
						}

					}
					observationInvalidated = false
				}
				if payload["observation_invalidated"] == true {
					lastObservation = nil
					result.Attachments = nil
					observationInvalidated = true
					// A receipt invalidates the screen, not the identity of a retained
					// field. The controller still revalidates every resolved reference.
					if payload["action_executed"] != true {
						p.observations = computerObservationOutput{}
					}
				}
			}
			if stopped == nil {
				completed = append(completed, anyToString(msg.Operation["action"]))
				for _, image := range observed.Attachments {
					entry := map[string]any{"kind": "image", "index": len(emittedImages), "operation_index": operations - 1, "resource_ref": image.ResourceRef}
					if payload, ok := observed.Result.(map[string]any); ok && payload["image"] != nil {
						entry["image"] = payload["image"]
					}
					outputOrder = append(outputOrder, entry)
					emittedImages = append(emittedImages, image)
				}
				result.Attachments = append(result.Attachments, observed.Attachments...)
				result.ExecutionLocation = observed.ExecutionLocation
			}
			if stopped != nil && navigationFailure == nil {
				if payload, ok := observed.Result.(map[string]any); ok && payload["action_executed"] == true {
					completed = append(completed, anyToString(msg.Operation["action"]))
				}
			}
			// Cancellation belongs to the host invocation. Returning it does not
			// depend on a reply from the interpreter being retired. Prefix facts
			// above remain authoritative, including a confirmed late completion.
			if errors.Is(stopped, context.Canceled) || errors.Is(stopped, context.DeadlineExceeded) {
				return result, stopped
			}
			if stopped == nil {
				failedOperationIndex, failedAction = -1, ""
			}
			response := map[string]any{"type": "operation_result", "id": msg.ID, "result": observed.Result}
			if stopped != nil {
				response["error"] = "HOST_OPERATION_STOPPED"
			}
			if err := send(response); err != nil {
				return result, err
			}
		case "result", "error":
			if msg.ID != call.ToolCallID {
				return result, errors.New("computer script response identity mismatch")
			}
			result.Result = map[string]any{"summary": args.Description, "completed_actions": completed, "action_executed": actionExecuted, "operations": operations, "logs": msg.Result["logs"], "truncated": msg.Result["truncated"] == true, "observation": lastObservation, "completed": stopped == nil && msg.Type == "result"}
			if limit := computerOutputLimitFacts(msg.Result["output_limit"]); limit != nil {
				result.Result.(map[string]any)["output_limit"] = limit
			}
			if observationInvalidated {
				result.Result.(map[string]any)["observation_invalidated"] = true
			}
			if pause != nil {
				result.Safety = pause
				result.Attachments = nil
				// Earlier non-secret observations may precede login. Only closed
				// progress facts cross a sensitive pause.
				delete(result.Result.(map[string]any), "observation")
				delete(result.Result.(map[string]any), "logs")
				return result, nil
			}
			if targetChange != nil {
				for key, value := range targetChange {
					result.Result.(map[string]any)[key] = value
				}
				delete(result.Result.(map[string]any), "observation")
				return result, nil
			}
			if observationFailureStage != "" {
				result.Result.(map[string]any)["observation_stage"] = observationFailureStage
				delete(result.Result.(map[string]any), "observation")
			}
			if navigationFailure != nil {
				for key, value := range navigationFailure.facts() {
					result.Result.(map[string]any)[key] = value
				}
				result.Result.(map[string]any)["script_error"] = string(navigationFailure.code)
				delete(result.Result.(map[string]any), "observation")
				return result, navigationFailure
			}
			if lastObservation != nil && observationFailureStage == "" {
				result.Result.(map[string]any)["observation"] = lastObservation
			}
			if stopped != nil || msg.Type == "error" {
				code := "SCRIPT_STOPPED"
				if diagnostic, ok := msg.Result["diagnostic"].(map[string]any); ok && stopped == nil {
					switch safe := anyToString(diagnostic["code"]); safe {
					case "SCRIPT_ARGUMENT_ERROR", "SCRIPT_REFERENCE_ERROR", "SCRIPT_TYPE_ERROR", "SCRIPT_SYNTAX_ERROR", "SCRIPT_RUNTIME_ERROR", "SCRIPT_OUTPUT_LIMIT", "SCRIPT_OPERATION_LIMIT", "SCRIPT_CONCURRENT_OPERATION", "SCRIPT_TIMEOUT", "SCRIPT_NO_PROGRESS", "SCRIPT_UNFINISHED_OPERATIONS", "CONDITION_TIMEOUT":
						code = safe
					}
				}
				var failure *targetToolPolicyError
				if errors.As(stopped, &failure) {
					code = strings.ToUpper(failure.code)
				}
				result.Result.(map[string]any)["script_error"] = code
				if stopped == nil {
					if diagnostic := computerScriptDiagnostic(msg.Result["diagnostic"], args.Code); diagnostic != nil {
						result.Result.(map[string]any)["diagnostic"] = diagnostic
						if code == "CONDITION_TIMEOUT" && diagnostic["method"] == "locator.requireState" {
							if index, ok := diagnostic["operation_index"].(int); ok && index < len(completed) && completed[index] == "wait" {
								failedOperationIndex, failedAction = index, "wait"
							}
						}
					}
				}
				healthy = stopped == nil && msg.Result["context_reusable"] == true && ctx.Err() == nil
				return result, &computerScriptExecutionError{code: code}
			}
			healthy = true
			return result, nil
		default:
			return result, errors.New("invalid computer script protocol")
		}
	}
}

func computerOperationMutates(op map[string]any) bool {
	if op["action"] == "clipboard" {
		return op["operation"] == "write"
	}
	switch anyToString(op["action"]) {
	case "geometry", "capabilities", "source", "selection", "observe", "snapshot", "read", "text", "query", "table", "attribute", "help", "wait", "screenshot", "wait_for_download", "download_cursor", "read_download":
		return false
	default:
		return true
	}
}

// Explicit data results are available only for page reads, never effects or
// waits with their own condition/deadline contract.
func computerOperationReturnsInvalidation(op map[string]any) bool {
	switch anyToString(op["action"]) {
	case "snapshot", "observe", "screenshot", "read", "text", "query", "table", "attribute", "source", "geometry", "selection":
		return true
	default:
		return false
	}
}

func computerScriptOperation(parent TargetToolCall, operation map[string]any) (TargetToolCall, error) {
	call := parent
	call.scriptOperation = true
	call.ToolName = "computer.action"
	args := cloneAnyMap(operation)
	if value, ok := args["on_invalidated"]; ok {
		if !computerOperationReturnsInvalidation(operation) || value != "throw" && value != "return" {
			return TargetToolCall{}, computerTargetFailure(parent, "INVALID_REQUEST")
		}
		delete(args, "on_invalidated")
	}

	switch anyToString(operation["action"]) {
	case "observe", "snapshot":
		call.ToolName = "computer_observe"
		delete(args, "action")

		for _, option := range []string{"emit", "full", "lean"} {
			if value, exists := args[option]; exists {
				if _, ok := value.(bool); !ok {
					return TargetToolCall{}, computerTargetFailure(parent, "INVALID_REQUEST")
				}
				delete(args, option)
			}
		}
	case "screenshot":
		call.ToolName = "computer_capture_screenshot"
		delete(args, "action")
	case "back":
		call.ToolName = "browser_go_back"
		delete(args, "action")
	case "navigate", "reload":
		call.ToolName = "browser_" + anyToString(operation["action"])
		delete(args, "action")
	case "wait_for_download", "download_cursor", "read_download", "save_download":
		call.ToolName = "browser." + anyToString(operation["action"])
		delete(args, "action")
	case "type":
		call.ToolName = "computer_type_text"
		delete(args, "action")
	case "double_click":
		call.ToolName = "computer_double_click"
		delete(args, "action")
	case "scroll":
		if operation["selector"] == nil {
			call.ToolName = "computer_scroll"
			delete(args, "action")
		}
	case "geometry", "capabilities", "source", "selection", "hover", "select_text", "select_range", "select_all", "replace_selection", "copy", "cut", "paste", "set_files", "set_value", "perform_action", "clipboard", "input_sequence", "read", "text", "query", "table", "attribute", "click", "fill", "key", "wait", "pointer_click", "drag":
	default:
		return TargetToolCall{}, computerTargetFailure(parent, "INVALID_REQUEST")
	}
	for _, key := range []string{"target", "target_id", "thread_id", "turn_id", "run_id", "user_control", "recovery_observation", "allow_foreground", "full_access", "allowed_origins", "allowed_navigation_urls", "allowed_apps"} {
		if _, ok := args[key]; ok {
			return TargetToolCall{}, computerTargetFailure(parent, "TARGET_NOT_ALLOWED")
		}
	}
	body, err := json.Marshal(args)
	call.Arguments = body
	return call, err
}

// Execution failures may follow effects. They are never argument-regeneration feedback.
type computerScriptExecutionError struct{ code string }

func computerScriptErrorCode(code string) aitools.ErrorCode {
	switch strings.ToUpper(strings.TrimSpace(code)) {
	case "AMBIGUOUS_ELEMENT":
		return aitools.ErrorCodeAmbiguousElement
	case "STALE_REFERENCE":
		return aitools.ErrorCodeStaleReference
	case "ELEMENT_NOT_FOUND":
		return aitools.ErrorCodeElementNotFound
	case "ELEMENT_NOT_ACTIONABLE":
		return aitools.ErrorCodeElementNotActionable
	case "CONDITION_TIMEOUT":
		return aitools.ErrorCodeConditionTimeout
	case "TARGET_CAPABILITY_UNAVAILABLE":
		return aitools.ErrorCodeTargetCapabilityUnavailable
	case "TARGET_PERMISSION_REQUIRED":
		return aitools.ErrorCodeTargetPermissionRequired
	case "TARGET_NOT_ALLOWED":
		return aitools.ErrorCodeTargetNotAllowed
	case "TARGET_OBSERVATION_UNAVAILABLE":
		return aitools.ErrorCodeTargetObservationUnavailable
	case "NAVIGATION_FAILED":
		return aitools.ErrorCodeNavigationFailed
	case "NAVIGATION_TIMEOUT":
		return aitools.ErrorCodeNavigationTimeout
	case "INVALID_REQUEST", "INVALID_COMPUTER_ARGUMENTS", "SCRIPT_ARGUMENT_ERROR":
		return aitools.ErrorCodeInvalidArguments
	case "TARGET_ACTION_FAILED":
		return aitools.ErrorCodeTargetActionFailed
	case "SCRIPT_OUTPUT_LIMIT":
		return aitools.ErrorCodeScriptOutputLimit
	case "TAKEOVER_REQUIRED":
		return aitools.ErrorCodeTakeoverRequired
	case "TARGET_CONNECTION_REQUIRED":
		return aitools.ErrorCodeTargetConnectionRequired
	default:
		return aitools.ErrorCodeScriptFailed
	}
}

func (e *computerScriptExecutionError) Error() string {
	return "Computer script stopped before completion (" + e.code + ")"
}

func computerScriptTargetResolutionFailure(err error, target string) error {
	if errors.Is(err, errTargetNotRegistered) || errors.Is(err, errTargetAmbiguous) {
		return &targetToolPolicyError{code: "target_unavailable", tool: "computer_exec", target: target, targetState: "unavailable"}
	}
	return err
}
