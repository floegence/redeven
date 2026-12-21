package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

const (
	subagentStatusQueued    = "queued"
	subagentStatusRunning   = "running"
	subagentStatusWaiting   = "waiting_input"
	subagentStatusCompleted = "completed"
	subagentStatusFailed    = "failed"
	subagentStatusCanceled  = "canceled"
	subagentStatusTimedOut  = "timed_out"

	subagentActionSpawn     = "spawn"
	subagentActionWait      = "wait"
	subagentActionAwait     = "await"
	subagentActionList      = "list"
	subagentActionStatus    = string(fltools.SubAgentOperationStatus)
	subagentActionInspect   = "inspect"
	subagentActionSendInput = "send_input"
	subagentActionClose     = "close"
	subagentActionCloseAll  = "close_all"

	subagentContextModeMissionOnly = "mission_only"
	subagentContextModeFullHistory = "full_history"

	subagentDefaultTimeoutMS = 300_000
	subagentMaxTimeoutMS     = 1_200_000
)

type subagentRuntime interface {
	manage(context.Context, string, map[string]any) (map[string]any, error)
	release()
}

type subagentSnapshot struct {
	Title              string
	TitleStatus        flruntime.ThreadTitleStatus
	TitleGeneration    int64
	ThreadID           string
	Path               string
	TaskName           string
	TaskDescription    string
	ParentThreadID     string
	ParentTurnID       string
	HostProfileRef     string
	ContextMode        string
	Status             string
	Failure            *flruntime.ThreadTurnFailure
	LatestTurnID       string
	LatestRunID        string
	LastMessagePreview string
	WaitingPrompt      string
	Attention          flruntime.AttentionSummary
	QueuedInputs       int
	CreatedAtMS        int64
	UpdatedAtMS        int64
	Closed             bool
	CanSendInput       bool
	CanInterrupt       bool
	CanClose           bool
}

// floretSubagentRuntime is a product tool adapter over ordinary child Threads.
// It owns no child lifecycle state; Floret ThreadService is the sole owner.
type floretSubagentRuntime struct {
	mu      sync.Mutex
	service *Service
	parent  *run
	closed  bool
}

func newServiceFloretSubagentRuntime(service *Service, parent *run) *floretSubagentRuntime {
	return &floretSubagentRuntime{service: service, parent: parent}
}

func (runtime *floretSubagentRuntime) attachParentRun(parent *run) {
	if runtime == nil || parent == nil {
		return
	}
	runtime.mu.Lock()
	defer runtime.mu.Unlock()
	if !runtime.closed {
		runtime.parent = parent
	}
}

func (runtime *floretSubagentRuntime) boundaries() (*Service, *run, flruntime.ThreadService, error) {
	if runtime == nil {
		return nil, nil, nil, errors.New("subagent runtime unavailable")
	}
	runtime.mu.Lock()
	service, parent, closed := runtime.service, runtime.parent, runtime.closed
	runtime.mu.Unlock()
	if closed || service == nil || parent == nil || service.threadRuntime == nil {
		return nil, nil, nil, errors.New("subagent runtime unavailable")
	}
	return service, parent, service.threadRuntime, nil
}

func (runtime *floretSubagentRuntime) manage(ctx context.Context, toolCallID string, args map[string]any) (map[string]any, error) {
	action := strings.ToLower(strings.TrimSpace(anyToString(args["action"])))
	switch action {
	case subagentActionSpawn:
		return runtime.spawn(ctx, toolCallID, args)
	case subagentActionWait, subagentActionAwait:
		return runtime.wait(ctx, args)
	case subagentActionList:
		return runtime.list(ctx, args)
	case subagentActionStatus:
		return runtime.status(ctx, args)
	case subagentActionInspect:
		return runtime.inspect(ctx, args)
	case subagentActionSendInput:
		return runtime.sendInput(ctx, toolCallID, args)
	case subagentActionClose:
		return runtime.close(ctx, toolCallID, args)
	case subagentActionCloseAll:
		return runtime.closeAll(ctx, toolCallID, args)
	default:
		return nil, fmt.Errorf("unsupported action %q", action)
	}
}

func (runtime *floretSubagentRuntime) spawn(ctx context.Context, toolCallID string, args map[string]any) (map[string]any, error) {
	service, parent, threads, err := runtime.boundaries()
	if err != nil {
		return nil, err
	}
	ctx, err = service.pluginExecutionContext(ctx, parent.userPublicID, parent.endpointID, parent.threadID)
	if err != nil {
		return nil, err
	}
	unlockPlugin, err := service.lockPluginTurnAdmission(ctx, parent.threadID)
	if err != nil {
		return nil, err
	}
	defer unlockPlugin()
	taskName := strings.TrimSpace(anyToString(args["task_name"]))
	taskDescription := strings.TrimSpace(anyToString(args["task_description"]))
	message := anyToString(args["message"])
	if taskName == "" || taskDescription == "" || strings.TrimSpace(message) == "" {
		return nil, errors.New("subagent_manage spawn requires task_name, task_description, and message")
	}
	contextMode := normalizeSubagentContextMode(anyToString(args["context_mode"]))
	// Floret requires a host reference for child threads; this shared value selects no role or policy.
	hostProfileRef := "flower"
	if historicalProfile := strings.TrimSpace(anyToString(args["agent_type"])); historicalProfile != "" {
		// Historical spawn calls need their original Floret creation fingerprint
		// when replayed. This value never selects current prompts or permissions.
		hostProfileRef = historicalProfile
	}
	requestKey, err := subagentPublicationID(parent.threadID, parent.turnID, toolCallID)
	if err != nil {
		return nil, err
	}
	parentID := identity.ThreadID(strings.TrimSpace(parent.threadID))
	parentTurnID := identity.TurnID(strings.TrimSpace(parent.turnID))
	var child flruntime.ThreadView
	if contextMode == subagentContextModeFullHistory {
		child, err = threads.Fork(ctxOrBackground(ctx), flruntime.ForkThreadInput{
			SourceThreadID: parentID, ParentThreadID: parentID, ParentTurnID: parentTurnID,
			TaskName: taskName, TaskDescription: taskDescription, HostProfileRef: hostProfileRef,
			ForkMode: contextMode, RequestKey: flruntime.RequestKey(requestKey),
		})
	} else {
		child, err = threads.Create(ctxOrBackground(ctx), flruntime.CreateThreadInput{
			ParentThreadID: parentID, ParentTurnID: parentTurnID, TaskName: taskName,
			TaskDescription: taskDescription, HostProfileRef: hostProfileRef, ForkMode: contextMode,
			RequestKey: flruntime.RequestKey(requestKey),
		})
	}
	if err != nil {
		return nil, err
	}
	if err := service.ensureChildThreadSettings(ctx, parent, child.ThreadID.String(), parentID.String()); err != nil {
		return nil, err
	}
	sendKey := requestKey + ":input"
	result := child
	admittedText, inputAdmitted, err := subagentInputText(ctx, threads, child, sendKey)
	if err != nil {
		return nil, err
	}
	if inputAdmitted && args["agent_type"] == nil && admittedText != message {
		return nil, flruntime.ErrRequestConflict
	}
	if !inputAdmitted {
		request, err := service.childEffectRequest(ctx, parent, child.ThreadID.String(), sendKey, message)
		if err != nil {
			return nil, err
		}
		result, err = service.sendFloretSubagentInput(ctx, threads, child.ThreadID, message, sendKey, request, subagentParentExecution(parent))
		if err != nil {
			return nil, err
		}
	}
	now := time.Now()
	summary := flruntime.ThreadSummary{
		ID: child.ThreadID, ParentThreadID: parentID, ParentTurnID: parentTurnID,
		TaskName: taskName, TaskDescription: taskDescription, HostProfileRef: hostProfileRef,
		ForkMode: contextMode, CreatedAt: now, UpdatedAt: now,
	}
	snapshot := subagentSnapshotFromThread(summary, result)
	item := boundedSubagentItem(subagentSnapshotPayload(snapshot))
	return map[string]any{
		"status": "ok", "action": subagentActionSpawn, "accepted": true,
		"thread_id":    snapshot.ThreadID,
		"context_mode": snapshot.ContextMode, "task_name": snapshot.TaskName,
		"task_description": snapshot.TaskDescription, "items": []map[string]any{item},
	}, nil
}

func (service *Service) childEffectRequest(ctx context.Context, parent *run, childID, requestKey, text string) (floretEffectRequest, error) {
	db := service.snapshotThreadStore()
	if db == nil {
		return floretEffectRequest{}, errors.New("subagent settings are unavailable")
	}
	settings, err := db.GetThreadSettingsByCanonicalThreadID(ctxOrBackground(ctx), childID)
	if err != nil {
		return floretEffectRequest{}, err
	}
	if settings == nil {
		return floretEffectRequest{}, errors.New("subagent settings are unavailable")
	}
	permission, err := parsePermissionType(settings.PermissionType)
	if err != nil {
		return floretEffectRequest{}, err
	}
	permissionType := permissionTypeString(permission)
	meta := session.Meta{}
	if parent.sessionMeta != nil {
		meta = *parent.sessionMeta
	}
	authority, err := db.GetExecutionAuthority(ctxOrBackground(ctx), requestKey)
	if err != nil {
		return floretEffectRequest{}, err
	}
	if authority != nil {
		if authority.ThreadID != childID {
			return floretEffectRequest{}, threadstore.ErrExecutionAuthorityConflict
		}
		meta = sessionMetaFromExecutionAuthority(authority)
		permissionType = authority.PermissionType
	}
	return floretEffectRequest{meta: meta, req: SendUserTurnRequest{
		ClientRequestID: requestKey, ThreadID: childID, Model: strings.TrimSpace(settings.ModelID),
		Input: RunInput{Text: text}, Options: RunOptions{NoUserInteraction: true, PermissionType: permissionType},
	}}, nil
}

func subagentParentExecution(parent *run) *flruntime.ThreadExecutionTarget {
	runID, threadID, turnID := parent.floretCanonicalIdentity()
	return &flruntime.ThreadExecutionTarget{ThreadID: identity.ThreadID(threadID), TurnID: identity.TurnID(turnID), RunID: identity.RunID(runID)}
}

func (service *Service) sendFloretSubagentInput(ctx context.Context, threads flruntime.ThreadService, threadID identity.ThreadID, text, requestKey string, request floretEffectRequest, source *flruntime.ThreadExecutionTarget) (flruntime.ThreadView, error) {
	if service == nil || threads == nil || service.floretEffects == nil {
		return flruntime.ThreadView{}, errors.New("subagent input runtime is unavailable")
	}
	unlockCanvas, err := service.lockTessivenExecution(ctx, threadID.String())
	if err != nil {
		return flruntime.ThreadView{}, err
	}
	defer unlockCanvas()
	if err := service.persistExecutionAuthority(ctx, &request.meta, threadID.String(), requestKey, "", request.req.Options.PermissionType, request.req); err != nil {
		return flruntime.ThreadView{}, err
	}
	service.floretEffects.put(threadID, requestKey, request)
	result, err := threads.Send(ctxOrBackground(ctx), flruntime.SendInput{
		ParentExecution: source,
		ThreadID:        threadID, Input: flruntime.UserInput{Text: text}, RequestKey: flruntime.RequestKey(requestKey),
	})
	if err != nil {
		service.floretEffects.drop(threadID, requestKey)
		return flruntime.ThreadView{}, err
	}
	_, queued := queuedInputFor(result, requestKey)
	if result.TurnID != "" && !queued {
		persistCtx, cancelPersist := context.WithTimeout(context.Background(), service.persistTimeout())
		defer cancelPersist()
		if err := service.persistExecutionAuthority(persistCtx, &request.meta, threadID.String(), requestKey, result.TurnID.String(), request.req.Options.PermissionType, request.req); err != nil {
			return flruntime.ThreadView{}, err
		}
	}
	return result, nil
}

func hasSubagentAdmission(view flruntime.ThreadView, requestKey string) bool {
	for _, item := range view.Items {
		if item.ID == "user:"+requestKey && item.TurnID == view.TurnID {
			return true
		}
	}
	return false
}

func subagentInputText(ctx context.Context, threads flruntime.ThreadService, view flruntime.ThreadView, requestKey string) (string, bool, error) {
	reader, ok := threads.(flruntime.ThreadSendReader)
	if !ok {
		return "", false, errors.New("subagent input lookup is unavailable")
	}
	input, found, err := reader.LookupSend(ctxOrBackground(ctx), flruntime.LookupSendInput{
		ThreadID: view.ThreadID, RequestKey: flruntime.RequestKey(requestKey),
	})
	if err != nil || found {
		return input.Text, found, err
	}
	for _, item := range view.Items {
		if item.ID == "steer:"+requestKey && item.Kind == flruntime.ThreadItemSteering {
			return item.Text, true, nil
		}
	}
	return "", false, nil
}

func (service *Service) ensureChildThreadSettings(ctx context.Context, parent *run, childID, parentID string) error {
	if service == nil || service.threadsDB == nil || parent == nil {
		return errors.New("child thread catalog is unavailable")
	}
	existing, err := service.threadsDB.GetThreadSettingsByCanonicalThreadID(ctxOrBackground(ctx), childID)
	if err != nil || existing != nil {
		return err
	}
	parentSettings, err := service.threadsDB.GetThreadSettings(ctxOrBackground(ctx), parent.endpointID, parentID)
	if err != nil {
		return err
	}
	if parentSettings == nil {
		return sql.ErrNoRows
	}
	child := *parentSettings
	child.ThreadID = childID
	child.ParentThreadID = parentID
	child.PermissionType = permissionTypeString(parent.currentPermissionType())
	child.PinnedAtUnixMs = 0
	child.PinRank = 0
	child.SettingsCreatedAtUnixMs = 0
	child.SettingsUpdatedAtUnixMs = 0
	if err := service.prepareThreadWorkspace(&child); err != nil {
		return err
	}
	return service.threadsDB.CreateThreadSettings(ctxOrBackground(ctx), child)
}

func (runtime *floretSubagentRuntime) childSummary(ctx context.Context, childID string) (flruntime.ThreadSummary, bool, error) {
	_, parent, threads, err := runtime.boundaries()
	if err != nil {
		return flruntime.ThreadSummary{}, false, err
	}
	parentID := identity.ThreadID(strings.TrimSpace(parent.threadID))
	reader, ok := threads.(flruntime.ThreadScopedSummaryReader)
	if !ok {
		return flruntime.ThreadSummary{}, false, flruntime.ErrUnsupportedStoreCapability
	}
	summary, err := reader.ScopedSummary(ctxOrBackground(ctx), flruntime.ThreadScope{ParentID: &parentID}, identity.ThreadID(strings.TrimSpace(childID)))
	if errors.Is(err, flruntime.ErrThreadNotFound) {
		return flruntime.ThreadSummary{}, false, nil
	}
	return summary, err == nil, err
}

func (runtime *floretSubagentRuntime) sendInput(ctx context.Context, toolCallID string, args map[string]any) (map[string]any, error) {
	service, parent, threads, err := runtime.boundaries()
	if err != nil {
		return nil, err
	}
	ctx, err = service.pluginExecutionContext(ctx, parent.userPublicID, parent.endpointID, parent.threadID)
	if err != nil {
		return nil, err
	}
	unlockPlugin, err := service.lockPluginTurnAdmission(ctx, parent.threadID)
	if err != nil {
		return nil, err
	}
	defer unlockPlugin()
	target := strings.TrimSpace(anyToString(args["target"]))
	message := anyToString(args["message"])
	if target == "" || strings.TrimSpace(message) == "" {
		return nil, errors.New("subagent_manage send_input requires target and message")
	}
	summary, found, err := runtime.childSummary(ctx, target)
	if err != nil {
		return nil, err
	}
	if !found {
		return subagentTargetNotFound(parent.threadID, target, subagentActionSendInput), nil
	}
	requestKey, err := subagentInputRequestID(parent.threadID, target, toolCallID)
	if err != nil {
		return nil, err
	}
	existingView, err := threads.View(ctxOrBackground(ctx), summary.ID)
	if err != nil {
		return nil, err
	}
	admittedText, inputAdmitted, err := subagentInputText(ctx, threads, existingView, requestKey)
	if err != nil {
		return nil, err
	}
	if inputAdmitted {
		if admittedText != message {
			return nil, flruntime.ErrRequestConflict
		}
		snapshot := subagentSnapshotFromThread(summary, existingView)
		return map[string]any{
			"status": "ok", "action": subagentActionSendInput, "target": target,
			"thread_id": target, "accepted": true,
			"items": []map[string]any{boundedSubagentItem(subagentSnapshotPayload(snapshot))},
		}, nil
	}
	request, err := service.childEffectRequest(ctx, parent, target, requestKey, message)
	if err != nil {
		return nil, err
	}
	controller, ok := threads.(flruntime.ThreadSteeringController)
	if !ok {
		return nil, errors.New("subagent steering is unavailable")
	}
	if err := service.persistExecutionAuthority(ctx, &request.meta, target, requestKey, "", request.req.Options.PermissionType, request.req); err != nil {
		return nil, err
	}
	result, err := controller.Steer(ctxOrBackground(ctx), flruntime.SteerInput{
		ParentExecution: subagentParentExecution(parent),
		ThreadID:        summary.ID, Input: flruntime.UserInput{Text: message}, RequestKey: flruntime.RequestKey(requestKey),
	})
	if err != nil {
		return nil, err
	}
	if result.TurnID != "" && hasSubagentAdmission(result, requestKey) {
		persistCtx, cancelPersist := context.WithTimeout(context.Background(), service.persistTimeout())
		defer cancelPersist()
		if err := service.persistExecutionAuthority(persistCtx, &request.meta, target, requestKey, result.TurnID.String(), request.req.Options.PermissionType, request.req); err != nil {
			return nil, err
		}
	}
	snapshot := subagentSnapshotFromThread(summary, result)
	return map[string]any{
		"status": "ok", "action": subagentActionSendInput, "target": target,
		"thread_id": target, "accepted": true,
		"items": []map[string]any{boundedSubagentItem(subagentSnapshotPayload(snapshot))},
	}, nil
}

func (runtime *floretSubagentRuntime) close(ctx context.Context, toolCallID string, args map[string]any) (map[string]any, error) {
	_, parent, threads, err := runtime.boundaries()
	if err != nil {
		return nil, err
	}
	target := strings.TrimSpace(anyToString(args["target"]))
	summary, found, err := runtime.childSummary(ctx, target)
	if err != nil {
		return nil, err
	}
	if !found {
		return subagentTargetNotFound(parent.threadID, target, subagentActionClose), nil
	}
	item, cancelErr := cancelSubagent(ctx, threads, parent.threadID, subagentSnapshotFromSummary(summary), "user_close", toolCallID)
	accepted, stopped := readBoolField(item, "accepted"), readBoolField(item, "stopped")
	out := map[string]any{
		"status": "ok", "action": subagentActionClose, "target": target,
		"thread_id": target, "accepted": accepted, "closed": stopped, "stopped": stopped,
		"items": []map[string]any{item},
	}
	if cancelErr != nil {
		out["status"], out["unconfirmed_ids"] = "partial", []string{target}
		delete(out, "accepted")
		delete(out, "closed")
		delete(out, "stopped")
	}
	return out, cancelErr
}

// A failed Cancel may have committed its request before result projection failed.
// Preserve confirmed siblings and expose uncertainty without replaying the call.
type subagentCancellationError struct{ cause error }

func (err *subagentCancellationError) Error() string {
	return "child cancellation outcome is unconfirmed; inspect the child before another action: " + err.cause.Error()
}
func (err *subagentCancellationError) Unwrap() error { return err.cause }

func cancelSubagent(ctx context.Context, threads flruntime.ThreadService, parentID string, snapshot subagentSnapshot, source, toolCallID string) (map[string]any, error) {
	// Keep single-target Cancel's upstream host-work cleanup even for an idle
	// terminal child; that does not count as a newly cancelled execution.
	alreadyTerminal := isSubagentTerminalStatus(snapshot.Status)
	result, err := threads.Cancel(ctxOrBackground(ctx), flruntime.CancelInput{
		ThreadID:   identity.ThreadID(snapshot.ThreadID),
		RequestKey: flruntime.RequestKey(subagentCloseOperationID(parentID, snapshot.ThreadID, source, toolCallID)),
	})
	if err != nil {
		// The prior status is not an observation of the failed call's outcome.
		item := map[string]any{"thread_id": snapshot.ThreadID, "task_name": snapshot.TaskName, "status": "unknown"}
		return item, &subagentCancellationError{cause: err}
	}
	item := boundedSubagentItem(subagentSnapshotPayload(subagentSnapshotFromThread(subagentThreadSummary(snapshot), result)))
	cancellation := result.Cancellation
	accepted := !alreadyTerminal && cancellation != nil && result.ThreadID.String() == snapshot.ThreadID && result.TurnID != "" && result.RunID != "" &&
		cancellation.ThreadID == result.ThreadID && cancellation.TurnID == result.TurnID && cancellation.RunID == result.RunID
	// Admission is not proof of settlement, and settlement does not roll back
	// external effects: the child's canonical failure remains in the item.
	item["accepted"] = accepted
	item["stopped"] = accepted && result.Activity == flruntime.ThreadActivityIdle && result.LastOutcome != nil
	return item, nil
}

func (runtime *floretSubagentRuntime) closeAll(ctx context.Context, toolCallID string, _ map[string]any) (map[string]any, error) {
	_, parent, threads, err := runtime.boundaries()
	if err != nil {
		return nil, err
	}
	snapshots, err := runtime.snapshots(ctx)
	if err != nil {
		return nil, err
	}
	candidates := make([]subagentSnapshot, 0, len(snapshots))
	requested := make([]string, 0, len(snapshots))
	for _, snapshot := range snapshots {
		if !isSubagentTerminalStatus(snapshot.Status) {
			candidates = append(candidates, snapshot)
			requested = append(requested, snapshot.ThreadID)
		}
	}
	items := make([]map[string]any, 0, len(candidates))
	affected := make([]string, 0, len(candidates))
	stopped := 0
	out := subagentBoundedResult(subagentActionCloseAll, nil)
	out["scope"], out["requested_ids"], out["requested_count"] = "current_thread", requested, len(requested)
	var cancelErr error
	for index, snapshot := range candidates {
		var item map[string]any
		item, cancelErr = cancelSubagent(ctx, threads, parent.threadID, snapshot, "parent_close_all", toolCallID)
		items = append(items, item)
		if cancelErr != nil {
			out["status"] = "partial"
			out["unconfirmed_ids"] = []string{snapshot.ThreadID}
			out["unattempted_ids"] = requested[index+1:]
			for _, remaining := range candidates[index+1:] {
				items = append(items, map[string]any{"thread_id": remaining.ThreadID, "task_name": remaining.TaskName, "status": "not_attempted", "accepted": false, "stopped": false})
			}
			break
		}
		if readBoolField(item, "accepted") {
			affected = append(affected, snapshot.ThreadID)
		}
		if readBoolField(item, "stopped") {
			stopped++
		}
	}
	// Every attempted or unattempted outcome is model-visible. Activity alone
	// bounds its display list; counts never include omitted terminal children.
	out["items"] = items
	out["accepted_count"], out["closed_count"], out["stopped_count"] = len(affected), stopped, stopped
	out["affected_ids"] = affected
	return out, cancelErr
}

// Only the synchronous observation owner can confirm that a stopped waiter
// has returned. This says nothing about effects of any selected child.
var errSubagentWaitStopped = fmt.Errorf("subagent observation stopped: %w", context.Canceled)

func (runtime *floretSubagentRuntime) wait(ctx context.Context, args map[string]any) (map[string]any, error) {
	_, parent, threads, err := runtime.boundaries()
	if err != nil {
		return nil, err
	}
	requested, effective, source := subagentTimeoutDecision(args)
	targets := normalizeSubagentThreadIDs(args["ids"])
	ids := make([]identity.ThreadID, len(targets))
	for i, id := range targets {
		ids[i] = identity.ThreadID(id)
	}
	waiter, ok := threads.(flruntime.ThreadWaiter)
	if !ok {
		return nil, errors.New("subagent thread waiting is unavailable")
	}
	parentID := identity.ThreadID(parent.threadID)
	in := flruntime.WaitThreadsInput{
		Scope: flruntime.ThreadScope{ParentID: &parentID}, ThreadIDs: ids, Timeout: time.Duration(effective) * time.Millisecond, PendingParentEvents: true,
	}
	action := subagentActionWait
	if strings.EqualFold(strings.TrimSpace(anyToString(args["action"])), subagentActionAwait) {
		action = subagentActionAwait
		in.Timeout, in.PendingParentEvents = 0, false
		in.Until = flruntime.ThreadWaitAll
		if args["until"] != nil {
			in.Until = flruntime.ThreadWaitUntil(anyToString(args["until"]))
		}
	}
	result, err := waiter.WaitThreads(ctxOrBackground(ctx), in)
	if errors.Is(err, context.Canceled) {
		return nil, errSubagentWaitStopped
	}
	if err != nil {
		return nil, err
	}
	snapshots := make([]subagentSnapshot, 0, len(result.Threads))
	selectedIDs := make([]string, 0, len(result.Threads))
	for _, summary := range result.Threads {
		snapshots = append(snapshots, subagentSnapshotFromSummary(summary))
		selectedIDs = append(selectedIDs, summary.ID.String())
	}
	timedOut := result.Reason == flruntime.ThreadWaitTimedOut
	reason := string(result.Reason)
	if timedOut {
		reason = "wait_timeout"
	}
	eventPage := flruntime.ParentEventPage{ThreadID: parentID, Events: []flruntime.ParentEvent{}}
	if result.ParentEvents != nil {
		eventPage = *result.ParentEvents
	}
	items := boundedSubagentStatusItems(snapshots)
	handoffs, err := completedSubagentHandoffs(ctxOrBackground(ctx), threads, snapshots)
	if errors.Is(err, context.Canceled) {
		return nil, errSubagentWaitStopped
	}
	if err != nil {
		return nil, err
	}
	out := map[string]any{
		"status": "ok", "action": action, "ids": targets, "target_ids": targets,
		"items": items, "handoffs": handoffs, "reason": reason, "events": eventPage,
		"selected_ids": selectedIDs, "missing_ids": result.MissingThreadIDs,
		"counts": subagentModelStatusCounts(items), "agent_count": len(items),
		"requested_count": len(items) + len(result.MissingThreadIDs) + len(result.UnavailableThreadIDs),
		"found_count":     len(items), "missing_count": len(result.MissingThreadIDs),
	}
	if action == subagentActionAwait {
		out["until"] = string(in.Until)
		delete(out, "events")
		if len(result.UnavailableThreadIDs) != 0 {
			out["unavailable_ids"] = result.UnavailableThreadIDs
		}
	} else {
		out["requested_timeout_ms"], out["effective_timeout_ms"] = requested, effective
		out["timeout_ms"], out["timeout_source"], out["timed_out"] = effective, source, timedOut
	}
	return out, nil
}

func (runtime *floretSubagentRuntime) selectedSnapshots(ctx context.Context, targets []string) ([]subagentSnapshot, error) {
	out := make([]subagentSnapshot, 0, len(targets))
	for _, target := range targets {
		summary, found, err := runtime.childSummary(ctx, target)
		if err != nil {
			return nil, err
		}
		if found {
			out = append(out, subagentSnapshotFromSummary(summary))
		}
	}
	return out, nil
}

func (runtime *floretSubagentRuntime) list(ctx context.Context, args map[string]any) (map[string]any, error) {
	snapshots, err := runtime.snapshots(ctx)
	if err != nil {
		return nil, err
	}
	runningOnly := parseBoolArg(args, "running_only", false)
	limit := parseIntArg(args, "limit", 50)
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	items := make([]map[string]any, 0, len(snapshots))
	for _, snapshot := range snapshots {
		if runningOnly && isSubagentTerminalStatus(snapshot.Status) {
			continue
		}
		items = append(items, subagentListPayload(snapshot))
		if len(items) == limit {
			break
		}
	}
	out := subagentBoundedResult(subagentActionList, items)
	out["total"] = len(snapshots)
	out["running_only"] = runningOnly
	out["updated_at_unix_ms"] = time.Now().UnixMilli()
	return out, nil
}

// status reads only canonical summaries; report bodies stay on explicit result reads.
func (runtime *floretSubagentRuntime) status(ctx context.Context, args map[string]any) (map[string]any, error) {
	if err := validateSubagentsArgsByAction(subagentActionStatus, args); err != nil {
		return nil, err
	}
	targets := collectInspectTargets(args)
	selected, err := runtime.selectedSnapshots(ctx, targets)
	if err != nil {
		return nil, err
	}
	items := make([]map[string]any, 0, len(selected))
	found := make(map[string]bool, len(selected))
	for _, snapshot := range selected {
		taskName, _ := truncateByRunes(snapshot.TaskName, 140)
		item := map[string]any{
			"thread_id": snapshot.ThreadID, "task_name": taskName,
			"status": snapshot.Status, "attention": snapshot.Attention,
			"latest_turn_id": snapshot.LatestTurnID, "closed": snapshot.Closed,
			"queued_inputs": snapshot.QueuedInputs, "updated_at_ms": snapshot.UpdatedAtMS,
		}
		if snapshot.Failure != nil {
			item["failure"] = map[string]any{"code": string(snapshot.Failure.Code)}
		}
		items = append(items, item)
		found[snapshot.ThreadID] = true
	}
	missing := make([]string, 0)
	for _, target := range targets {
		if !found[target] {
			missing = append(missing, target)
		}
	}
	out := subagentBoundedResult(subagentActionStatus, items)
	out["requested_ids"], out["missing_ids"] = targets, missing
	out["requested_count"], out["found_count"], out["missing_count"] = len(targets), len(items), len(missing)
	out["counts"] = subagentModelStatusCounts(items)
	if len(items) == 0 {
		out["status"] = "not_found"
	} else if len(missing) > 0 {
		out["status"] = "partial"
	}
	return out, nil
}

func (runtime *floretSubagentRuntime) inspect(ctx context.Context, args map[string]any) (map[string]any, error) {
	_, _, threads, err := runtime.boundaries()
	if err != nil {
		return nil, err
	}
	targets := collectInspectTargets(args)
	selected, err := runtime.selectedSnapshots(ctx, targets)
	if err != nil {
		return nil, err
	}
	items := make([]map[string]any, 0, len(selected))
	for _, snapshot := range selected {
		items = append(items, boundedSubagentItem(subagentSnapshotPayload(snapshot)))
	}
	handoffs, err := completedSubagentHandoffs(ctxOrBackground(ctx), threads, selected)
	if err != nil {
		return nil, err
	}
	out := subagentBoundedResult(subagentActionInspect, items)
	out["handoffs"] = handoffs
	out["requested_ids"] = targets
	out["requested_count"] = len(targets)
	out["found_count"] = len(items)
	out["missing_count"] = len(targets) - len(items)
	if len(items) == 0 {
		out["status"] = "not_found"
	} else if len(items) != len(targets) {
		out["status"] = "partial"
	}
	return out, nil
}

func completedSubagentHandoffs(ctx context.Context, threads flruntime.ThreadService, snapshots []subagentSnapshot) ([]map[string]any, error) {
	handoffs := make([]map[string]any, 0, len(snapshots))
	for _, snapshot := range snapshots {
		if strings.TrimSpace(snapshot.Status) != subagentStatusCompleted {
			continue
		}
		threadID := identity.ThreadID(strings.TrimSpace(snapshot.ThreadID))
		view, err := threads.View(ctxOrBackground(ctx), threadID)
		if err != nil {
			return nil, fmt.Errorf("read completed SubAgent %q handoff: %w", threadID, err)
		}
		if view.ThreadID != threadID {
			return nil, fmt.Errorf("completed SubAgent handoff identity mismatch: got %q, want %q", view.ThreadID, threadID)
		}
		if snapshot.LatestTurnID == "" || snapshot.LatestRunID == "" || view.TurnID.String() != snapshot.LatestTurnID || view.RunID.String() != snapshot.LatestRunID {
			return nil, fmt.Errorf("completed SubAgent %q no longer matches selected execution %q/%q", threadID, snapshot.LatestTurnID, snapshot.LatestRunID)
		}
		if view.Activity != flruntime.ThreadActivityIdle || view.LastOutcome == nil || *view.LastOutcome != flruntime.TurnOutcomeCompleted {
			return nil, fmt.Errorf("completed SubAgent %q no longer has a completed current turn", threadID)
		}
		item, ok := finalSubagentAssistantItem(view)
		if !ok {
			return nil, fmt.Errorf("completed SubAgent %q has no final assistant handoff for turn %q", threadID, view.TurnID)
		}
		handoffs = append(handoffs, map[string]any{
			"thread_id": threadID.String(), "turn_id": item.TurnID.String(), "run_id": item.RunID.String(),
			"task_name": snapshot.TaskName,
			"status":    subagentStatusCompleted, "content": item.Text,
		})
	}
	return handoffs, nil
}

func finalSubagentAssistantItem(view flruntime.ThreadView) (flruntime.ThreadItem, bool) {
	if view.TurnID == "" || view.RunID == "" {
		return flruntime.ThreadItem{}, false
	}
	for index := len(view.Items) - 1; index >= 0; index-- {
		item := view.Items[index]
		if item.Kind != flruntime.ThreadItemAssistant || item.Live || item.TurnID != view.TurnID || item.RunID != view.RunID || strings.TrimSpace(item.Text) == "" {
			continue
		}
		return item, true
	}
	return flruntime.ThreadItem{}, false
}

func (runtime *floretSubagentRuntime) snapshots(ctx context.Context) ([]subagentSnapshot, error) {
	_, parent, threads, err := runtime.boundaries()
	if err != nil {
		return nil, err
	}
	parentID := identity.ThreadID(strings.TrimSpace(parent.threadID))
	summaries, err := threads.List(ctxOrBackground(ctx), flruntime.ThreadScope{ParentID: &parentID})
	if err != nil {
		return nil, err
	}
	out := make([]subagentSnapshot, 0, len(summaries))
	for _, summary := range summaries {
		out = append(out, subagentSnapshotFromSummary(summary))
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].UpdatedAtMS == out[j].UpdatedAtMS {
			return out[i].CreatedAtMS > out[j].CreatedAtMS
		}
		return out[i].UpdatedAtMS > out[j].UpdatedAtMS
	})
	return out, nil
}

func subagentSnapshotFromSummary(summary flruntime.ThreadSummary) subagentSnapshot {
	view := flruntime.ThreadView{
		ThreadID: summary.ID, Activity: summary.Activity, Attention: summary.Attention,
		LastOutcome: summary.LastOutcome, Failure: summary.Failure,
		TurnID: summary.TurnID, RunID: summary.RunID, Queue: make([]flruntime.QueuedInput, summary.QueueCount),
	}
	snapshot := subagentSnapshotFromThread(summary, view)
	snapshot.LastMessagePreview = strings.TrimSpace(summary.LastItemPreview)
	if summary.PendingInput != nil {
		snapshot.WaitingPrompt = strings.TrimSpace(summary.PendingInput.Summary)
	}
	return snapshot
}

func subagentThreadSummary(snapshot subagentSnapshot) flruntime.ThreadSummary {
	return flruntime.ThreadSummary{
		Title: snapshot.Title, TitleStatus: snapshot.TitleStatus, TitleGeneration: snapshot.TitleGeneration,
		ID: identity.ThreadID(snapshot.ThreadID), ParentThreadID: identity.ThreadID(snapshot.ParentThreadID),
		ParentTurnID: identity.TurnID(snapshot.ParentTurnID), TaskName: snapshot.TaskName,
		TaskDescription: snapshot.TaskDescription, HostProfileRef: snapshot.HostProfileRef,
		ForkMode: snapshot.ContextMode, CreatedAt: time.UnixMilli(snapshot.CreatedAtMS),
		UpdatedAt: time.UnixMilli(snapshot.UpdatedAtMS),
	}
}

func subagentSnapshotFromThread(summary flruntime.ThreadSummary, view flruntime.ThreadView) subagentSnapshot {
	var status string
	closed := false
	switch {
	case view.Attention.InputCount > 0 || view.Attention.ApprovalCount > 0:
		status = subagentStatusWaiting
	case view.Activity == flruntime.ThreadActivityActive:
		status = subagentStatusRunning
	case view.LastOutcome == nil:
		status = subagentStatusQueued
	case *view.LastOutcome == flruntime.TurnOutcomeCompleted:
		status, closed = subagentStatusCompleted, true
	case *view.LastOutcome == flruntime.TurnOutcomeCancelled || *view.LastOutcome == flruntime.TurnOutcomeInterrupted:
		status, closed = subagentStatusCanceled, true
	default:
		status, closed = subagentStatusFailed, true
	}
	lastMessage := ""
	for index := len(view.Items) - 1; index >= 0; index-- {
		if text := strings.TrimSpace(view.Items[index].Text); text != "" {
			lastMessage = text
			break
		}
	}
	waitingPrompt := ""
	for _, interaction := range view.Interactions {
		if !interaction.Resolved && interaction.Input != nil {
			waitingPrompt = strings.TrimSpace(interaction.Input.Summary)
			break
		}
	}
	return subagentSnapshot{
		Title: summary.Title, TitleStatus: summary.TitleStatus, TitleGeneration: summary.TitleGeneration,
		ThreadID: summary.ID.String(), TaskName: summary.TaskName, TaskDescription: summary.TaskDescription,
		ParentThreadID: summary.ParentThreadID.String(), ParentTurnID: summary.ParentTurnID.String(),
		HostProfileRef: summary.HostProfileRef,
		ContextMode:    normalizeSubagentContextMode(summary.ForkMode),
		Attention:      view.Attention,
		Status:         status, Failure: view.Failure, LatestTurnID: view.TurnID.String(), LatestRunID: view.RunID.String(), LastMessagePreview: truncateRunes(lastMessage, 160), WaitingPrompt: waitingPrompt,
		QueuedInputs: len(view.Queue), CreatedAtMS: timeUnixMS(summary.CreatedAt), UpdatedAtMS: timeUnixMS(summary.UpdatedAt),
		Closed: closed, CanSendInput: !closed, CanInterrupt: view.Activity == flruntime.ThreadActivityActive,
		CanClose: !closed,
	}
}

func (runtime *floretSubagentRuntime) release() {
	if runtime == nil {
		return
	}
	runtime.mu.Lock()
	runtime.closed = true
	runtime.parent = nil
	runtime.service = nil
	runtime.mu.Unlock()
}

func (service *Service) ListFlowerSubagents(ctx context.Context, meta *session.Meta, parentThreadID string) ([]FlowerSubagentSummary, error) {
	if service == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	parentThreadID = strings.TrimSpace(parentThreadID)
	if parentThreadID == "" || strings.TrimSpace(meta.EndpointID) == "" {
		return nil, errors.New("invalid request")
	}
	settings, err := service.threadSettingsForRead(ctxOrBackground(ctx), meta, parentThreadID)
	if err != nil || settings == nil {
		if err == nil {
			err = sql.ErrNoRows
		}
		return nil, err
	}
	return service.listFlowerSubagentsForParent(ctx, identity.ThreadID(parentThreadID))
}

func (service *Service) listFlowerSubagentsForParent(ctx context.Context, parentID identity.ThreadID) ([]FlowerSubagentSummary, error) {
	if service == nil || service.threadRuntime == nil || strings.TrimSpace(parentID.String()) == "" {
		return nil, errors.New("invalid child thread inventory request")
	}
	summaries, err := service.threadRuntime.List(ctxOrBackground(ctx), flruntime.ThreadScope{ParentID: &parentID})
	if err != nil {
		return nil, err
	}
	out := make([]FlowerSubagentSummary, 0, len(summaries))
	for _, summary := range summaries {
		out = append(out, flowerSubagentSummaryFromSnapshot(subagentSnapshotFromSummary(summary)))
	}
	return out, nil
}

func flowerSubagentSummaryFromSnapshot(snapshot subagentSnapshot) FlowerSubagentSummary {
	return FlowerSubagentSummary{
		Title: snapshot.Title, TitleStatus: string(snapshot.TitleStatus), TitleGeneration: snapshot.TitleGeneration,
		ParentThreadID: snapshot.ParentThreadID, ThreadID: snapshot.ThreadID,
		TaskName: snapshot.TaskName, TaskDescription: snapshot.TaskDescription,
		ContextMode: snapshot.ContextMode, Status: snapshot.Status,
		LastMessage: snapshot.LastMessagePreview, WaitingPrompt: snapshot.WaitingPrompt, QueuedInputs: snapshot.QueuedInputs,
		CanSendInput: snapshot.CanSendInput, CanInterrupt: snapshot.CanInterrupt, CanClose: snapshot.CanClose,
		CreatedAtUnixMs: snapshot.CreatedAtMS, UpdatedAtUnixMs: snapshot.UpdatedAtMS,
	}
}

func (service *Service) publishFlowerChildChange(ctx context.Context, endpointID, parentThreadID, childThreadID string) error {
	audience, ok := service.pluginEventAudience(parentThreadID)
	if !ok {
		return nil
	}
	service.flowerChildPublishMu.Lock()
	defer service.flowerChildPublishMu.Unlock()
	service.mu.Lock()
	var reader *flowerLiveSubscriber
	for _, subscriber := range service.flowerLiveSubscribers {
		if subscriber.readsFlowerParent(endpointID, parentThreadID) && subscriber.acceptsPluginAudience(audience) {
			reader = subscriber
			break
		}
	}
	service.mu.Unlock()
	if reader == nil {
		return nil
	}
	parent := identity.ThreadID(parentThreadID)
	child := identity.ThreadID(childThreadID)
	summaries, ok := service.threadRuntime.(flruntime.ThreadScopedSummaryReader)
	if !ok {
		return flruntime.ErrUnsupportedStoreCapability
	}
	counter, ok := service.threadRuntime.(flruntime.ThreadReadingChildCountReader)
	if !ok {
		return flruntime.ErrUnsupportedStoreCapability
	}
	meta := session.Meta{UserPublicID: reader.userPublicID, EndpointID: endpointID, NamespacePublicID: reader.namespacePublicID, ChannelID: reader.channelID}
	scope, err := flowerQueryScope(&meta, parentThreadID)
	if err != nil {
		return err
	}
	scope, err = flowerReadingScope(reader.observerContext, scope, parentThreadID)
	if err != nil {
		return err
	}
	change := FlowerChildChange{ThreadID: childThreadID}
	summary, err := summaries.ScopedSummary(ctx, flruntime.ThreadScope{ParentID: &parent}, child)
	if err == nil {
		if summary.ID != child || summary.ParentThreadID != parent {
			return flruntime.ErrAuthorityCorrupt
		}
		item := flowerSubagentSummaryFromSnapshot(subagentSnapshotFromSummary(summary))
		change.Summary = &item
	} else if !errors.Is(err, flruntime.ErrThreadNotFound) {
		return err
	}
	change.Count, err = counter.ReadPublishedChildCount(ctx, scope, parent)
	if err != nil {
		return err
	}
	service.broadcastFlowerChildChange(endpointID, parentThreadID, audience, change)
	return nil
}

func (service *Service) GetFlowerSubagentDetail(ctx context.Context, meta *session.Meta, parentThreadID, childThreadID string) (*FlowerSubagentDetailResponse, error) {
	return service.GetFlowerSubagentHistory(ctx, meta, parentThreadID, childThreadID, FlowerHistoryRequest{})
}

func (service *Service) GetFlowerSubagentHistory(ctx context.Context, meta *session.Meta, parentThreadID, childThreadID string, input FlowerHistoryRequest) (*FlowerSubagentDetailResponse, error) {
	if service == nil {
		return nil, errors.New("nil service")
	}
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	parentThreadID, childThreadID = strings.TrimSpace(parentThreadID), strings.TrimSpace(childThreadID)
	if parentThreadID == "" || childThreadID == "" || strings.TrimSpace(meta.EndpointID) == "" {
		return nil, errors.New("invalid request")
	}
	if _, scoped := pluginScope(ctx); scoped {
		if settings, err := service.threadSettingsForRead(ctx, meta, parentThreadID); err != nil || settings == nil {
			if err == nil {
				err = sql.ErrNoRows
			}
			return nil, err
		}
	} else {
		if err := service.requireInteractiveThreadAuthority(ctx, meta.EndpointID, parentThreadID); err != nil {
			return nil, err
		}
	}
	scope, settings, err := service.flowerHistoryAccess(ctx, meta, childThreadID)
	if errors.Is(err, flruntime.ErrThreadNotFound) {
		return nil, sql.ErrNoRows
	}
	if err != nil {
		return nil, err
	}
	if settings.ParentThreadID != parentThreadID {
		return nil, sql.ErrNoRows
	}
	input.ParentThreadID = parentThreadID
	view, window, err := service.readFlowerHistoryForObserver(ctx, meta, scope, input, flowerHistoryWindowInput(identity.ThreadID(childThreadID), input))
	if err != nil {
		return nil, err
	}
	if window == nil || window.Summary == nil || window.Summary.ID.String() != childThreadID || window.Summary.ParentThreadID.String() != parentThreadID {
		return nil, sql.ErrNoRows
	}
	projection, err := flowerCurrentContextProjection(view)
	if err != nil {
		return nil, err
	}
	snapshot := subagentSnapshotFromThread(*window.Summary, view)
	if !input.ReadingTail {
		view.Items, err = service.hydrateActivityTargets(ctx, meta, childThreadID, view.Items)
		if err != nil {
			return nil, err
		}
	}
	evidence, err := service.flowerHistoryComputerEvidence(ctx, scope, view, window)
	if err != nil {
		return nil, err
	}
	projection.omitDecoratedCompactions(window)
	if window != nil && window.canRetry == nil {
		window.canRetry = service.flowerViewRetry(ctx, meta, view)
	}
	return &FlowerSubagentDetailResponse{Window: window, ComputerEvidence: evidence,
		ModelContext: projection.ModelContext, ContextUsage: projection.Usage,
		ContextCompactions: projection.Compactions, TimelineDecorations: projection.Decorations,
		Summary: flowerSubagentSummaryFromSnapshot(snapshot),
		Current: view,
	}, nil
}

func subagentTargetNotFound(parentID, target, action string) map[string]any {
	out := subagentBoundedResult(action, nil)
	out["status"] = "not_found"
	out["parent_thread_id"] = strings.TrimSpace(parentID)
	out["target"] = target
	out["requested_count"], out["found_count"], out["missing_count"] = 1, 0, 1
	out["recovery_action"] = subagentActionList
	out["message"] = "The target is not a child of the current thread. No action was taken. List the current thread's children before choosing a target; inherited history does not transfer child ownership. Spawn a new child explicitly if the work is still needed."
	if action == subagentActionSendInput {
		out["accepted"] = false
	} else {
		out["closed"], out["stopped"] = false, false
	}
	return out
}

func subagentBoundedResult(action string, items []map[string]any) map[string]any {
	return map[string]any{"status": "ok", "action": action, "items": boundedSubagentItems(items)}
}

func boundedSubagentItems(items []map[string]any) []map[string]any {
	if items == nil {
		return []map[string]any{}
	}
	if len(items) > 200 {
		items = items[:200]
	}
	return items
}

func boundedSubagentStatusItems(snapshots []subagentSnapshot) []map[string]any {
	items := make([]map[string]any, 0, len(snapshots))
	for _, snapshot := range snapshots {
		items = append(items, boundedSubagentItem(subagentSnapshotPayload(snapshot)))
	}
	return items
}

func boundedSubagentItem(item map[string]any) map[string]any {
	if item == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(item))
	for key, value := range item {
		out[key] = value
	}
	for _, key := range []string{"last_message_preview", "waiting_prompt", "task_description"} {
		out[key] = truncateRunes(strings.TrimSpace(anyToString(out[key])), 600)
	}
	return out
}

func subagentTimeoutDecision(args map[string]any) (int, int, string) {
	requested := parseIntArg(args, "timeout_ms", 0)
	if requested <= 0 {
		return requested, subagentDefaultTimeoutMS, "default"
	}
	if requested > subagentMaxTimeoutMS {
		return requested, subagentMaxTimeoutMS, "clamped"
	}
	return requested, requested, "requested"
}

func normalizeSubagentContextMode(raw string) string {
	if strings.EqualFold(strings.TrimSpace(raw), subagentContextModeFullHistory) {
		return subagentContextModeFullHistory
	}
	return subagentContextModeMissionOnly
}

func isSubagentTerminalStatus(status string) bool {
	switch strings.TrimSpace(status) {
	case subagentStatusCompleted, subagentStatusFailed, subagentStatusCanceled, subagentStatusTimedOut:
		return true
	default:
		return false
	}
}

func subagentSnapshotPayload(snapshot subagentSnapshot) map[string]any {
	payload := map[string]any{
		"id": snapshot.ThreadID, "thread_id": snapshot.ThreadID,
		"context_mode": snapshot.ContextMode, "task_name": snapshot.TaskName,
		"task_description": snapshot.TaskDescription, "status": snapshot.Status, "attention": snapshot.Attention,
		"last_message_preview": snapshot.LastMessagePreview, "waiting_prompt": snapshot.WaitingPrompt,
		"queued_inputs": snapshot.QueuedInputs, "parent_thread_id": snapshot.ParentThreadID,
		"parent_turn_id": snapshot.ParentTurnID, "latest_turn_id": snapshot.LatestTurnID,
		"started_at_ms": snapshot.CreatedAtMS, "created_at_ms": snapshot.CreatedAtMS,
		"updated_at_ms": snapshot.UpdatedAtMS, "closed": snapshot.Closed,
		"can_send_input": snapshot.CanSendInput, "can_interrupt": snapshot.CanInterrupt,
		"can_close": snapshot.CanClose,
	}
	if snapshot.Failure != nil {
		payload["failure"] = map[string]any{
			"code": string(snapshot.Failure.Code), "message": snapshot.Failure.Message,
		}
	}
	return payload
}

func subagentListPayload(snapshot subagentSnapshot) map[string]any {
	payload := subagentSnapshotPayload(snapshot)
	item := map[string]any{
		"thread_id": payload["thread_id"], "task_name": payload["task_name"],
		"task_description": payload["task_description"],
		"context_mode":     payload["context_mode"], "status": payload["status"], "attention": payload["attention"],
		"updated_at_ms": payload["updated_at_ms"], "last_message_preview": payload["last_message_preview"],
		"can_send_input": payload["can_send_input"], "can_interrupt": payload["can_interrupt"],
		"can_close": payload["can_close"],
	}
	if failure, exists := payload["failure"]; exists {
		item["failure"] = failure
	}
	return item
}

func subagentModelStatusCounts(items []map[string]any) map[string]int {
	out := map[string]int{}
	for _, item := range items {
		out[strings.TrimSpace(anyToString(item["status"]))]++
	}
	return out
}

func timeUnixMS(value time.Time) int64 {
	if value.IsZero() {
		return 0
	}
	return value.UnixMilli()
}

func subagentCloseOperationID(parentThreadID, childThreadID, reason, seed string) string {
	return subagentStableID("subagent_close_", parentThreadID, childThreadID, reason, seed)
}

func subagentPublicationID(parentThreadID, parentTurnID, toolCallID string) (string, error) {
	if strings.TrimSpace(parentThreadID) == "" || strings.TrimSpace(parentTurnID) == "" || strings.TrimSpace(toolCallID) == "" {
		return "", errors.New("SubAgent publication identity is incomplete")
	}
	return subagentStableID("subagent_publication_", parentThreadID, parentTurnID, toolCallID), nil
}

func subagentInputRequestID(parentThreadID, childThreadID, toolCallID string) (string, error) {
	if strings.TrimSpace(parentThreadID) == "" || strings.TrimSpace(childThreadID) == "" || strings.TrimSpace(toolCallID) == "" {
		return "", errors.New("SubAgent input request identity is incomplete")
	}
	return subagentStableID("subagent_input_", parentThreadID, childThreadID, toolCallID), nil
}

func subagentStableID(prefix string, values ...string) string {
	for index := range values {
		values[index] = strings.TrimSpace(values[index])
	}
	sum := sha256.Sum256([]byte(strings.Join(values, "\x00")))
	return prefix + hex.EncodeToString(sum[:18])
}
