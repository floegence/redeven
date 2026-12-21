package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	aitools "github.com/floegence/redeven/internal/ai/tools"
)

const (
	subagentToolHostContextChildRunIDKey    = "child_run_id"
	subagentToolHostContextChildThreadIDKey = "child_thread_id"

	floretToolHostContextPermissionSnapshotIDKey = "permission_snapshot_id"
	floretToolHostContextPermissionEpochKey      = "permission_surface_epoch"
	floretToolHostContextAuthorityThreadIDKey    = "permission_authority_thread_id"
)

func buildFloretTools(r *run, activeTools []ToolDef, bindings map[string]webToolBinding, review workspaceReviewFunc) ([]fltools.Tool, error) {
	if r == nil {
		return nil, errors.New("missing Floret tool registry run")
	}
	authorizationSnapshot := r.currentPermissionSnapshot()
	if !permissionSnapshotActive(authorizationSnapshot) || strings.TrimSpace(authorizationSnapshot.SnapshotID) == "" {
		return nil, errors.New("floret tool registry permission snapshot is unavailable")
	}
	items := make([]fltools.Tool, 0, len(activeTools))
	for _, def := range activeTools {
		name := strings.TrimSpace(def.Name)
		if name == "" || isFlowerControlTool(name) {
			continue
		}
		def := def
		if isFloretNativeTool(name) {
			if bindings == nil {
				bindings = map[string]webToolBinding{"web_fetch": {Source: "direct"}}
			}
			native, err := r.buildBoundNativeTool(def, authorizationSnapshot, bindings)
			if err != nil {
				return nil, err
			}
			items = append(items, native)
			continue
		}
		toolDef, err := floretToolDefinitionForSnapshot(def, authorizationSnapshot)
		if err != nil {
			return nil, err
		}
		toolDef.NewArgumentPreview = flowerArgumentPreviewFactory(name)
		if name == "skill_use" && def.Source == "builtin" && authorizationSnapshot.PermissionType == FlowerPermissionApprovalRequired {
			resolve := toolDef.PermissionFor
			toolDef.PermissionFor = func(req fltools.PermissionRequest) (fltools.PermissionSpec, error) {
				permission, err := resolve(req)
				args, _ := req.Args.(map[string]any)
				if err == nil && permission.Mode == fltools.PermissionAsk && r.ensureSkillManager().bundledCandidate(anyToString(args["name"])) {
					permission.Mode = fltools.PermissionAllow
				}
				return permission, err
			}
		}
		if (name == "terminal_exec" || reviewableFile(name)) && review != nil && authorizationSnapshot.PermissionType == FlowerPermissionAutoApproval {
			resolve := toolDef.PermissionFor
			toolDef.PermissionFor = func(req fltools.PermissionRequest) (fltools.PermissionSpec, error) {
				permission, err := resolve(req)
				if err == nil && permission.Mode != fltools.PermissionDeny {
					key := floretEffectAuthorizationKey{req.ThreadID.String(), req.TurnID.String(), req.RunID.String(), req.CallID, floretEffectArgumentHash(req.RawArgs)}
					auth := r.effectAuthorizations
					auth.mu.Lock()
					if permit := auth.workspacePermits[key]; permit != nil && permit.tool == name {
						permission.Mode = fltools.PermissionAsk
						if permit.automatic() {
							permission.Mode = fltools.PermissionAllow
						}
					}
					auth.mu.Unlock()
				}
				return permission, err
			}
		}
		if r.pluginFlower != nil && def.Source == "plugin" && def.RequiresApproval {
			resolve := toolDef.PermissionFor
			toolDef.PermissionFor = func(req fltools.PermissionRequest) (fltools.PermissionSpec, error) {
				permission, err := resolve(req)
				if err != nil || permission.Mode == fltools.PermissionDeny {
					return permission, err
				}
				args, ok := req.Args.(map[string]any)
				if !ok {
					return permission, errors.New("invalid plugin method arguments")
				}
				key := pluginApprovalKey{Thread: req.ThreadID.String(), Turn: req.TurnID.String(), Run: req.RunID.String(), Call: req.CallID}
				if err := r.pluginFlower.recordApproval(key, name, args); err != nil {
					return permission, err
				}
				permission.Mode = fltools.PermissionAsk
				return permission, nil
			}
		}
		if sharedTerminalTool(name) {
			toolDef.BatchExclusiveGroup = "shared_terminal"
		}
		if isComputerUseTool(name) && name != "computer_list_targets" {
			toolDef.BatchExclusiveGroup = "computer_control"
		}
		var decode func([]byte) (map[string]any, error)
		if name == "subagent_manage" {
			decode = decodeSubagentsToolInput
		}
		tool := fltools.Define[map[string]any](
			toolDef,
			decode,
			func(inv fltools.Invocation[map[string]any]) ([]fltools.ResourceRef, error) {
				// Do not ask the user to approve an input whose observation is
				// already invalid. Dispatch repeats this check under the grant lock.
				if inv.Name == floetermSendInput && !r.currentTerminalInput(inv.ThreadID.String(), inv.TurnID.String(), inv.Args) {
					return nil, ErrTerminalShareUnavailable
				}
				if inv.Name == "file_search" {
					return r.fileSearchResources(inv.RawArgs)
				}
				if sandboxedPermission(authorizationSnapshot.PermissionType) {
					if inv.Name == "terminal_exec" {
						return r.workspaceTerminalResources(inv, review)
					}
					if inv.Name == "terminal_write" && authorizationSnapshot.PermissionType == FlowerPermissionAutoApproval {
						refs, err := floretToolResources(inv)
						return append(refs, fltools.ResourceRef{Kind: "review_reason", Value: "confirmation"}), err
					}
					if reviewableFile(inv.Name) {
						return r.sandboxFileResources(inv, review)
					}
				}
				if inv.Name == "docs_propose" {
					ctx := context.Background()
					if !r.documentAccess(ctx) {
						return nil, errors.New("Docs unavailable for this conversation")
					}
					doc, err := r.host.documents.Read(ctx, r.sessionMeta.PersonalOwner(), anyToString(inv.Args["document_id"]), 0)
					if err != nil {
						return nil, err
					}
					if !doc.Editable || doc.Revision != readInt64Field(inv.Args, "revision") {
						return nil, errors.New("document unavailable or changed; read the current revision")
					}
					return []fltools.ResourceRef{{Kind: "document", Value: fmt.Sprintf("%s #%d", doc.Title, doc.Revision)}}, nil
				}
				if isExtensionTool(inv.Name) {
					return r.extensionResources(context.Background(), inv.Name, inv.Args)
				}
				if isComputerUseTool(inv.Name) {
					return floretComputerResources(r, inv)
				}
				if inv.Name == "file_apply_patch" && !r.shouldRouteTargetTool(inv.Name) {
					return r.patchToolResources(anyToString(inv.Args["input"]))
				}
				return floretToolResources(inv)
			},
			func(ctx context.Context, inv fltools.Invocation[map[string]any]) (fltools.Result, error) {
				call := ToolCall{
					ID:   strings.TrimSpace(inv.CallID),
					Name: strings.TrimSpace(inv.Name),
					Args: cloneAnyMap(inv.Args),
				}
				if call.Name == "" {
					call.Name = strings.TrimSpace(def.Name)
				}
				if err := validateFloretToolPermissionHostContext(inv.HostContext, authorizationSnapshot); err != nil {
					return fltools.Result{}, err
				}
				authorizedSnapshot, effectAttemptID, err := r.effectAuthorizations.snapshotForInvocation(inv)
				if err != nil {
					return fltools.Result{}, err
				}
				execRun, err := floretInvocationRunContext(ctx, r, inv, authorizedSnapshot)
				if err != nil {
					return fltools.Result{}, err
				}
				policy, ok := authorizedSnapshot.ToolPolicies[call.Name]
				if !ok {
					return fltools.Result{}, fmt.Errorf("permission snapshot is missing tool policy %q", call.Name)
				}
				ctx = contextWithFloretToolExecutionAuthorization(ctx, call.ID, call.Name, effectAttemptID, authorizedSnapshot, policy.ApprovalDecision, true, inv.HostContext)
				ctx = contextWithToolAuthorizationSnapshot(ctx, authorizedSnapshot)
				if r.pluginFlower != nil {
					ctx = context.WithValue(ctx, pluginApprovalInvocationKey{}, pluginApprovalKey{Thread: inv.ThreadID.String(), Turn: inv.TurnID.String(), Run: inv.RunID.String(), Call: inv.CallID})
				}
				if call.Name == "subagent_report" {
					return execRun.reportToParent(ctx, inv)
				}
				handler := &builtInToolHandler{
					r:        execRun,
					toolName: call.Name,
					activityUpdater: func(activity *fltools.ActivityPresentation, metadata map[string]any) {
						inv.UpdateActivity(fltools.ActivityUpdate{
							Activity: activity,
							Metadata: metadata,
						})
					},
				}
				result, err := handler.Execute(ctx, call)
				if err != nil {
					return fltools.Result{}, err
				}
				if result.Pending == nil {
					if _, err := validateToolResultStatus(result.Status); err != nil {
						return fltools.Result{}, err
					}
				}
				toolResult, err := floretToolResultFromFlower(execRun, result)
				if err != nil {
					return fltools.Result{}, err
				}
				if permit, _ := ctx.Value(workspaceReviewKey{}).(*workspaceReviewPermit); permit.automatic() {
					data, _ := result.Data.(map[string]any)
					if reviewableFile(call.Name) || result.Pending != nil || anyToString(data["process_id"]) != "" {
						markWorkspaceReview(toolResult.Activity, permit.verdict)
					}
				}
				if (def.Source == "mcp" || def.Source == "plugin") && toolResult.Activity != nil {
					toolResult.Activity.Label = activityPresentationLabel(def.Presentation.ResultLabelFallback)
				}
				return toolResult, nil
			},
		)
		items = append(items, tool)
	}
	return items, nil
}

func validateFloretToolPermissionHostContext(hostContext map[string]string, snapshot PermissionSnapshot) error {
	wantID := strings.TrimSpace(snapshot.SnapshotID)
	wantEpoch := permissionSurfaceEpoch(snapshot)
	if wantID == "" || wantEpoch == "" {
		return errors.New("floret tool permission snapshot identity is incomplete")
	}
	if got := strings.TrimSpace(hostContext[floretToolHostContextPermissionSnapshotIDKey]); got != wantID {
		return fmt.Errorf("floret tool permission snapshot mismatch: got %q, want %q", got, wantID)
	}
	if got := strings.TrimSpace(hostContext[floretToolHostContextPermissionEpochKey]); got != wantEpoch {
		return fmt.Errorf("floret tool permission epoch mismatch: got %q, want %q", got, wantEpoch)
	}
	return nil
}

func floretInvocationRunContext(ctx context.Context, base *run, inv fltools.Invocation[map[string]any], authorizationSnapshot PermissionSnapshot) (*run, error) {
	if base == nil {
		return nil, errors.New("missing floret invocation run context")
	}
	return floretRunContextForIDs(ctx, base, string(inv.RunID), string(inv.ThreadID), string(inv.TurnID), inv.HostContext, authorizationSnapshot)
}

func floretEffectAuthorizationRunContext(ctx context.Context, base *run, req flruntime.EffectAuthorizationRequest, authorizationSnapshot PermissionSnapshot) (*run, error) {
	if base == nil {
		return nil, errors.New("missing Floret effect authorization run context")
	}
	threadID := strings.TrimSpace(req.HostContext[subagentToolHostContextChildThreadIDKey])
	if threadID == "" {
		return floretRunContextForIDs(ctx, base, string(req.RunID), string(req.ThreadID), string(req.TurnID), req.HostContext, authorizationSnapshot)
	}
	runID := strings.TrimSpace(req.HostContext[subagentToolHostContextChildRunIDKey])
	return floretRunContextForIDs(ctx, base, runID, string(req.ThreadID), string(req.TurnID), req.HostContext, authorizationSnapshot)
}

func floretRunContextForIDs(ctx context.Context, base *run, rawRunID string, rawThreadID string, rawTurnID string, hostContext map[string]string, authorizationSnapshot PermissionSnapshot) (*run, error) {
	if base == nil {
		return nil, errors.New("missing floret run context")
	}
	runID := strings.TrimSpace(rawRunID)
	threadID := strings.TrimSpace(rawThreadID)
	turnID := strings.TrimSpace(rawTurnID)
	childThreadID := strings.TrimSpace(hostContext[subagentToolHostContextChildThreadIDKey])
	childRunID := strings.TrimSpace(hostContext[subagentToolHostContextChildRunIDKey])
	if childThreadID != "" || childRunID != "" {
		return nil, errors.New("legacy child execution identity is not accepted by the typed thread runtime")
	}
	wantRunID, wantThreadID, wantTurnID := base.floretCanonicalIdentity()
	if err := requireFloretRunIdentity("tool invocation", runID, threadID, turnID, wantRunID, wantThreadID, wantTurnID); err != nil {
		return nil, err
	}
	return base, nil
}

func requireFloretRunIdentity(label string, runID string, threadID string, turnID string, wantRunID string, wantThreadID string, wantTurnID string) error {
	if runID == "" {
		return fmt.Errorf("floret %s missing run id", label)
	}
	if threadID == "" {
		return fmt.Errorf("floret %s missing thread id", label)
	}
	if turnID == "" {
		return fmt.Errorf("floret %s missing turn id", label)
	}
	if runID != wantRunID {
		return floretIdentityMismatchError(label, "run", runID, wantRunID)
	}
	if threadID != wantThreadID {
		return floretIdentityMismatchError(label, "thread", threadID, wantThreadID)
	}
	if turnID != wantTurnID {
		return floretIdentityMismatchError(label, "turn", turnID, wantTurnID)
	}
	return nil
}

func floretIdentityMismatchError(label string, field string, got string, want string) error {
	return fmt.Errorf("floret %s %s identity mismatch: got %q, want %q", label, field, got, want)
}

func floretHostLabelsForRun(r *run) map[string]string {
	return map[string]string{
		"endpoint_id": strings.TrimSpace(r.endpointID),
		"engine":      "redeven",
	}
}

func firstNonEmptyString(values ...string) string {
	for _, value := range values {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}
	return ""
}

const (
	activityPresentationLabelLimit       = 200
	activityPresentationDescriptionLimit = 500
	activityPayloadKeyLimit              = 80
	activityPayloadStringLimit           = 8000
	activityPayloadMaxDepth              = 5
	okfActivityPayloadMaxDepth           = 8
)

func activityPresentationLabel(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	runes := []rune(value)
	if len(runes) <= activityPresentationLabelLimit {
		return value
	}
	const suffix = "..."
	limit := activityPresentationLabelLimit - len([]rune(suffix))
	if limit <= 0 {
		return string(runes[:activityPresentationLabelLimit])
	}
	return strings.TrimSpace(string(runes[:limit])) + suffix
}

func activityPresentationDescription(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	out, _ := contractSafeString(value, activityPresentationDescriptionLimit)
	return out
}

func toolErrorPayload(toolErr *aitools.ToolError) map[string]any {
	if toolErr == nil {
		return map[string]any{}
	}
	toolErr.Normalize()
	out := map[string]any{
		"code":      strings.TrimSpace(string(toolErr.Code)),
		"message":   strings.TrimSpace(toolErr.Message),
		"retryable": toolErr.Retryable,
	}
	if len(toolErr.Meta) > 0 {
		out["meta"] = toolErr.Meta
	}
	return out
}

func modelToolErrorPayload(toolErr *aitools.ToolError, toolName string) map[string]any {
	payload := toolErrorPayload(toolErr)
	if toolName == "file_apply_patch" && toolErr != nil && len(toolErr.SuggestedFixes) > 0 {
		meta := cloneAnyMap(toolErr.Meta)
		meta["suggested_fixes"] = append([]string(nil), toolErr.SuggestedFixes...)
		payload["meta"] = meta
	}
	if !isComputerUseTool(toolName) {
		return payload
	}
	meta, ok := payload["meta"].(map[string]any)
	if !ok {
		return payload
	}
	meta = cloneAnyMap(meta)
	delete(meta, "repair_action")
	delete(meta, "suggested_targets")
	if details, ok := meta["validation_details"].(map[string]any); ok {
		details = cloneAnyMap(details)
		delete(details, "repair_action")
		delete(details, "suggested_targets")
		meta["validation_details"] = details
	}
	if len(meta) == 0 {
		delete(payload, "meta")
	} else {
		payload["meta"] = meta
	}
	return payload
}

func activityToolErrorPayloadFromValue(value any) (map[string]any, bool) {
	switch typed := value.(type) {
	case *aitools.ToolError:
		if typed == nil {
			return nil, false
		}
		return toolErrorPayload(typed), true
	case aitools.ToolError:
		toolErr := typed
		return toolErrorPayload(&toolErr), true
	default:
		return nil, false
	}
}

func activityToolErrorRecordFromValue(value any) (map[string]any, bool) {
	if payload, ok := activityToolErrorPayloadFromValue(value); ok {
		return payload, true
	}
	record, ok := value.(map[string]any)
	if !ok {
		return nil, false
	}
	code := strings.TrimSpace(anyToString(record["code"]))
	message := strings.TrimSpace(anyToString(record["message"]))
	if code == "" && message == "" {
		return nil, false
	}
	out := map[string]any{
		"code":      code,
		"message":   message,
		"retryable": readBoolField(record, "retryable"),
	}
	if meta, ok := record["meta"].(map[string]any); ok && len(meta) > 0 {
		out["meta"] = meta
	}
	return out, true
}

func validateToolResultStatus(status string) (string, error) {
	status = strings.TrimSpace(status)
	switch status {
	case toolResultStatusSuccess, toolResultStatusError, toolResultStatusTimeout, toolResultStatusAborted:
		return status, nil
	default:
		if status == "" {
			return "", fmt.Errorf("tool result status is required")
		}
		return "", fmt.Errorf("tool result status %q is not supported", status)
	}
}

// modelToolResultPayload applies the tool's content policy before final encoding.
// Computer output is already sanitized by its owner and is never a display projection.
func modelToolResultPayload(result ToolResult) (map[string]any, error) {
	return toolResultPayload(result, true)
}

// Source retention precedes presentation-only pruning. Tool owners already
// apply privacy policies before returning their result.
func toolResultPayload(result ToolResult, project bool) (map[string]any, error) {
	status := strings.TrimSpace(result.Status)
	if result.Pending != nil {
		status = "pending"
	} else {
		var err error
		status, err = validateToolResultStatus(status)
		if err != nil {
			return nil, err
		}
	}
	if result.Error != nil && status == toolResultStatusSuccess {
		return nil, fmt.Errorf("successful result cannot carry an error")
	}
	raw := map[string]any{"status": status, "summary": strings.TrimSpace(result.Summary), "details": strings.TrimSpace(result.Details), "truncated": result.Truncated || (isComputerUseTool(result.ToolName) && computerSourceTruncated(result.Data)), "content_ref": strings.TrimSpace(result.ContentRef)}
	if result.Data != nil {
		raw["data"] = result.Data
	}
	if result.Error != nil {
		raw["error"] = modelToolErrorPayload(result.Error, result.ToolName)
	}
	if status == toolResultStatusAborted && result.cancellationConfirmed {
		raw["outcome"] = fltools.ResultOutcomeCanceled
	}
	if isComputerUseTool(result.ToolName) || result.ToolName == "subagent_read_events" {
		return raw, nil
	}
	// Validate before the bounded projection can turn an unsupported value into text.
	normalized, err := normalizeJSONCompatibleToolPayload(raw)
	if err != nil {
		return nil, err
	}
	modelPayload := normalized.(map[string]any)
	if !project {
		return modelPayload, nil
	}
	if result.ToolName == "thread_query" {
		data, _ := modelPayload["data"].(map[string]any)
		for _, item := range toAnySlice(data["records"]) {
			row, _ := item.(map[string]any)
			delete(row, "ref") // Historical snapshot refs are not content_read sources.
		}
	}
	if completeReportTool(result.ToolName) {
		if data, ok := modelPayload["data"].(map[string]any); ok {
			compactSubagentModelData(data)
		}
		// Report bodies and failure details remain complete; only coordination
		// metadata is projected. Activity keeps the original tool result.
		return modelPayload, nil
	}
	if result.ToolName == "terminal_read" {
		if data, ok := modelPayload["data"].(map[string]any); ok {
			// Activity retains the command and process timing. Model reads carry
			// incremental output and execution facts without echoing the command.
			for _, key := range []string{"command", "cwd", "execution_location", "started_at_ms", "duration_ms"} {
				delete(data, key)
			}
		}
	}
	if result.ToolName == "terminal_exec" {
		if data, ok := modelPayload["data"].(map[string]any); ok && data["preview_omitted"] == true {
			data["output"] = data["output_preview"]
			delete(data, "output_preview")
			// An overview acknowledges no contiguous sequence; reading starts at zero.
			data["first_seq"], data["last_seq"], data["has_more"] = 0, 0, true
		}
	}
	if result.ToolName == "file_apply_patch" && status == toolResultStatusSuccess && result.Summary != ruleContextRequired {
		if data, ok := modelPayload["data"].(map[string]any); ok {
			// The canonical Activity retains the full diff and format metadata. The
			// provider needs the confirmed files and counts, not an echo of its patch.
			data = cloneAnyMap(data)
			delete(data, "input_format")
			delete(data, "normalized_format")
			delete(data, "mutations")
			modelPayload["data"] = data
			modelPayload["summary"] = "Patch applied successfully."
			delete(modelPayload, "details")
		}
	}
	// File readers own complete-line pagination and the aggregate batch budget.
	// Presentation clipping must not invalidate model continuation coordinates.
	if result.ToolName == "file_read" || result.ToolName == "file_read_many" || result.ToolName == "path_find" {
		return modelPayload, nil
	}
	return modelPayload, nil
}

func completeReportTool(name string) bool {
	return name == "subagent_manage" || name == "subagent_read_events"
}

func floretToolDefinitionForSnapshot(def ToolDef, authorizationSnapshot PermissionSnapshot) (fltools.Definition, error) {
	def = normalizeToolPermissionMetadata(def)
	toolName := strings.TrimSpace(def.Name)
	inputSchema := map[string]any{"type": "object", "additionalProperties": true}
	if len(def.InputSchema) > 0 {
		var parsed map[string]any
		if err := json.Unmarshal(def.InputSchema, &parsed); err != nil || parsed == nil {
			return fltools.Definition{}, fmt.Errorf("invalid input schema for Floret tool %s", toolName)
		}
		inputSchema = parsed
		if def.Source != "mcp" && def.Source != "plugin" {
			inputSchema = stripRedevenTargetFieldsFromFloretToolSchema(toolName, parsed)
		}
	}
	effects := floretToolEffects(def)
	readOnly := !def.Mutating && !floretToolOpenWorld(def) && toolName != "terminal_exec" && toolName != "subagent_report" && toolName != "worker_agent_report" && !(toolName == projectRoute && slices.Contains(effects, fltools.EffectWrite))
	permissionType := authorizationSnapshot.PermissionType
	if permissionType == "" {
		return fltools.Definition{}, fmt.Errorf("permission snapshot for Floret tool %s is missing permission type", toolName)
	}
	permission := floretToolPermission(permissionType, def)
	annotations := map[string]any{
		"source":    strings.TrimSpace(def.Source),
		"namespace": strings.TrimSpace(def.Namespace),
	}
	if toolName == "terminal_read" || toolName == floetermObserveScreen {
		annotations[fltools.AnnotationRepeatPolicy] = fltools.RepeatPolicyPolling
	}
	return fltools.Definition{
		Name:        toolName,
		Title:       firstNonEmptyString(def.Presentation.CallLabelFallback, toolName),
		Description: strings.TrimSpace(def.Description),
		InputSchema: inputSchema,
		Effects:     effects,
		ReadOnly:    readOnly,
		Destructive: def.Mutating,
		OpenWorld:   floretToolOpenWorld(def),
		Permission:  permission,
		PermissionFor: func(req fltools.PermissionRequest) (fltools.PermissionSpec, error) {
			args, _ := req.Args.(map[string]any)
			if toolName == projectRoute && !admitsProjectIntent(inputSchema, args) {
				return fltools.PermissionSpec{Mode: fltools.PermissionDeny}, ErrProjectThreadScope
			}
			return floretPermissionForInvocation(permissionType, def, cloneAnyMap(args)), nil
		},
		Activity: func(inv fltools.Invocation[any]) (*fltools.ActivityPresentation, error) {
			args, _ := inv.Args.(map[string]any)
			if toolName == "terminal_exec" {
				args = normalizeTerminalExecArgs(args)
			}
			activity := floretActivityForToolCall(toolName, args)
			if (def.Source == "mcp" || def.Source == "plugin") && activity != nil {
				activity.Label = activityPresentationLabel(def.Presentation.CallLabelFallback)
			}
			return activity, nil
		},
		InvalidActivity: func(inv fltools.Invocation[map[string]any]) (*fltools.ActivityPresentation, error) {
			args := cloneAnyMap(inv.Args)
			if toolName == "terminal_exec" {
				args = normalizeTerminalExecArgs(args)
			}
			activity := floretActivityForToolCall(toolName, args)
			if (def.Source == "mcp" || def.Source == "plugin") && activity != nil {
				activity.Label = activityPresentationLabel(def.Presentation.CallLabelFallback)
			}
			return activity, nil
		},
		Annotations: annotations,
	}, nil
}

func floretToolPermission(permissionType FlowerPermissionType, def ToolDef) fltools.PermissionSpec {
	name := strings.TrimSpace(def.Name)
	resourceKinds := floretToolResourceKinds(name)
	mode := floretPermissionMode(permissionDecisionForTool(permissionType, def))
	if floretToolOpenWorld(def) && mode == fltools.PermissionAllow {
		mode = fltools.PermissionAsk
	}
	return fltools.PermissionSpec{Mode: mode, ResourceKinds: resourceKinds}
}

func floretPermissionForInvocation(permissionType FlowerPermissionType, def ToolDef, args map[string]any) fltools.PermissionSpec {
	toolName := strings.TrimSpace(def.Name)
	resourceKinds := floretToolResourceKinds(toolName)
	decision := permissionDecisionForTool(permissionType, def)
	if toolName == "terminal_exec" && hasAccessRequest(args) && permissionType != FlowerPermissionAutoApproval {
		decision = ApprovalDecisionDeny
	}
	if decision == ApprovalDecisionAllow && permissionType == FlowerPermissionAutoApproval && toolName == "terminal_exec" {
		if grants, host := terminalAccess(args); host || len(grants) > 0 {
			decision = ApprovalDecisionAsk
		}
	}
	return fltools.PermissionSpec{Mode: floretPermissionMode(decision), ResourceKinds: resourceKinds}
}

func floretPermissionMode(decision ApprovalDecisionKind) fltools.PermissionMode {
	switch decision {
	case ApprovalDecisionAllow:
		return fltools.PermissionAllow
	case ApprovalDecisionAsk:
		return fltools.PermissionAsk
	default:
		return fltools.PermissionDeny
	}
}

func floretToolResourceKinds(toolName string) []string {
	switch strings.TrimSpace(toolName) {
	case "docs_find", "docs_read", "docs_create", "sheets_create", "docs_propose":
		return []string{"document"}
	case "extension_query", "extension_change":
		return []string{"environment", "extension_request"}
	case floetermCreateSession:
		return []string{"working_directory"}
	case floetermSendInput:
		return []string{"terminal_session", "command"}
	case floetermObserveScreen:
		return []string{"terminal_session"}
	case "terminal_exec":
		return []string{"command"}
	case "parent_file_copy", "image_read", "file_read", "file_read_many", "file_search", "path_find", "file_write", "file_present", "file_apply_patch":
		return []string{"file"}
	case "attachment_read", "attachment_materialize":
		return []string{"attachment"}
	case "web_search_pages":
		return []string{"web_query"}
	case "okf_get_index", "okf_search", "okf_open":
		return []string{"knowledge_query"}
	case "skill_use":
		return []string{"skill"}
	case "subagent_manage":
		return []string{"subagent", "subagent_thread"}
	case "worker_agent_delegate", "worker_agent_manage", "worker_agent_report":
		return []string{"worker_agent"}
	default:
		return nil
	}
}

func floretToolOpenWorld(def ToolDef) bool {
	if def.Source == "mcp" {
		return true
	}
	switch strings.TrimSpace(def.Name) {
	case floetermCreateSession, floetermSendInput, "terminal_exec", "terminal_write", "terminal_terminate", "web_search_pages", "extension_change", "worker_agent_delegate":
		return true
	default:
		return false
	}
}

func (r *run) fileSearchResources(raw string) ([]fltools.ResourceRef, error) {
	var input struct {
		Paths []string `json:"paths"`
	}
	if err := json.Unmarshal([]byte(raw), &input); err != nil {
		return nil, errInvalidToolPath
	}
	scope, err := r.runPathScope()
	if err != nil {
		return nil, mapToolCwdError(err)
	}
	roots, err := scope.searchRoots(context.Background(), input.Paths)
	if err != nil {
		return nil, err
	}
	refs := make([]fltools.ResourceRef, 0, len(roots))
	for _, root := range roots {
		refs = append(refs, fltools.ResourceRef{Kind: "file", Value: root})
	}
	return refs, nil
}

func floretToolResources(inv fltools.Invocation[map[string]any]) ([]fltools.ResourceRef, error) {
	args := cloneAnyMap(inv.Args)
	switch strings.TrimSpace(inv.Name) {
	case "docs_find":
		return []fltools.ResourceRef{{Kind: "document", Value: "Docs"}}, nil
	case "docs_read":
		return []fltools.ResourceRef{{Kind: "document", Value: anyToString(args["document_id"])}}, nil
	case "docs_create", "sheets_create":
		return []fltools.ResourceRef{{Kind: "document", Value: anyToString(args["title"])}}, nil
	case "attachment_read", "attachment_materialize":
		if locator := strings.TrimSpace(anyToString(args["locator"])); locator != "" {
			return []fltools.ResourceRef{{Kind: "attachment", Value: locator}}, nil
		}
	case floetermCreateSession:
		return []fltools.ResourceRef{{Kind: "working_directory", Value: firstNonEmptyString(anyToString(args["cwd"]), ".")}}, nil
	case floetermSendInput, floetermObserveScreen:
		refs := []fltools.ResourceRef{{Kind: "terminal_session", Value: anyToString(args["terminal_ref"])}}
		if inv.Name == floetermSendInput {
			if _, _, err := sharedIntent(args); err != nil {
				return nil, err
			}
			refs = append(refs, fltools.ResourceRef{Kind: "command", Value: sharedInputDisplay(args)})
		}
		return refs, nil
	case "terminal_exec":
		out := []fltools.ResourceRef{}
		if command := strings.TrimSpace(anyToString(args["command"])); command != "" {
			out = append(out, fltools.ResourceRef{Kind: "command", Value: command})
		}
		if cwd := strings.TrimSpace(firstNonEmptyString(anyToString(args["cwd"]), anyToString(args["workdir"]))); cwd != "" {
			out = append(out, fltools.ResourceRef{Kind: "working_directory", Value: cwd})
		}
		if len(out) > 0 {
			return out, nil
		}
	case "terminal_read", "terminal_write", "terminal_terminate":
		if processID := strings.TrimSpace(anyToString(args["process_id"])); processID != "" {
			return []fltools.ResourceRef{{Kind: "terminal_process", Value: processID}}, nil
		}
	case "parent_file_copy", "image_read", "file_read", "file_write", "file_present":
		if path := strings.TrimSpace(anyToString(args["file_path"])); path != "" {
			return []fltools.ResourceRef{{Kind: "file", Value: path}}, nil
		}
		if path := strings.TrimSpace(anyToString(args["path"])); path != "" {
			return []fltools.ResourceRef{{Kind: "file", Value: path}}, nil
		}
	case "file_read_many":
		paths := extractStringSlice(args["paths"])
		out := make([]fltools.ResourceRef, 0, len(paths))
		for _, path := range paths {
			if path = strings.TrimSpace(path); path != "" {
				out = append(out, fltools.ResourceRef{Kind: "file", Value: path})
			}
		}
		if len(out) > 0 {
			return out, nil
		}
	case "path_find":
		if root := strings.TrimSpace(anyToString(args["root"])); root != "" {
			return []fltools.ResourceRef{{Kind: "file", Value: root}}, nil
		}
	case "file_apply_patch":
		if patch := strings.TrimSpace(anyToString(args["input"])); patch != "" {
			files := resourceRefsFromPatch(patch)
			if len(files) > 0 {
				return files, nil
			}
		}
	case "web_search_pages":
		if query := strings.TrimSpace(anyToString(args["query"])); query != "" {
			return []fltools.ResourceRef{{Kind: "web_query", Value: query}}, nil
		}
	case "okf_get_index":
		if section := strings.TrimSpace(anyToString(args["section"])); section != "" {
			return []fltools.ResourceRef{{Kind: "knowledge_query", Value: section}}, nil
		}
	case "okf_search":
		if query := strings.TrimSpace(anyToString(args["query"])); query != "" {
			return []fltools.ResourceRef{{Kind: "knowledge_query", Value: query}}, nil
		}
	case "okf_open":
		if conceptID := strings.TrimSpace(anyToString(args["concept_id"])); conceptID != "" {
			return []fltools.ResourceRef{{Kind: "knowledge_query", Value: conceptID}}, nil
		}
		if path := strings.TrimSpace(anyToString(args["path"])); path != "" {
			return []fltools.ResourceRef{{Kind: "knowledge_query", Value: path}}, nil
		}
	case "skill_use":
		if name := strings.TrimSpace(anyToString(args["name"])); name != "" {
			return []fltools.ResourceRef{{Kind: "skill", Value: name}}, nil
		}
	case "subagent_manage":
		if action := strings.TrimSpace(anyToString(args["action"])); action != "" {
			out := []fltools.ResourceRef{{Kind: "subagent", Value: action}}
			if action == subagentActionStatus {
				for _, id := range collectInspectTargets(args) {
					out = append(out, fltools.ResourceRef{Kind: "subagent_thread", Value: id})
				}
			} else if action == subagentActionWait || action == subagentActionAwait {
				for _, id := range normalizeSubagentThreadIDs(args["ids"]) {
					out = append(out, fltools.ResourceRef{Kind: "subagent_thread", Value: id})
				}
			} else if target := strings.TrimSpace(anyToString(args["target"])); target != "" {
				out = append(out, fltools.ResourceRef{Kind: "subagent_thread", Value: target})
			}
			return out, nil
		}
	case "worker_agent_delegate":
		if workerID := strings.TrimSpace(anyToString(args["worker_agent_id"])); workerID != "" {
			return []fltools.ResourceRef{{Kind: "worker_agent", Value: workerID}}, nil
		}
	case "worker_agent_manage", "worker_agent_report":
		if workID := strings.TrimSpace(anyToString(args["work_id"])); workID != "" {
			return []fltools.ResourceRef{{Kind: "worker_agent", Value: workID}}, nil
		}
	}
	return nil, nil
}

func resourceRefsFromPatch(patch string) []fltools.ResourceRef {
	parsed, err := parsePatchText(patch)
	if err == nil {
		return resourceRefsFromPatchFiles(parsed.files)
	}
	seen := map[string]struct{}{}
	out := make([]fltools.ResourceRef, 0, 4)
	for _, line := range strings.Split(patch, "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "--- ") || strings.HasPrefix(line, "+++ ") {
			path := strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(line, "--- "), "+++ "))
			if path == "" || path == "/dev/null" {
				continue
			}
			path = strings.TrimPrefix(path, "a/")
			path = strings.TrimPrefix(path, "b/")
			if _, ok := seen[path]; ok {
				continue
			}
			seen[path] = struct{}{}
			out = append(out, fltools.ResourceRef{Kind: "file", Value: path})
		}
	}
	return out
}

func resourceRefsFromPatchFiles(files []unifiedDiffFile) []fltools.ResourceRef {
	seen := map[string]struct{}{}
	out := make([]fltools.ResourceRef, 0, len(files))
	for _, file := range files {
		for _, path := range []string{strings.TrimSpace(file.oldPath), strings.TrimSpace(file.newPath)} {
			if path == "" || path == "/dev/null" {
				continue
			}
			if _, ok := seen[path]; ok {
				continue
			}
			seen[path] = struct{}{}
			out = append(out, fltools.ResourceRef{Kind: "file", Value: path})
		}
	}
	return out
}

func stripRedevenTargetFieldsFromFloretToolSchema(_ string, inputSchema map[string]any) map[string]any {
	if inputSchema == nil {
		return inputSchema
	}
	if properties, ok := inputSchema["properties"].(map[string]any); ok {
		delete(properties, "target_id")
		delete(properties, "targetId")
	}
	required, ok := inputSchema["required"].([]any)
	if !ok || len(required) == 0 {
		return inputSchema
	}
	nextRequired := make([]any, 0, len(required))
	for _, item := range required {
		name := strings.TrimSpace(anyToString(item))
		if name == "target_id" || name == "targetId" {
			continue
		}
		nextRequired = append(nextRequired, item)
	}
	inputSchema["required"] = nextRequired
	return inputSchema
}

func floretToolEffects(def ToolDef) []fltools.Effect {
	if def.Source == "plugin" {
		if def.Mutating {
			return []fltools.Effect{fltools.EffectWrite}
		}
		return []fltools.Effect{fltools.EffectRead}
	}
	if def.Source == "mcp" {
		if def.HasCapability(ToolCapabilityShell) {
			return []fltools.Effect{fltools.EffectShell, fltools.EffectWrite}
		}
		return []fltools.Effect{fltools.EffectNetwork, fltools.EffectWrite}
	}
	name := strings.TrimSpace(def.Name)
	switch name {
	case "worker_agent_delegate":
		return []fltools.Effect{fltools.EffectWrite, fltools.EffectNetwork, fltools.EffectShell}
	case projectRoute:
		if !def.Mutating {
			var schema map[string]any
			if json.Unmarshal(def.InputSchema, &schema) == nil && !admitsProjectIntent(schema, map[string]any{"review_result": map[string]any{}}) {
				return []fltools.Effect{fltools.EffectRead}
			}
			return []fltools.Effect{fltools.EffectRead, fltools.EffectWrite}
		}
		return []fltools.Effect{fltools.EffectWrite, fltools.EffectNetwork, fltools.EffectShell}
	case "project_assign":
		return []fltools.Effect{fltools.EffectWrite, fltools.EffectNetwork, fltools.EffectShell}
	case "docs_create", "sheets_create", "docs_propose", "worker_agent_manage", "worker_agent_report", "project_automation_create", "project_manage", "environment_projects":
		return []fltools.Effect{fltools.EffectWrite}
	case "computer_select_target", "computer_exec", "computer_click", "computer_double_click", "computer_type_text", "computer_press_key", "computer_scroll", "computer_drag", "browser_navigate", "browser_go_back", "browser_reload":
		return []fltools.Effect{fltools.EffectWrite}
	case floetermCreateSession, floetermSendInput, "terminal_exec", "terminal_write", "terminal_terminate":
		return []fltools.Effect{fltools.EffectShell}
	case "tessiven_inspect_resource", "tessiven_list_runtimes", "tessiven_inspect_runtime":
		return []fltools.Effect{fltools.EffectRead, fltools.EffectNetwork}
	case "tessiven_manage_instance", "tessiven_manage_runtime":
		return []fltools.Effect{fltools.EffectWrite, fltools.EffectNetwork}
	case "app_author_build":
		return []fltools.Effect{fltools.EffectShell, fltools.EffectWrite}
	case "extension_change":
		return []fltools.Effect{fltools.EffectWrite, fltools.EffectNetwork, fltools.EffectShell}
	case "automation_edit_definition", "automation_save_definition", "automation_contribute", "automation_submit_result", "app_author_initialize", "app_author_capture", "app_author_rename", "tessiven_save_canvas", "tessiven_edit_canvas":
		return []fltools.Effect{fltools.EffectWrite}
	case "web_search_pages":
		return []fltools.Effect{fltools.EffectNetwork}
	case "subagent_report", "file_write", "file_apply_patch", "attachment_materialize", "parent_file_copy":
		return []fltools.Effect{fltools.EffectWrite}
	default:
		return []fltools.Effect{fltools.EffectRead}
	}
}

func floretToolResultFromFlower(r *run, result ToolResult) (fltools.Result, error) {
	if r != nil && len(result.ruleDelivery) > 0 {
		r.ruleScope.budgetDelivery(result.ruleDelivery)
	}
	encoded, err := encodeModelToolResult(result)
	if err != nil {
		return fltools.Result{}, err
	}
	result, structured, text := encoded.result, encoded.structured, encoded.text
	if result.Pending != nil {
		return fltools.Result{CallID: strings.TrimSpace(result.ToolID), Name: strings.TrimSpace(result.ToolName), Text: string(text), Structured: structured,
			Activity: pendingToolActivityFromFlower(result, structured), Pending: &fltools.PendingToolResult{Handle: strings.TrimSpace(result.Pending.Handle), State: fltools.PendingToolResultRunning, Summary: strings.TrimSpace(result.Pending.Summary), Instruction: strings.TrimSpace(result.Pending.Instruction), Metadata: cloneStringMap(result.Pending.Metadata)}}, nil
	}
	status := result.Status
	metadata := map[string]any(nil)
	dispatchErr := result.dispatchErr
	isError := status != toolResultStatusSuccess
	if status == toolResultStatusAborted {
		if !result.cancellationConfirmed && dispatchErr == nil {
			dispatchErr = context.Canceled
		}
		isError = false
	}
	if token := floretToolResultProgressToken(result, structured); token != "" {
		if metadata == nil {
			metadata = map[string]any{}
		}
		metadata[fltools.ResultMetadataProgressToken] = token
	}
	activity, err := floretActivityForToolResult(r, result)
	if err != nil {
		return fltools.Result{}, err
	}
	attachments, err := floretToolAttachments(result.Attachments)
	if err != nil {
		return fltools.Result{}, err
	}
	// The envelope is already valid JSON. Never slice it a second time.
	outputPolicy := &fltools.OutputPolicy{VisibleMaxBytes: len(text) + 1, VisibleMaxLines: strings.Count(string(text), "\n") + 1, Strategy: fltools.OutputHeadTail, PreserveFull: true}
	if name := strings.TrimSpace(result.ToolName); completeReportTool(name) || isComputerUseTool(name) || commandProcessTool(name) || sharedTerminalTool(name) {
		// Keep complete reports and bounded terminal output intact through savepoints and retry.
		// The normal provider request budget still applies to the full result.
		outputPolicy = &fltools.OutputPolicy{VisibleMaxBytes: len(text) + 1, VisibleMaxLines: strings.Count(string(text), "\n") + 1, Strategy: fltools.OutputHead, PreserveFull: true}
		if isComputerUseTool(name) {
			outputPolicy.ArchiveAboveBytes = computerResultArchiveBytes
		}
	}
	var boundedWait *fltools.BoundedWait
	if result.ToolName == floetermObserveScreen && status == toolResultStatusSuccess && dispatchErr == nil {
		data, _ := structured["data"].(map[string]any)
		if readBoolField(data, "wait_expired") {
			boundedWait = &fltools.BoundedWait{Timeout: time.Duration(readInt64Field(data, "wait_ms")) * time.Millisecond, TimedOut: true}
		}
	}
	if result.ToolName == "terminal_read" && status == toolResultStatusSuccess && dispatchErr == nil {
		data, _ := structured["data"].(map[string]any)
		if readBoolField(data, "wait_expired") && anyToString(data["status"]) == terminalProcessStatusRunning && readInt64Field(data, "wait_ms") > 0 {
			boundedWait = &fltools.BoundedWait{Timeout: time.Duration(readInt64Field(data, "wait_ms")) * time.Millisecond, TimedOut: true}
		}
	}
	var effectOutcome fltools.EffectOutcome
	if result.effectUncertain && dispatchErr == nil && status != toolResultStatusAborted {
		effectOutcome = fltools.EffectOutcomeUncertain
	}
	if result.ToolName == "subagent_manage" && !isError {
		// Engine control metadata comes from the executed result, never its
		// compact model-facing presentation.
		data, _ := result.Data.(map[string]any)
		if anyToString(data["action"]) == subagentActionWait {
			if readBoolField(data, "timed_out") && readInt64Field(data, "found_count") > 0 && readInt64Field(data, "missing_count") == 0 {
				boundedWait = &fltools.BoundedWait{Timeout: time.Duration(readInt64Field(data, "effective_timeout_ms")) * time.Millisecond, TimedOut: true}
			}
		}
	}
	observedHostWork := ""
	if (len(result.ruleDelivery) > 0 || len(result.rulePages) > 0) && r != nil {
		r.ruleScope.issuedDelivery(result.ToolID, text, result.ruleDelivery, result.rulePages)
	}
	if r != nil && r.threadRuntime != nil && (result.ToolName == "terminal_exec" || result.ToolName == "terminal_read" || result.ToolName == "terminal_terminate") {
		if data, ok := result.Data.(map[string]any); ok {
			status, _ := data["status"].(string)
			if status == terminalProcessStatusSuccess || status == terminalProcessStatusError || status == terminalProcessStatusCanceled {
				observedHostWork, _ = data["process_id"].(string)
			}
		}
	}
	return fltools.Result{
		FullOutput:       encoded.fullOutput,
		ObservedHostWork: observedHostWork,
		CallID:           strings.TrimSpace(result.ToolID),
		Name:             strings.TrimSpace(result.ToolName),
		Text:             string(text),
		Structured:       structured,
		Metadata:         metadata,
		Activity:         activity,
		Attachments:      attachments,
		IsError:          isError,
		DispatchErr:      dispatchErr,
		EffectOutcome:    effectOutcome,
		OutputPolicy:     outputPolicy,
		BoundedWait:      boundedWait,
	}, nil
}

func floretToolAttachments(items []ToolAttachment) ([]fltools.ArtifactRef, error) {
	if len(items) == 0 {
		return nil, nil
	}
	out := make([]fltools.ArtifactRef, 0, len(items))
	for _, item := range items {
		ref := strings.TrimSpace(item.ResourceRef)
		if !isToolMediaRef(ref) {
			_, digest, err := immutableUploadIdentityFromFloretResourceRef(ref)
			if err != nil || !strings.HasPrefix(item.MIMEType, "image/") || item.SHA256 != digest {
				return nil, errors.New("invalid typed image attachment resource")
			}
		}
		out = append(out, fltools.ArtifactRef{ID: ref, SafeLabel: strings.TrimSpace(item.Name), Kind: "image", MIME: strings.TrimSpace(item.MIMEType), SizeBytes: item.SizeBytes, SHA256: strings.TrimSpace(item.SHA256)})
	}
	return out, nil
}

func floretToolResultProgressToken(result ToolResult, structured map[string]any) string {
	if strings.TrimSpace(result.ToolName) != "terminal_read" || structured == nil {
		return ""
	}
	data, _ := structured["data"].(map[string]any)
	if data == nil {
		return ""
	}
	processID := strings.TrimSpace(anyToString(data["process_id"]))
	if processID == "" {
		return ""
	}
	lastSeq := readInt64Field(data, "last_seq")
	status := strings.TrimSpace(anyToString(data["status"]))
	endedAt := readInt64Field(data, "ended_at_ms")
	return fmt.Sprintf("%s:%d:%s:%d", processID, lastSeq, status, endedAt)
}

func pendingToolActivityFromFlower(result ToolResult, structured map[string]any) *fltools.ActivityPresentation {
	toolName := strings.TrimSpace(result.ToolName)
	label := activityPresentationLabel(anyToString(terminalActivityInput(result.activityInput)["description"]))
	if label == "" {
		label = activityPresentationLabel(anyToString(structured["command"]))
	}
	if label == "" {
		label = activityPresentationLabel(result.Summary)
	}
	if label == "" {
		label = firstNonEmptyString(toolName, "tool")
	}
	payload := cloneAnyMap(structured)
	payload["status"] = terminalProcessStatusRunning
	return contractSafeActivityPresentationForTool(toolName, &fltools.ActivityPresentation{
		Label:    label,
		Renderer: fltools.ActivityRendererTerminal,
		Chips: []fltools.ActivityChip{
			{Kind: "tool", Label: "shell", Tone: "neutral"},
		},
		Payload: activityPayloadForRenderer(fltools.ActivityRendererTerminal, payload),
	})
}

func floretActivityForToolCall(toolName string, args map[string]any) *fltools.ActivityPresentation {
	toolName = strings.TrimSpace(toolName)
	if toolName == "" {
		return nil
	}
	spec, hasSpec := aitools.PresentationSpec(toolName)
	renderer := activityRendererFromSpec(spec, hasSpec)
	if renderer == fltools.ActivityRendererTerminal {
		args = terminalActivityInput(args)
	}
	var patchTarget string
	if toolName == "file_apply_patch" {
		if parsed, err := parsePatchText(anyToString(args["input"])); err == nil {
			count, hunks, added, deleted, files := summarizePatchFiles(parsed.files)
			args = map[string]any{"files_changed": count, "hunks": hunks, "additions": added, "deletions": deleted}
			if len(files) > 0 {
				patchTarget = previewFileName(files[0].Path)
				if first := parsed.files[0].hunks; len(first) > 0 && first[0].hasRange && patchTarget != "" {
					line := first[0].newStart
					if line == 0 {
						line = first[0].oldStart
					}
					if line > 0 {
						patchTarget = fmt.Sprintf("%s:%d", patchTarget, line)
					}
				}
			}
		}
	}
	payload := activityPayloadFromFieldList(spec.CallPayloadFields, args)
	payload = activityPayloadWithSpecOperation(payload, spec, hasSpec)
	payload = activityPayloadWithHostDisplayFields(payload, args, spec, hasSpec)
	if toolName == "web_search_pages" {
		payload["operation"] = "search"
	}
	payload = publicActivityPayloadForTool(toolName, payload)
	payload, _ = boundedJSONMap(payload, 0)
	activity := &fltools.ActivityPresentation{
		Label:    activityCallLabel(toolName, spec, hasSpec, renderer, args, payload),
		Renderer: renderer,
		Payload:  activityPayloadForRenderer(renderer, payload),
	}
	if patchTarget != "" {
		activity.Label = activityPresentationLabel(patchTarget)
	}
	// A folded wait can resolve one selected child against the parent's visible
	// summaries without fetching the field-backed target list. Not authority.
	if op, ok := activity.Payload.(fltools.SubAgentOperationActivityPayload); ok && op.Action == fltools.SubAgentOperationWait && op.RequestedCount == 1 && len(op.Targets) == 1 {
		if id, err := identity.ParseThreadID(string(op.Targets[0].ThreadID)); err == nil {
			activity.TargetRefs = []fltools.ActivityTargetRef{{Kind: "subagent", ResourceRef: string(id), Label: string(id)}}
		}
	}
	if structured, ok := activity.Payload.(fltools.StructuredActivityPayload); ok {
		structured.Inputs = structuredToolInputs(toolName, args, spec)
		if toolName == "content_read" {
			applyContentReadIntent(activity, &structured, args, nil)
		}
		if toolName == "automation_read_definition" && args["view"] == "changes" {
			structured.Operation = "read_edit_receipt"
		}
		if toolName == "subagent_read_events" {
			structured.Operation = anyToString(args["action"])
		}
		activity.Payload = structured
	}
	if renderer == fltools.ActivityRendererTerminal {
		description := activityPresentationDescription(anyToString(args["description"]))
		if description != activity.Label {
			activity.Description = description
		}
		activity.Chips = []fltools.ActivityChip{{Kind: "tool", Label: "shell", Tone: "neutral"}}
	}
	return contractSafeActivityPresentation(activity)
}

func activityRendererFromSpec(spec aitools.ToolPresentationSpec, ok bool) fltools.ActivityRenderer {
	if !ok {
		return fltools.ActivityRendererStructured
	}
	switch renderer := fltools.ActivityRenderer(strings.TrimSpace(spec.Renderer)); renderer {
	case fltools.ActivityRendererStructured,
		fltools.ActivityRendererTerminal,
		fltools.ActivityRendererFile,
		fltools.ActivityRendererPatch,
		fltools.ActivityRendererWebSearch,
		fltools.ActivityRendererTodos,
		fltools.ActivityRendererQuestion,
		fltools.ActivityRendererCompletion,
		fltools.ActivityRendererSubAgent,
		fltools.ActivityRendererSubAgentOperation:
		return renderer
	default:
		return fltools.ActivityRendererStructured
	}
}

func activityPayloadWithHostDisplayFields(payload map[string]any, source map[string]any, spec aitools.ToolPresentationSpec, hasSpec bool) map[string]any {
	out := cloneAnyMap(payload)
	if !hasSpec || !activitySpecAllowsPayloadField(spec, "display_name") {
		return out
	}
	if strings.TrimSpace(anyToString(out["display_name"])) != "" {
		return out
	}
	filePath := firstNonEmptyString(anyToString(source["file_path"]), anyToString(source["new_path"]), anyToString(source["old_path"]))
	if displayName := displayNameForFilePath(filePath); displayName != "" {
		out["display_name"] = displayName
	}
	return out
}

func activityPayloadWithSpecOperation(payload map[string]any, spec aitools.ToolPresentationSpec, hasSpec bool) map[string]any {
	if !hasSpec || strings.TrimSpace(spec.Operation) == "" {
		return payload
	}
	return mapWithOperation(payload, strings.TrimSpace(spec.Operation))
}

func activityLabelFromFields(fields []string, records ...map[string]any) string {
	for _, field := range fields {
		field = strings.TrimSpace(field)
		if field == "" {
			continue
		}
		for _, record := range records {
			if record == nil {
				continue
			}
			if value := strings.TrimSpace(anyToString(record[field])); value != "" {
				return activityPresentationLabel(value)
			}
		}
	}
	return ""
}

func activityFallbackLabel(value string, fallback string) string {
	return activityPresentationLabel(firstNonEmptyString(value, fallback))
}

func activityCallLabelFallback(toolName string, spec aitools.ToolPresentationSpec, hasSpec bool) string {
	if hasSpec {
		if label := strings.TrimSpace(spec.CallLabelFallback); label != "" {
			return label
		}
	}
	return toolName
}

func activityResultLabelFallback(toolName string, spec aitools.ToolPresentationSpec, hasSpec bool) string {
	if hasSpec {
		if label := strings.TrimSpace(spec.ResultLabelFallback); label != "" {
			return label
		}
		if label := strings.TrimSpace(spec.CallLabelFallback); label != "" {
			return label
		}
	}
	return toolName
}

func activitySpecAllowsPayloadField(spec aitools.ToolPresentationSpec, key string) bool {
	key = strings.TrimSpace(key)
	if key == "" {
		return false
	}
	for _, field := range spec.CallPayloadFields {
		if strings.TrimSpace(field) == key {
			return true
		}
	}
	for _, field := range spec.ResultPayloadFields {
		if strings.TrimSpace(field) == key {
			return true
		}
	}
	return false
}

func activityPayloadFromFieldList(fields []string, source map[string]any) map[string]any {
	return activityPayloadFromFieldListWithRegistry(nil, fields, source)
}

func activityPayloadFromFieldListWithRegistry(r *run, fields []string, source map[string]any) map[string]any {
	out := map[string]any{}
	for _, field := range fields {
		field = strings.TrimSpace(field)
		if field == "" {
			continue
		}
		if value, ok := activityPayloadFieldValue(r, field, source); ok {
			out[field] = value
		}
	}
	return out
}

func activityPayloadFieldValue(r *run, field string, source map[string]any) (any, bool) {
	if source == nil {
		return nil, false
	}
	if value, ok := source[field]; ok {
		switch field {
		case "mutations":
			return activityMutationPayloads(r, toAnySlice(value)), true
		case "output":
			if text, ok := value.(string); ok && text != "" {
				return text, true
			}
		}
		if text, ok := value.(string); ok {
			if strings.TrimSpace(text) == "" {
				return nil, false
			}
			return strings.TrimSpace(text), true
		}
		return value, true
	}
	switch field {
	case "display_name":
		path := firstNonEmptyString(anyToString(source["file_path"]), anyToString(source["new_path"]), anyToString(source["old_path"]))
		if displayName := displayNameForFilePath(path); displayName != "" {
			return displayName, true
		}
	case "results_count":
		if count := len(toAnySlice(source["results"])); count > 0 {
			return count, true
		}
	case "section_count":
		if count := len(toAnySlice(source["sections"])); count > 0 {
			return count, true
		}
	case "match_count":
		if value, ok := source["match_count"]; ok {
			return value, true
		}
		if count := len(toAnySlice(source["matches"])); count > 0 {
			return count, true
		}
	case "total_matches":
		if value, ok := source["total_matches"]; ok {
			return value, true
		}
	case "link_count":
		if value, ok := source["link_count"]; ok {
			return value, true
		}
		if count := len(toAnySlice(source["links"])); count > 0 {
			return count, true
		}
	case "backlink_count":
		if value, ok := source["backlink_count"]; ok {
			return value, true
		}
		if count := len(toAnySlice(source["backlinks"])); count > 0 {
			return count, true
		}
	case "concept_title":
		if concept, ok := source["concept"].(map[string]any); ok {
			if title := strings.TrimSpace(anyToString(concept["title"])); title != "" {
				return title, true
			}
		}
	case "source_count":
		if count := len(toAnySlice(source["sources"])); count > 0 {
			return count, true
		}
	case "result_count":
		for _, key := range []string{"result_count", "total_concepts", "count"} {
			if value, ok := source[key]; ok {
				return value, true
			}
		}
	case "agent_count":
		if count := len(toAnySlice(source["agents"])); count > 0 {
			return count, true
		}
		if count := len(toAnySlice(source["items"])); count > 0 {
			return count, true
		}
	case "total", "pending", "in_progress", "completed", "cancelled":
		if value, ok := activityTodoCountValue(source, field); ok {
			return value, true
		}
	}
	return nil, false
}

func activityMutationPayloads(r *run, mutations []any) []any {
	out := make([]any, 0, len(mutations))
	for _, mutation := range mutations {
		record, ok := mutation.(map[string]any)
		if !ok || record == nil {
			continue
		}
		clean := activityPayloadFromFieldListWithRegistry(r, []string{
			"display_name",
			"change_type",
			"additions",
			"deletions",
			"unified_diff",
			"diff_unavailable_reason",
			"truncated",
		}, record)
		if len(clean) > 0 {
			out = append(out, clean)
		}
	}
	return out
}

func activityTodoCountValue(source map[string]any, field string) (any, bool) {
	if value, ok := source[field]; ok {
		return value, true
	}
	if summary, ok := source["summary"].(map[string]any); ok {
		if value, ok := summary[field]; ok {
			return value, true
		}
	}
	count := 0
	for _, item := range toAnySlice(source["todos"]) {
		record, _ := item.(map[string]any)
		if strings.TrimSpace(anyToString(record["status"])) == field {
			count++
		}
	}
	if count > 0 {
		return count, true
	}
	return nil, false
}

func activityCallLabel(toolName string, spec aitools.ToolPresentationSpec, hasSpec bool, renderer fltools.ActivityRenderer, args map[string]any, payload map[string]any) string {
	if isComputerUseTool(toolName) || toolName == "thread_query" || toolName == "thread_read" {
		return activityPresentationLabel(anyToString(args["description"]))
	}
	if renderer == fltools.ActivityRendererTerminal {
		return terminalActivityLabel(spec.Operation, args)
	}
	if label := activityLabelFromFields(spec.ActivityLabelFields, args, payload); label != "" {
		return label
	}
	fallback := activityCallLabelFallback(toolName, spec, hasSpec)
	return activityFallbackLabel(fallback, toolName)
}

func activityResultLabel(toolName string, spec aitools.ToolPresentationSpec, hasSpec bool, renderer fltools.ActivityRenderer, payload map[string]any) string {
	if isComputerUseTool(toolName) || toolName == "thread_query" || toolName == "thread_read" {
		return "" // Result metadata must never replace the invocation intent.
	}
	if renderer == fltools.ActivityRendererTerminal {
		if strings.TrimSpace(anyToString(payload["description"])) == "" {
			return ""
		}
		return terminalActivityLabel(spec.Operation, payload)
	}
	if label := activityLabelFromFields(spec.ActivityLabelFields, payload); label != "" {
		return label
	}
	if hasSpec && strings.TrimSpace(spec.ResultLabelFallback) == "" && strings.TrimSpace(spec.CallLabelFallback) == "" {
		return ""
	}
	fallback := activityResultLabelFallback(toolName, spec, hasSpec)
	return activityFallbackLabel(fallback, toolName)
}

func floretActivityForToolResult(r *run, result ToolResult) (*fltools.ActivityPresentation, error) {
	toolName := strings.TrimSpace(result.ToolName)
	status, err := validateToolResultStatus(result.Status)
	if err != nil {
		return nil, err
	}
	if result.Error != nil && status == toolResultStatusSuccess {
		return nil, fmt.Errorf("tool result status %q cannot carry an error", status)
	}
	if toolName == "" {
		return nil, nil
	}
	if result.Summary == ruleContextRequired && len(result.ruleDelivery) > 0 {
		return &fltools.ActivityPresentation{Label: "Project rules: no files changed", Renderer: fltools.ActivityRendererStructured, Payload: fltools.StructuredActivityPayload{Operation: "rule_context_required", RowsProvided: true}}, nil
	}
	spec, hasSpec := aitools.PresentationSpec(toolName)
	renderer := activityRendererFromSpec(spec, hasSpec)
	var rawPayload map[string]any
	dataTruncated := false
	if renderer == fltools.ActivityRendererSubAgentOperation {
		normalized, err := normalizeJSONCompatibleToolPayload(result.Data)
		if err != nil {
			return nil, err
		}
		rawPayload, _ = normalized.(map[string]any)
		rawPayload = cloneAnyMap(rawPayload)
	} else {
		rawPayload, dataTruncated = activityPayloadFromResultDataForTool(toolName, result.Data)
	}
	if renderer == fltools.ActivityRendererSubAgentOperation {
		rawPayload = subAgentOperationResultActivitySource(result.activityInput, rawPayload)
	}
	if renderer == fltools.ActivityRendererTerminal {
		rawPayload["description"] = terminalActivityInput(result.activityInput)["description"]
		if r != nil {
			if proc, err := r.terminalProcessForTool(firstNonEmptyString(anyToString(rawPayload["process_id"]), anyToString(result.activityInput["process_id"]))); err == nil {
				snapshot := proc.Snapshot()
				if strings.TrimSpace(anyToString(rawPayload["command"])) == "" {
					rawPayload["command"] = snapshot.Command
				}
				if strings.TrimSpace(anyToString(rawPayload["description"])) == "" {
					rawPayload["description"] = snapshot.Description
				}
			}
		}
	}
	payload := activityPayloadFromFieldListWithRegistry(r, spec.ResultPayloadFields, rawPayload)
	payload = activityPayloadWithSpecOperation(payload, spec, hasSpec)
	if status != "" {
		payload["status"] = status
	}
	if result.Truncated || readBoolField(rawPayload, "truncated") || readBoolField(payload, "truncated") || (!isOKFToolName(toolName) && dataTruncated) {
		payload["truncated"] = true
	}
	if result.ContentRef != "" {
		payload["content_ref"] = strings.TrimSpace(result.ContentRef)
	}
	if result.Error != nil {
		diagnostic := toolErrorPayload(result.Error)
		// ActivityError carries only a message and a diagnostic identifier. Keep
		// the model-facing error class and project the specific cause for localization.
		if (toolName == "image_read" && result.Error.Code == aitools.ErrorCodeInvalidArguments) ||
			(toolName == "file_present" && result.Error.Code == aitools.ErrorCodeInvalidPath) {
			if reason, ok := result.Error.Meta["reason"].(string); ok && reason != "" {
				diagnostic["code"] = reason
			}
		}
		payload["error"] = diagnostic
	} else if status != toolResultStatusSuccess {
		if message := firstActionableToolActivityText(result.Details, result.Summary); message != "" {
			payload["error"] = map[string]any{"message": message}
		}
	}
	if rows := structuredActivityRowsForTool(toolName, payload); len(rows) > 0 {
		payload["rows"] = rows
	}
	if toolName == "web_search_pages" {
		payload["operation"] = "search"
	}
	payload = publicActivityPayloadForTool(toolName, payload)
	payload, payloadTruncated := boundedJSONMapForTool(toolName, payload, 0)
	if payloadTruncated && !isOKFToolName(toolName) {
		payload["truncated"] = true
	}
	activity := &fltools.ActivityPresentation{
		Label:      activityResultLabel(toolName, spec, hasSpec, renderer, payload),
		Renderer:   renderer,
		Chips:      activityChipsFromSpec(spec, payload),
		TargetRefs: nil,
		Payload:    activityPayloadForRenderer(renderer, payload),
	}
	if operation, ok := activity.Payload.(fltools.SubAgentOperationActivityPayload); ok && len(operation.Targets) > 200 {
		// Bound only the display list. Counts and model-visible outcomes stay complete.
		operation.Targets = operation.Targets[:200]
		activity.Payload = operation
		activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "truncated", Label: "truncated", Value: "true"})
	}
	if structured, ok := activity.Payload.(fltools.StructuredActivityPayload); ok {
		if toolName == "thread_query" || toolName == "thread_read" {
			activity.Label = activityPresentationLabel(anyToString(result.activityInput["description"]))
		}
		if toolName == "content_read" {
			applyContentReadIntent(activity, &structured, result.activityInput, r)
		}
		structured.Inputs = structuredToolInputs(toolName, result.activityInput, spec)
		if toolName == "automation_read_definition" {
			if result.activityInput["view"] == "changes" {
				structured.Operation = "read_edit_receipt"
			}
			if status == toolResultStatusError && result.Error != nil {
				if cause, ok := result.Error.Meta["validation_error_code"].(string); ok && strings.HasPrefix(cause, "automation.read.") {
					activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "read_validation", Label: "cause", Value: cause})
				}
			}
		}
		if toolName == "subagent_read_events" {
			structured.Operation = anyToString(result.activityInput["action"])
			activity.Label = structured.Operation
		}
		structured.Rows = structuredToolResults(toolName, result.Data, structured.Rows)
		structured.RowsProvided = true
		activity.Payload = structured
	}
	if status == toolResultStatusSuccess && (r == nil || !r.shouldRouteTargetTool(toolName)) {
		if sharedTerminalTool(toolName) {
			if ref := anyToString(rawPayload["terminal_ref"]); ref != "" {
				activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "shared_terminal", ResourceRef: ref, Label: "Terminal"})
			}
		}
		applyFileActivityTargets(activity, toolName, result.Data)
		applyParentEventActivity(activity, toolName, result.Data)
	}
	if status == toolResultStatusError && toolName == "file_apply_patch" && result.effectUncertain && (r == nil || !r.shouldRouteTargetTool(toolName)) {
		// Partial patch data contains only confirmed edits. Navigation facts do
		// not imply completion or grant permission to read the affected files.
		applyFileActivityTargets(activity, toolName, result.Data)
	}
	if isComputerUseTool(toolName) {
		activity.Label = activityPresentationLabel(anyToString(result.activityInput["description"]))
		activity.Chips = nil
		if status != toolResultStatusSuccess {
			if phase := computerActivityFailurePhase(rawPayload); phase != "" {
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_failure_phase", Label: "phase", Value: phase})
			}
		}
		if status == toolResultStatusError && (rawPayload["budget_exhausted"] == "time" || rawPayload["budget_exhausted"] == "operations" || rawPayload["budget_exhausted"] == "output") {
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_budget", Label: "budget", Value: anyToString(rawPayload["budget_exhausted"])})
		}
		if status == toolResultStatusError && result.Error != nil && result.Error.Code == aitools.ErrorCodeTargetObservationUnavailable {
			// Keep the category in bounded history summaries as well as detail.
			// This is presentation evidence, never retry or success authority.
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_observation", Label: "observation", Value: "unavailable"})
		} else if rawPayload["observation_status"] == "not_observed" && len(toAnySlice(rawPayload["completed_reads"])) == 0 {
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_observation", Label: "observation", Value: "not_observed"})
		}
		if len(toAnySlice(rawPayload["completed_reads"])) > 0 {
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_read", Label: "read", Value: "completed"})
		}
		if rawPayload["context_reset"] == true {
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_context", Label: "context", Value: "reset"})
		}
		if status == toolResultStatusError && result.Error != nil && slices.Contains([]aitools.ErrorCode{aitools.ErrorCodeElementNotFound, aitools.ErrorCodeAmbiguousElement, aitools.ErrorCodeTargetCapabilityUnavailable}, result.Error.Code) {
			if action := anyToString(rawPayload["failed_action"]); computerOperationReturnsInvalidation(map[string]any{"action": action}) {
				// Summaries omit payload errors. Only typed content lookup failures
				// carry this marker, never guest faults or observation unavailability.
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_failed_read", Label: "read", Value: action})
			}
		}
		if index, ok := rawPayload["failed_operation_index"]; ok {
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_failed_operation", Label: "operation", Value: fmt.Sprint(index)})
		}
		if status != toolResultStatusSuccess && len(toAnySlice(rawPayload["completed_actions"])) > 0 {
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "partial_execution", Label: "partial", Value: "true"})
		}
		if targetID := strings.TrimSpace(anyToString(rawPayload["target_id"])); targetID != "" {
			activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_target", ResourceRef: targetID, Label: firstNonEmptyString(anyToString(rawPayload["target_name"]), targetID)})
		}
		if kind := anyToString(rawPayload["target_kind"]); kind == "browser.connected" || kind == "browser.managed" {
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "browser_source", Label: "Browser", Value: kind})
		}
		if status == toolResultStatusSuccess {
			if toolName == "computer_list_targets" {
				value := "targets"
				if len(toAnySlice(rawPayload["candidates"])) == 0 {
					value = "no_targets"
				}
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_result", Label: "result", Value: value})
			}
			if rawPayload["selected"] == true {
				if kind := anyToString(rawPayload["target_kind"]); toolName == "computer_select_target" && (kind == "browser.connected" || kind == "browser.managed") {
					activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_browser_ready", ResourceRef: "selected", Label: "Browser selected"})
				}
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_result", Label: "result", Value: "selected"})
			}
			if computerActivityBlankPage(rawPayload) {
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_result", Label: "result", Value: "empty_page"})
			}
		}
		if mode := anyToString(rawPayload["execution_mode"]); mode == "foreground" || mode == "background" {
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "execution_mode", Label: "mode", Value: mode})
		}
		if status == toolResultStatusError && rawPayload["browser_source"] == "managed" && rawPayload["failure_stage"] != nil {
			activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_browser_source", ResourceRef: "managed", Label: "Built-in browser"})
			activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "browser_diagnostic", Label: "Built-in browser", Value: "initialization_failed", Tone: "warning"})
		}
		if rawPayload["browser_installation_required"] == true || rawPayload["connection_required"] == true || rawPayload["desktop_setup_required"] == true || rawPayload["safety"] != nil {
			if rawPayload["browser_installation_required"] == true {
				activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_browser_install", ResourceRef: "managed", Label: "Built-in browser"})
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_assistance", Label: "Required step", Value: "installation", Tone: "info"})
			} else if status == toolResultStatusError && result.Error != nil && result.Error.Code == aitools.ErrorCodeTargetSetupRequired && !result.effectUncertain && rawPayload["desktop_setup_required"] == true && rawPayload["action_executed"] == false && rawPayload["target_kind"] == "xvfb.desktop" && anyToString(rawPayload["target_id"]) == "xvfb-main" {
				activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_desktop_setup", ResourceRef: "xvfb-main", Label: "Private desktop"})
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_assistance", Label: "Required step", Value: "desktop_setup", Tone: "warning"})
			} else if rawPayload["connection_required"] == true && rawPayload["browser_source"] == "system" {
				activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_browser_source", ResourceRef: "system", Label: "System browser"})
				activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_assistance", Label: "Required step", Value: "connection", Tone: "warning"})
			} else {

				// These refs are display facts from the completed tool. Only an
				// authenticated user command can turn them into product grants.
				var safety InteractionSafetyDecision
				body, _ := json.Marshal(rawPayload["safety"])
				if json.Unmarshal(body, &safety) == nil && safety.Level == "takeover" && computerAssistanceKind(safety) != "inspection" {
					activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_control", ResourceRef: strings.TrimSpace(anyToString(rawPayload["target_id"])), Label: firstNonEmptyString(anyToString(rawPayload["target_name"]), "Computer")})
					activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "computer_assistance", Label: "Required step", Value: computerAssistanceKind(safety), Tone: "warning"})
					if safety.RequiredOrigin != "" {
						activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_origin", ResourceRef: safety.RequiredOrigin, Label: safety.RequiredOrigin})
					}
					if safety.RequiredApp != "" {
						activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_app", ResourceRef: safety.RequiredApp, Label: safety.RequiredApp})
					}
					for _, reason := range safety.ReasonCodes {
						if reason == "foreground_permission" {
							activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_foreground", ResourceRef: "foreground", Label: "Temporary foreground access"})
							break
						}
					}
				}
			}
		}
		// Only typed executor attachments grant media authority. A ref appearing
		// in arbitrary result text or payload is not an attachment capability.
		for _, attachment := range result.Attachments {
			if attachment.MIMEType == "image/png" && computerFrameResourcePattern.MatchString(attachment.ResourceRef) {
				activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{
					Kind: "computer_frame", ResourceRef: attachment.ResourceRef,
					Label: firstNonEmptyString(anyToString(payload["target_name"]), anyToString(payload["target_id"]), "Computer"),
				})
			}
		}
	}
	if toolName == "image_read" || strings.HasPrefix(toolName, "mcp_") {
		for _, attachment := range result.Attachments {
			ref := attachment.ResourceRef
			if !imageSnapshotResourcePattern.MatchString(ref) && strings.HasPrefix(attachment.MIMEType, "image/") {
				descriptor := flruntime.MessageAttachment{ResourceRef: ref, Name: attachment.Name, MIMEType: attachment.MIMEType, SizeBytes: attachment.SizeBytes}
				locator, err := descriptor.Locator()
				if err != nil {
					return nil, err
				}
				ref = locator
			}
			if imageSnapshotResourcePattern.MatchString(ref) || canonicalMediaLocatorPattern.MatchString(ref) {
				activity.TargetRefs = append(activity.TargetRefs, fltools.ActivityTargetRef{Kind: "tool_image", ResourceRef: ref, Label: attachment.Name})
			}
		}
	}
	if renderer == fltools.ActivityRendererTerminal && (r == nil || !r.shouldRouteTargetTool(toolName)) {
		markNetworkObservation(activity, anyToString(rawPayload["network_error"]))
	}
	if result.effectUncertain {
		activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "effect_outcome", Label: "result", Value: "uncertain", Tone: "warning"})
	}
	return contractSafeActivityPresentationForTool(toolName, activity), nil
}

func subAgentOperationResultActivitySource(input, result map[string]any) map[string]any {
	out := cloneAnyMap(result)
	for _, key := range []string{"action", "task_name", "task_description", "target", "thread_id", "ids"} {
		if _, exists := out[key]; exists {
			continue
		}
		if value, exists := input[key]; exists {
			out[key] = value
		}
	}
	return out
}

func isNonInformativeToolActivityText(value string) bool {
	normalized := strings.Join(strings.Fields(strings.ToLower(strings.TrimSpace(value))), " ")
	switch normalized {
	case "",
		"tool execution completed",
		"tool completed",
		"execution completed",
		"completed",
		"success",
		"ok",
		"done",
		"tool execution failed",
		"tool failed",
		"tool error",
		"tool.timeout",
		"tool aborted",
		"tool.aborted",
		"permission_denied":
		return true
	default:
		return false
	}
}

func firstActionableToolActivityText(values ...string) string {
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" || isNonInformativeToolActivityText(value) {
			continue
		}
		return value
	}
	return ""
}

func publicActivityPayloadForTool(toolName string, payload map[string]any) map[string]any {
	if strings.TrimSpace(toolName) != "subagent_manage" || len(payload) == 0 {
		return payload
	}
	if sanitized, ok := sanitizeSubagentsActivityPayloadValue(payload); ok {
		return sanitized
	}
	return map[string]any{}
}

func activityPayloadFromResultDataForTool(toolName string, data any) (map[string]any, bool) {
	if isOKFToolName(toolName) {
		return activityPayloadFromResultDataWithDepth(data, okfActivityPayloadMaxDepth)
	}
	return activityPayloadFromResultData(data)
}

func activityPayloadFromResultData(data any) (map[string]any, bool) {
	return activityPayloadFromResultDataWithDepth(data, activityPayloadMaxDepth)
}

func activityPayloadFromResultDataWithDepth(data any, maxDepth int) (map[string]any, bool) {
	if data == nil {
		return map[string]any{}, false
	}
	if record, ok := data.(map[string]any); ok {
		return boundedJSONMapWithMaxDepth(record, 0, maxDepth)
	}
	raw, err := json.Marshal(data)
	if err != nil || len(raw) == 0 {
		value, truncated := boundedJSONValueWithMaxDepth(strings.TrimSpace(fmt.Sprint(data)), 1, maxDepth)
		return map[string]any{"value": value}, truncated
	}
	value, err := decodeToolJSON(raw)
	if err != nil {
		safeValue, truncated := boundedJSONValueWithMaxDepth(string(raw), 1, maxDepth)
		return map[string]any{"value": safeValue}, truncated
	}
	if out, ok := value.(map[string]any); ok {
		return boundedJSONMapWithMaxDepth(out, 0, maxDepth)
	}
	safeValue, truncated := boundedJSONValueWithMaxDepth(value, 1, maxDepth)
	return map[string]any{"value": safeValue}, truncated
}

func boundedJSONMap(in map[string]any, depth int) (map[string]any, bool) {
	return boundedJSONMapWithMaxDepth(in, depth, activityPayloadMaxDepth)
}

func boundedJSONMapForTool(toolName string, in map[string]any, depth int) (map[string]any, bool) {
	if isOKFToolName(toolName) {
		return boundedJSONMapWithMaxDepth(in, depth, okfActivityPayloadMaxDepth)
	}
	return boundedJSONMap(in, depth)
}

func boundedJSONMapWithMaxDepth(in map[string]any, depth int, maxDepth int) (map[string]any, bool) {
	out := make(map[string]any, len(in))
	truncated := false
	for key, value := range in {
		key = boundedJSONKey(key)
		if key == "" {
			truncated = true
			continue
		}
		if key == "error" {
			if errorPayload, ok := activityToolErrorRecordFromValue(value); ok {
				safeError, errorTruncated := boundedJSONMapWithMaxDepth(errorPayload, depth+1, maxDepth)
				out[key] = safeError
				truncated = truncated || errorTruncated
				continue
			}
		}
		safeValue, valueTruncated := boundedJSONValueWithMaxDepth(value, depth+1, maxDepth)
		out[key] = safeValue
		truncated = truncated || valueTruncated
	}
	return out, truncated
}

func boundedJSONValueWithMaxDepth(value any, depth int, maxDepth int) (any, bool) {
	if depth > maxDepth {
		text, truncated := contractSafeString(compactJSONForActivityPayload(value), activityPayloadStringLimit)
		return text, true || truncated
	}
	if errorPayload, ok := activityToolErrorPayloadFromValue(value); ok {
		safeError, truncated := boundedJSONMapWithMaxDepth(errorPayload, depth, maxDepth)
		return safeError, truncated
	}
	switch typed := value.(type) {
	case nil:
		return nil, false
	case string:
		return contractSafeString(typed, activityPayloadStringLimit)
	case json.Number:
		return typed, false
	case bool,
		int, int8, int16, int32, int64,
		uint, uint8, uint16, uint32, uint64:
		return typed, false
	case float32:
		if math.IsInf(float64(typed), 0) || math.IsNaN(float64(typed)) {
			return strings.TrimSpace(fmt.Sprint(typed)), true
		}
		return typed, false
	case float64:
		if math.IsInf(typed, 0) || math.IsNaN(typed) {
			return strings.TrimSpace(fmt.Sprint(typed)), true
		}
		return typed, false
	case map[string]any:
		if depth >= maxDepth {
			text, truncated := contractSafeString(compactJSONForActivityPayload(typed), activityPayloadStringLimit)
			return text, true || truncated
		}
		return boundedJSONMapWithMaxDepth(typed, depth, maxDepth)
	case []any:
		if depth >= maxDepth {
			text, truncated := contractSafeString(compactJSONForActivityPayload(typed), activityPayloadStringLimit)
			return text, true || truncated
		}
		out := make([]any, 0, len(typed))
		truncated := false
		for _, item := range typed {
			safeItem, itemTruncated := boundedJSONValueWithMaxDepth(item, depth+1, maxDepth)
			out = append(out, safeItem)
			truncated = truncated || itemTruncated
		}
		return out, truncated
	case []map[string]any:
		if depth >= maxDepth {
			text, truncated := contractSafeString(compactJSONForActivityPayload(typed), activityPayloadStringLimit)
			return text, true || truncated
		}
		out := make([]any, 0, len(typed))
		truncated := false
		for _, item := range typed {
			safeItem, itemTruncated := boundedJSONMapWithMaxDepth(item, depth+1, maxDepth)
			out = append(out, safeItem)
			truncated = truncated || itemTruncated
		}
		return out, truncated
	default:
		raw, err := json.Marshal(value)
		if err != nil || len(raw) == 0 {
			return boundedJSONValueWithMaxDepth(strings.TrimSpace(fmt.Sprint(value)), depth, maxDepth)
		}
		out, err := decodeToolJSON(raw)
		if err != nil {
			return boundedJSONValueWithMaxDepth(string(raw), depth, maxDepth)
		}
		return boundedJSONValueWithMaxDepth(out, depth, maxDepth)
	}
}

func contractSafeActivityPresentation(activity *fltools.ActivityPresentation) *fltools.ActivityPresentation {
	return contractSafeActivityPresentationForTool("", activity)
}

func contractSafeActivityPresentationForTool(toolName string, activity *fltools.ActivityPresentation) *fltools.ActivityPresentation {
	if activity == nil {
		return nil
	}
	activity.Label = activityPresentationLabel(activity.Label)
	activity.Description = activityPresentationDescription(activity.Description)
	return activity
}

func activityPayloadForRenderer(renderer fltools.ActivityRenderer, payload map[string]any) fltools.ActivityPayload {
	status := strings.TrimSpace(anyToString(payload["status"]))
	summary := firstNonEmptyString(anyToString(payload["summary"]), anyToString(payload["result"]))
	operation := strings.TrimSpace(anyToString(payload["operation"]))
	activityError := func() *fltools.ActivityError {
		record, ok := activityToolErrorRecordFromValue(payload["error"])
		if !ok {
			return nil
		}
		message := strings.TrimSpace(anyToString(record["message"]))
		if message == "" {
			return nil
		}
		return &fltools.ActivityError{Message: message, Code: strings.TrimSpace(anyToString(record["code"]))}
	}
	switch renderer {
	case fltools.ActivityRendererTerminal:
		value := fltools.TerminalActivityPayload{
			Operation: strings.TrimSpace(anyToString(payload["operation"])),
			Command:   strings.TrimSpace(anyToString(payload["command"])),
			Status:    status, ProcessID: strings.TrimSpace(anyToString(payload["process_id"])),
			InputBytes:   readInt64Field(payload, "input_bytes"),
			LatestOutput: anyToString(payload["latest_output"]), Output: anyToString(payload["output"]),
			Stdout: anyToString(payload["stdout"]), Stderr: anyToString(payload["stderr"]),
			DurationMS: readInt64Field(payload, "duration_ms"), FirstSeq: readInt64Field(payload, "first_seq"),
			LastSeq: readInt64Field(payload, "last_seq"), LatestSeq: readInt64Field(payload, "latest_seq"),
			HasMore: readBoolField(payload, "has_more"), TotalBytes: readInt64Field(payload, "total_bytes"),
			ExecutionLocation: strings.TrimSpace(anyToString(payload["execution_location"])),
			Truncated:         readBoolField(payload, "truncated"), TimedOut: readBoolField(payload, "timed_out"),
			PendingResult: strings.TrimSpace(anyToString(payload["pending_result"])),
			Terminated:    readBoolField(payload, "terminated"), Error: activityError(),
		}
		if exitCode, ok := activityIntValue(payload["exit_code"]); ok {
			value.ExitCode = &exitCode
		}
		return value
	case fltools.ActivityRendererFile:
		return fltools.FileActivityPayload{
			Path:                  firstNonEmptyString(anyToString(payload["path"]), anyToString(payload["file_path"])),
			Operation:             operation,
			Status:                status,
			Summary:               summary,
			SizeBytes:             readInt64Field(payload, "size_bytes"),
			DisplayName:           strings.TrimSpace(anyToString(payload["display_name"])),
			Content:               anyToString(payload["content"]),
			LineOffset:            readIntField(payload, "line_offset"),
			LineCount:             readIntField(payload, "line_count"),
			TotalLines:            readIntField(payload, "total_lines"),
			ChangeType:            strings.TrimSpace(anyToString(payload["change_type"])),
			Additions:             readIntField(payload, "additions"),
			Deletions:             readIntField(payload, "deletions"),
			UnifiedDiff:           anyToString(payload["unified_diff"]),
			DiffUnavailableReason: strings.TrimSpace(anyToString(payload["diff_unavailable_reason"])),
			Truncated:             readBoolField(payload, "truncated"),
			Error:                 activityError(),
		}
	case fltools.ActivityRendererPatch:
		mutations := make(fltools.FileMutationActivityPayloads, 0, len(toAnySlice(payload["mutations"])))
		for _, value := range toAnySlice(payload["mutations"]) {
			record, ok := value.(map[string]any)
			if !ok {
				continue
			}
			mutations = append(mutations, fileMutationActivityPayload(record))
		}
		var typedMutations *fltools.FileMutationActivityPayloads
		if len(mutations) > 0 {
			typedMutations = &mutations
		}
		return fltools.PatchActivityPayload{
			Status:           status,
			Summary:          summary,
			FilesChanged:     readIntField(payload, "files_changed"),
			Hunks:            readIntField(payload, "hunks"),
			Additions:        readIntField(payload, "additions"),
			Deletions:        readIntField(payload, "deletions"),
			InputFormat:      strings.TrimSpace(anyToString(payload["input_format"])),
			NormalizedFormat: strings.TrimSpace(anyToString(payload["normalized_format"])),
			Mutations:        typedMutations,
			Truncated:        readBoolField(payload, "truncated"),
			Error:            activityError(),
		}
	case fltools.ActivityRendererWebSearch:
		results := make([]fltools.WebSearchActivityResult, 0)
		source, provided := payload["results"]
		if !provided {
			source, provided = payload["sources"]
		}
		for _, item := range toAnySlice(source) {
			record, _ := item.(map[string]any)
			title, url := strings.TrimSpace(anyToString(record["title"])), strings.TrimSpace(anyToString(record["url"]))
			if title != "" || url != "" {
				results = append(results, fltools.WebSearchActivityResult{Title: title, URL: url, Snippet: strings.TrimSpace(anyToString(record["snippet"]))})
			}
		}
		return fltools.WebSearchActivityPayload{Operation: strings.TrimSpace(anyToString(payload["operation"])), Query: strings.TrimSpace(anyToString(payload["query"])), Status: status, Results: results, ResultsProvided: provided, Error: activityError()}
	case fltools.ActivityRendererTodos:
		items := make([]fltools.TodoActivityItem, 0)
		for _, item := range toAnySlice(payload["todos"]) {
			record, _ := item.(map[string]any)
			text := firstNonEmptyString(anyToString(record["text"]), anyToString(record["content"]))
			if text != "" {
				items = append(items, fltools.TodoActivityItem{Text: text, Status: strings.TrimSpace(anyToString(record["status"]))})
			}
		}
		return fltools.TodosActivityPayload{Operation: operation, Items: items}
	case fltools.ActivityRendererQuestion:
		questions := make([]fltools.QuestionActivityItem, 0)
		for _, item := range toAnySlice(payload["questions"]) {
			record, _ := item.(map[string]any)
			question := strings.TrimSpace(anyToString(record["question"]))
			if question == "" {
				continue
			}
			options := make([]fltools.QuestionActivityOption, 0)
			for _, rawOption := range toAnySlice(record["options"]) {
				option, _ := rawOption.(map[string]any)
				label := strings.TrimSpace(anyToString(option["label"]))
				if label != "" {
					options = append(options, fltools.QuestionActivityOption{Label: label, Description: strings.TrimSpace(anyToString(option["description"]))})
				}
			}
			questions = append(questions, fltools.QuestionActivityItem{ID: strings.TrimSpace(anyToString(record["id"])), Question: question, Options: options})
		}
		if len(questions) == 0 {
			if question := strings.TrimSpace(anyToString(payload["question"])); question != "" {
				questions = append(questions, fltools.QuestionActivityItem{ID: "question", Question: question})
			}
		}
		answers := make([]fltools.QuestionActivityAnswer, 0)
		for _, item := range toAnySlice(payload["answers"]) {
			record, _ := item.(map[string]any)
			questionID := strings.TrimSpace(anyToString(record["question_id"]))
			if questionID == "" {
				continue
			}
			redacted := readBoolField(record, "redacted")
			values := make([]string, 0)
			if !redacted {
				for _, rawValue := range toAnySlice(record["values"]) {
					if value := strings.TrimSpace(anyToString(rawValue)); value != "" {
						values = append(values, value)
					}
				}
			}
			if redacted || len(values) > 0 {
				answers = append(answers, fltools.QuestionActivityAnswer{QuestionID: questionID, Values: values, Redacted: redacted})
			}
		}
		return fltools.QuestionActivityPayload{
			PromptID:  strings.TrimSpace(anyToString(payload["prompt_id"])),
			Questions: questions,
			Answers:   answers,
		}
	case fltools.ActivityRendererCompletion:
		return fltools.CompletionActivityPayload{Status: status, Summary: summary}
	case fltools.ActivityRendererSubAgentOperation:
		return subAgentOperationActivityPayload(payload, status, activityError())
	case fltools.ActivityRendererSubAgent:
		record := payload
		if items := toAnySlice(payload["items"]); len(items) > 0 {
			if item, ok := items[0].(map[string]any); ok {
				record = item
			}
		}
		return fltools.SubAgentActivityPayload{
			ThreadID: identity.ThreadID(strings.TrimSpace(anyToString(record["thread_id"]))), Path: strings.TrimSpace(anyToString(record["path"])),
			TaskName: strings.TrimSpace(anyToString(record["task_name"])), TaskDescription: strings.TrimSpace(anyToString(record["task_description"])),
			Title: strings.TrimSpace(anyToString(record["title"])), HostProfileRef: strings.TrimSpace(anyToString(record["host_profile_ref"])),
			ForkMode: strings.TrimSpace(anyToString(record["fork_mode"])), Status: strings.TrimSpace(anyToString(record["status"])),
			LastMessage: strings.TrimSpace(anyToString(record["last_message_preview"])), WaitingPrompt: strings.TrimSpace(anyToString(record["waiting_prompt"])),
			QueuedInputs: readIntField(record, "queued_inputs"), ParentThreadID: identity.ThreadID(strings.TrimSpace(anyToString(record["parent_thread_id"]))),
			ParentTurnID: identity.TurnID(strings.TrimSpace(anyToString(record["parent_turn_id"]))), LatestTurnID: identity.TurnID(strings.TrimSpace(anyToString(record["latest_turn_id"]))),
			CreatedAtUnixMS: firstNonZeroInt64(readInt64Field(record, "created_at_unix_ms"), readInt64Field(record, "created_at_ms"), readInt64Field(record, "started_at_ms")),
			UpdatedAtUnixMS: firstNonZeroInt64(readInt64Field(record, "updated_at_unix_ms"), readInt64Field(record, "updated_at_ms")),
			Closed:          readBoolField(record, "closed"), CanSendInput: readBoolField(record, "can_send_input"), CanInterrupt: readBoolField(record, "can_interrupt"), CanClose: readBoolField(record, "can_close"),
		}
	default:
		return fltools.StructuredActivityPayload{
			Status: status, Operation: operation, DisplayName: strings.TrimSpace(anyToString(payload["display_name"])),
			Summary: summary, DurationMS: readInt64Field(payload, "duration_ms"), Error: activityError(),
			Rows: structuredActivityRowsFromValue(payload["rows"]),
		}
	}
}

func subAgentOperationActivityPayload(payload map[string]any, status string, activityError *fltools.ActivityError) fltools.SubAgentOperationActivityPayload {
	action := fltools.SubAgentOperationAction(strings.TrimSpace(anyToString(payload["action"])))
	if action == subagentActionAwait {
		action = fltools.SubAgentOperationWait
	}
	requestedIDs := subAgentOperationRequestedIDs(payload)
	targets := subAgentOperationTargets(payload, requestedIDs)
	requestedCount := readIntField(payload, "requested_count")
	if requestedCount == 0 && len(requestedIDs) > 0 {
		requestedCount = len(requestedIDs)
	}
	if requestedCount == 0 && len(targets) > 0 {
		requestedCount = len(targets)
	}
	completedCount := readIntField(payload, "completed_count")
	if completedCount == 0 {
		if counts, ok := payload["counts"].(map[string]any); ok {
			completedCount = readIntField(counts, "completed")
		}
	}
	if completedCount == 0 {
		for _, target := range targets {
			if strings.TrimSpace(target.Status) == subagentStatusCompleted {
				completedCount++
			}
		}
	}
	return fltools.SubAgentOperationActivityPayload{
		Action:         action,
		Status:         strings.TrimSpace(status),
		Targets:        targets,
		RequestedCount: requestedCount,
		CompletedCount: completedCount,
		MissingCount:   readIntField(payload, "missing_count"),
		TimedOut:       readBoolField(payload, "timed_out"),
		Error:          activityError,
	}
}

func subAgentOperationRequestedIDs(payload map[string]any) []string {
	if anyToString(payload["action"]) == subagentActionStatus {
		if ids := collectInspectTargets(payload); len(ids) > 0 {
			return ids
		}
	}
	for _, key := range []string{"ids", "target_ids", "requested_ids", "affected_ids"} {
		if ids := normalizeSubagentThreadIDs(payload[key]); len(ids) > 0 {
			return ids
		}
	}
	if id := firstNonEmptyString(anyToString(payload["thread_id"]), anyToString(payload["target"])); id != "" {
		return []string{id}
	}
	return nil
}

func subAgentOperationTargets(payload map[string]any, requestedIDs []string) []fltools.SubAgentOperationTarget {
	values := toAnySlice(payload["targets"])
	if len(values) == 0 {
		values = toAnySlice(payload["items"])
	}
	fromRecords := make([]fltools.SubAgentOperationTarget, 0, len(values))
	byThreadID := make(map[identity.ThreadID]fltools.SubAgentOperationTarget, len(values))
	for _, value := range values {
		record, ok := value.(map[string]any)
		if !ok {
			continue
		}
		target := fltools.SubAgentOperationTarget{
			ThreadID:        identity.ThreadID(strings.TrimSpace(anyToString(record["thread_id"]))),
			TaskName:        strings.TrimSpace(anyToString(record["task_name"])),
			TaskDescription: strings.TrimSpace(anyToString(record["task_description"])),
			Status:          strings.TrimSpace(anyToString(record["status"])),
		}
		if target.ThreadID == "" && target.TaskName == "" {
			continue
		}
		fromRecords = append(fromRecords, target)
		if target.ThreadID != "" {
			byThreadID[target.ThreadID] = target
		}
	}
	if len(requestedIDs) > 0 {
		out := make([]fltools.SubAgentOperationTarget, 0, len(requestedIDs))
		seen := make(map[identity.ThreadID]struct{}, len(requestedIDs))
		for _, rawID := range requestedIDs {
			threadID := identity.ThreadID(strings.TrimSpace(rawID))
			if threadID == "" {
				continue
			}
			target, ok := byThreadID[threadID]
			if !ok {
				target = fltools.SubAgentOperationTarget{ThreadID: threadID}
			}
			out = append(out, target)
			seen[threadID] = struct{}{}
		}
		for _, target := range fromRecords {
			if target.ThreadID != "" {
				if _, ok := seen[target.ThreadID]; ok {
					continue
				}
			}
			out = append(out, target)
		}
		return out
	}
	if len(fromRecords) > 0 {
		return fromRecords
	}
	taskName := strings.TrimSpace(anyToString(payload["task_name"]))
	if taskName == "" {
		return nil
	}
	return []fltools.SubAgentOperationTarget{{
		TaskName:        taskName,
		TaskDescription: strings.TrimSpace(anyToString(payload["task_description"])),
		Status:          strings.TrimSpace(anyToString(payload["status"])),
	}}
}

func structuredActivityRowsForTool(toolName string, payload map[string]any) []map[string]any {
	switch strings.TrimSpace(toolName) {
	case "okf_get_index":
		rows := make([]map[string]any, 0)
		for _, value := range toAnySlice(payload["sections"]) {
			section, _ := value.(map[string]any)
			title := strings.TrimSpace(anyToString(section["title"]))
			if title == "" {
				continue
			}
			rows = appendStructuredActivityRow(rows, title, fmt.Sprintf("%d concepts", len(toAnySlice(section["entries"]))), "", fltools.StructuredActivityRowFormatText)
		}
		return rows
	case "okf_search":
		rows := make([]map[string]any, 0)
		for _, value := range toAnySlice(payload["matches"]) {
			match, _ := value.(map[string]any)
			title := strings.TrimSpace(anyToString(match["title"]))
			if title == "" {
				continue
			}
			meta := joinStructuredActivityMeta(anyToString(match["type"]), anyToString(match["section_title"]))
			content := firstNonEmptyString(anyToString(match["snippet"]), anyToString(match["summary"]), anyToString(match["description"]))
			rows = appendStructuredActivityRow(rows, title, meta, content, fltools.StructuredActivityRowFormatText)
		}
		return rows
	case "okf_open":
		concept, _ := payload["concept"].(map[string]any)
		title := firstNonEmptyString(anyToString(payload["concept_title"]), anyToString(concept["title"]), anyToString(payload["section_title"]))
		body := strings.TrimSpace(anyToString(payload["body"]))
		content := body
		format := fltools.StructuredActivityRowFormatMarkdown
		if content == "" {
			content = firstNonEmptyString(anyToString(payload["summary"]), anyToString(concept["summary"]), anyToString(concept["description"]))
			format = fltools.StructuredActivityRowFormatText
		}
		if title == "" && content == "" {
			return nil
		}
		meta := joinStructuredActivityMeta(anyToString(concept["type"]), anyToString(payload["section_title"]))
		return appendStructuredActivityRow(nil, title, meta, content, format)
	default:
		return nil
	}
}

const structuredActivityRowLimit = 200

func appendStructuredActivityRow(rows []map[string]any, title string, meta string, content string, format fltools.StructuredActivityRowFormat) []map[string]any {
	if len(rows) >= structuredActivityRowLimit {
		return rows
	}
	title, _ = contractSafeString(strings.TrimSpace(title), activityPayloadStringLimit)
	meta, _ = contractSafeString(strings.TrimSpace(meta), activityPayloadStringLimit)
	content, truncated := contractSafeString(content, activityPayloadStringLimit)
	if title == "" && meta == "" && content == "" {
		return rows
	}
	row := map[string]any{"format": string(format)}
	if truncated {
		row["truncated"] = true
	}
	if title != "" {
		row["title"] = title
	}
	if meta != "" {
		row["meta"] = meta
	}
	if content != "" {
		row["content"] = content
	}
	return append(rows, row)
}

func joinStructuredActivityMeta(values ...string) string {
	seen := map[string]struct{}{}
	out := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		key := strings.ToLower(value)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, value)
	}
	return strings.Join(out, " · ")
}

func structuredActivityRowsFromValue(value any) []fltools.StructuredActivityRow {
	rows := make([]fltools.StructuredActivityRow, 0)
	for _, raw := range toAnySlice(value) {
		if len(rows) >= structuredActivityRowLimit {
			break
		}
		record, _ := raw.(map[string]any)
		format := fltools.StructuredActivityRowFormat(strings.TrimSpace(anyToString(record["format"])))
		switch format {
		case "":
			format = fltools.StructuredActivityRowFormatText
		case fltools.StructuredActivityRowFormatText, fltools.StructuredActivityRowFormatMarkdown, fltools.StructuredActivityRowFormatCode:
		default:
			continue
		}
		row := fltools.StructuredActivityRow{
			Title: strings.TrimSpace(anyToString(record["title"])), Meta: strings.TrimSpace(anyToString(record["meta"])),
			Content: anyToString(record["content"]), Format: format,
			Language: strings.TrimSpace(anyToString(record["language"])), Truncated: readBoolField(record, "truncated"),
		}
		if row.Title == "" && row.Meta == "" && row.Content == "" {
			continue
		}
		rows = append(rows, row)
	}
	return rows
}

func firstNonZeroInt64(values ...int64) int64 {
	for _, value := range values {
		if value != 0 {
			return value
		}
	}
	return 0
}

func activityIntValue(value any) (int, bool) {
	switch typed := value.(type) {
	case int:
		return typed, true
	case json.Number:
		value, err := typed.Int64()
		if err != nil || int64(int(value)) != value {
			return 0, false
		}
		return int(value), true
	case int64:
		if int64(int(typed)) != typed {
			return 0, false
		}
		return int(typed), true
	case float64:
		return int(typed), true
	default:
		return 0, false
	}
}

func isOKFToolName(toolName string) bool {
	switch strings.TrimSpace(toolName) {
	case "okf_get_index", "okf_search", "okf_open":
		return true
	default:
		return false
	}
}

func boundedJSONKey(key string) string {
	key = strings.TrimSpace(key)
	if key == "" {
		return ""
	}
	var b strings.Builder
	lastUnderscore := false
	for _, r := range key {
		valid := (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' || r == '-' || r == '.' || r == ':'
		if valid {
			b.WriteRune(r)
			lastUnderscore = false
			continue
		}
		if !lastUnderscore {
			b.WriteByte('_')
			lastUnderscore = true
		}
	}
	out := strings.Trim(b.String(), "_-.:")
	if out == "" {
		return ""
	}
	runes := []rune(out)
	if len(runes) > activityPayloadKeyLimit {
		out = strings.Trim(string(runes[:activityPayloadKeyLimit]), "_-.:")
	}
	return out
}

func contractSafeString(value string, limit int) (string, bool) {
	if value == "" {
		return "", false
	}
	value, _ = normalizeUTF8Text(value)
	runes := []rune(value)
	if len(runes) <= limit {
		return value, false
	}
	const suffix = "..."
	cut := limit - len([]rune(suffix))
	if cut <= 0 {
		return string(runes[:limit]), true
	}
	return string(runes[:cut]) + suffix, true
}

func compactJSONForActivityPayload(value any) string {
	raw, err := json.Marshal(value)
	if err == nil && len(raw) > 0 {
		return string(raw)
	}
	return strings.TrimSpace(fmt.Sprint(value))
}

func mapWithOperation(in map[string]any, operation string) map[string]any {
	out := cloneAnyMap(in)
	if operation != "" {
		out["operation"] = operation
	}
	return out
}

func activityChipsFromSpec(spec aitools.ToolPresentationSpec, payload map[string]any) []fltools.ActivityChip {
	chips := []fltools.ActivityChip{}
	for _, field := range spec.ChipFields {
		field = strings.TrimSpace(field)
		if field == "" {
			continue
		}
		if chip, ok := activityChipForField(field, payload); ok {
			chips = append(chips, chip)
		}
	}
	return chips
}

func activityChipForField(field string, payload map[string]any) (fltools.ActivityChip, bool) {
	if field == "truncated" {
		if !readBoolField(payload, "truncated") {
			return fltools.ActivityChip{}, false
		}
		return fltools.ActivityChip{Kind: "truncated", Label: "truncated", Tone: "warning"}, true
	}
	if field == "has_more" {
		if !readBoolField(payload, "has_more") {
			return fltools.ActivityChip{}, false
		}
		return fltools.ActivityChip{Kind: "has_more", Label: "more", Tone: "neutral"}, true
	}
	value := strings.TrimSpace(activityScalarString(payload[field]))
	if value == "" {
		return fltools.ActivityChip{}, false
	}
	chip := fltools.ActivityChip{
		Kind:  activityChipKind(field),
		Label: activityChipLabel(field),
		Value: value,
		Tone:  "neutral",
	}
	if field == "exit_code" && value != "0" {
		chip.Tone = "danger"
	}
	if field == "duration_ms" {
		chip.Value = value + " ms"
	}
	if field == "change_type" {
		chip.Label = value
		chip.Value = ""
	}
	return chip, true
}

func activityChipKind(field string) string {
	switch field {
	case "target_id":
		return "target"
	default:
		return field
	}
}

func activityChipLabel(field string) string {
	switch field {
	case "execution_location":
		return "location"
	case "target_id":
		return "target"
	case "exit_code":
		return "exit"
	case "duration_ms":
		return "duration"
	case "files_changed":
		return "files"
	case "results_count", "result_count", "match_count", "total_matches":
		return "results"
	case "section_count":
		return "sections"
	case "source_count":
		return "sources"
	case "link_count":
		return "links"
	case "backlink_count":
		return "backlinks"
	case "agent_count":
		return "agents"
	default:
		return strings.ReplaceAll(field, "_", " ")
	}
}

func activityScalarString(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case []byte:
		return string(v)
	case json.Number:
		return v.String()
	case int:
		return fmt.Sprintf("%d", v)
	case int8:
		return fmt.Sprintf("%d", v)
	case int16:
		return fmt.Sprintf("%d", v)
	case int32:
		return fmt.Sprintf("%d", v)
	case int64:
		return fmt.Sprintf("%d", v)
	case uint:
		return fmt.Sprintf("%d", v)
	case uint8:
		return fmt.Sprintf("%d", v)
	case uint16:
		return fmt.Sprintf("%d", v)
	case uint32:
		return fmt.Sprintf("%d", v)
	case uint64:
		return fmt.Sprintf("%d", v)
	case float32:
		return fmt.Sprintf("%g", v)
	case float64:
		return fmt.Sprintf("%g", v)
	default:
		return ""
	}
}

func isFlowerControlTool(name string) bool {
	return strings.TrimSpace(name) == "user_ask"
}

// terminalActivityInput copies display facts only. Interactive input is never
// retained as activity input, even when a model repeats it in the description.
func terminalActivityInput(args map[string]any) map[string]any {
	out := map[string]any{}
	for _, key := range []string{"description", "command", "process_id", "after_seq", "yield_ms"} {
		if value, ok := args[key]; ok {
			out[key] = value
		}
	}
	description := strings.TrimSpace(anyToString(out["description"]))
	for _, key := range []string{"input", "stdin"} {
		if secret := strings.TrimSpace(anyToString(args[key])); secret != "" {
			description = strings.ReplaceAll(description, secret, "[redacted]")
		}
	}
	out["description"] = description
	return out
}

func terminalActivityLabel(operation string, source map[string]any) string {
	description := strings.TrimSpace(anyToString(source["description"]))
	generic := isNonInformativeToolActivityText(description)
	switch strings.ToLower(description) {
	case "terminal output", "view command output", "send input to command", "terminate terminal", "run command", "check output", "read output":
		generic = true
	}
	if description != "" && !generic {
		return activityPresentationLabel(description)
	}
	action := "Run command"
	switch operation {
	case "read":
		action = "Check command output"
	case "write":
		action = "Send input to command"
	case "terminate":
		action = "Stop command"
	}
	if target := strings.TrimSpace(anyToString(source["command"])); target != "" {
		action += ": " + target
	}
	return activityPresentationLabel(action)
}
