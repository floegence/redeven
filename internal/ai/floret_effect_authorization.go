package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	aitools "github.com/floegence/redeven/internal/ai/tools"
)

type floretEffectAuthorizationKey struct {
	ThreadID     string
	TurnID       string
	RunID        string
	ToolCallID   string
	ArgumentHash string
}

type floretEffectAuthorizationRegistry struct {
	mu               sync.Mutex
	active           map[floretEffectAuthorizationKey]*floretEffectAuthorizationEntry
	workspacePermits map[floretEffectAuthorizationKey]*workspaceReviewPermit
}

type floretEffectAuthorizationEntry struct {
	snapshot        PermissionSnapshot
	effectAttemptID string
	consumed        bool
}

func newFloretEffectAuthorizationRegistry() *floretEffectAuthorizationRegistry {
	return &floretEffectAuthorizationRegistry{active: make(map[floretEffectAuthorizationKey]*floretEffectAuthorizationEntry)}
}

func (r *floretEffectAuthorizationRegistry) authorize(req flruntime.EffectAuthorizationRequest, snapshot PermissionSnapshot) (func(), error) {
	if r == nil {
		return nil, errors.New("floret effect authorization registry is unavailable")
	}
	key := floretEffectAuthorizationKey{
		ThreadID: strings.TrimSpace(string(req.ThreadID)), TurnID: strings.TrimSpace(string(req.TurnID)),
		RunID: strings.TrimSpace(string(req.RunID)), ToolCallID: strings.TrimSpace(req.ToolCallID),
		ArgumentHash: strings.TrimSpace(req.ArgumentHash),
	}
	effectAttemptID := strings.TrimSpace(req.EffectAttemptID)
	if key.ThreadID == "" || key.TurnID == "" || key.RunID == "" || key.ToolCallID == "" || key.ArgumentHash == "" || effectAttemptID == "" || !permissionSnapshotActive(snapshot) {
		return nil, errors.New("floret effect authorization identity is incomplete")
	}
	entry := &floretEffectAuthorizationEntry{snapshot: snapshot, effectAttemptID: effectAttemptID}
	r.mu.Lock()
	if _, exists := r.active[key]; exists {
		r.mu.Unlock()
		return nil, errors.New("floret effect authorization is already active")
	}
	r.active[key] = entry
	r.mu.Unlock()
	return func() {
		r.mu.Lock()
		delete(r.active, key)
		r.mu.Unlock()
	}, nil
}

func (r *floretEffectAuthorizationRegistry) snapshotForInvocation(inv fltools.Invocation[map[string]any]) (PermissionSnapshot, string, error) {
	if r == nil {
		return PermissionSnapshot{}, "", errors.New("floret effect authorization registry is unavailable")
	}
	key := floretEffectAuthorizationKey{
		ThreadID: strings.TrimSpace(string(inv.ThreadID)), TurnID: strings.TrimSpace(string(inv.TurnID)), RunID: strings.TrimSpace(string(inv.RunID)),
		ToolCallID: strings.TrimSpace(inv.CallID), ArgumentHash: floretEffectArgumentHash(inv.RawArgs),
	}
	r.mu.Lock()
	entry, ok := r.active[key]
	if ok && !entry.consumed {
		entry.consumed = true
	} else {
		ok = false
	}
	r.mu.Unlock()
	if !ok || entry == nil || !permissionSnapshotActive(entry.snapshot) || strings.TrimSpace(entry.effectAttemptID) == "" {
		return PermissionSnapshot{}, "", errors.New("floret effect authorization proof is unavailable")
	}
	return entry.snapshot, entry.effectAttemptID, nil
}

func floretEffectArgumentHash(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:])
}

func floretEffectAuthorizationGateForRun(r *run) flruntime.EffectAuthorizationGate {
	if r == nil {
		return nil
	}
	return flruntime.EffectAuthorizationGateFunc(r.dispatchFloretEffect)
}

func (r *run) dispatchFloretEffect(ctx context.Context, req flruntime.EffectAuthorizationRequest, effect flruntime.AuthorizedEffect) (flruntime.EffectDispatchResult, error) {
	if r == nil || effect == nil {
		return flruntime.EffectDispatchResult{}, errors.New("floret effect authorization is unavailable")
	}
	var result flruntime.EffectDispatchResult
	err := r.withAuthorizedFloretEffect(ctx, req, func(executionCtx context.Context, proof flruntime.EffectAuthorizationProof) error {
		var dispatchErr error
		result, dispatchErr = effect(executionCtx, proof)
		return dispatchErr
	})
	return result, err
}

func (r *run) withAuthorizedFloretEffect(ctx context.Context, req flruntime.EffectAuthorizationRequest, dispatch func(context.Context, flruntime.EffectAuthorizationProof) error) error {
	if r != nil && r.pluginFlower != nil && (r.pluginFlower.hostAgent || r.pluginFlower.scope.SharedThread != "") {
		return errors.New("shared conversation access does not grant tool execution")
	}
	if r == nil || dispatch == nil {
		return errors.New("floret effect authorization is unavailable")
	}
	if err := r.requireExecutionOpen(); err != nil {
		return err
	}
	if err := validateFloretEffectAuthorizationRequest(req); err != nil {
		return err
	}
	if coordinator, err := r.projectCoordinator(ctx); err != nil {
		return err
	} else if coordinator {
		work, err := r.resolveFlowerWork(ctx)
		operation, known := coordinatorOperations[req.ToolName]
		if err != nil || work == nil || work.Binding.Kind != "project.role" || req.ToolName != "user_ask" && (!known || !flowerWorkToolAllowed(work, operation) || !r.allowsBuiltinCapability(operation)) {
			return ErrProjectThreadScope
		}
	}
	currentSnapshot, err := floretEffectAuthorizationContext(ctx, r, req)
	if err != nil {
		return err
	}
	if g := r.host.workspaceGrants; g != nil {
		boundary := g.boundary(r.workspaceAuthority())
		if !boundary.TryRLock() {
			return ErrThreadBusy
		}
		release := sync.OnceFunc(boundary.RUnlock)
		defer release()
		if req.ToolName == "terminal_exec" {
			ctx = context.WithValue(ctx, launchRouteKey{}, g.network.Route())
			ctx = context.WithValue(ctx, releaseLaunchBoundaryKey{}, release)
		}
		if stamp := req.HostContext[sandboxRevisionKey]; stamp != "" && stamp != g.stamp(boundary) {
			return errors.New("sandbox permissions changed before execution")
		}
		if r.product.currentSettings != nil {
			live, _, err := r.liveThreadPermissions(ctx)
			if err != nil {
				return err
			}
			if live != currentSnapshot.PermissionType && (sandboxedPermission(live) || sandboxedPermission(currentSnapshot.PermissionType)) {
				return errors.New("sandbox mode changed before execution")
			}
		}
	}
	var review *workspaceReviewPermit
	if currentSnapshot.PermissionType == FlowerPermissionAutoApproval && (req.ToolName == "terminal_exec" || reviewableFile(req.ToolName)) {
		key := floretEffectAuthorizationKey{req.ThreadID.String(), req.TurnID.String(), req.RunID.String(), req.ToolCallID, req.ArgumentHash}
		auth := r.effectAuthorizations
		auth.mu.Lock()
		review = auth.workspacePermits[key]
		delete(auth.workspacePermits, key)
		auth.mu.Unlock()
		if review != nil {
			ctx = context.WithValue(ctx, workspaceReviewKey{}, review)
		} else if slices.ContainsFunc(req.Resources, func(ref fltools.ResourceRef) bool { return ref.Kind == "review_reason" }) {
			return errors.New("one-time review expired")
		}
	}
	if err := validateFloretEffectRequestAgainstSnapshot(req, currentSnapshot, review); err != nil {
		return err
	}
	if bundledSkillRead(req, currentSnapshot) {
		ctx = context.WithValue(ctx, bundledSkillOnlyKey{}, true)
	}
	authorityThreadID := strings.TrimSpace(req.HostContext[floretToolHostContextAuthorityThreadIDKey])
	if authorityThreadID == "" {
		return errors.New("floret effect permission authority is missing")
	}
	if req.Permission.Mode == fltools.PermissionDeny {
		return &aitools.ToolError{Code: aitools.ErrorCodePermissionDenied, Message: "permission denied: tool unavailable for invocation permission policy"}
	}
	if err := r.authorizePluginFlower(ctx); err != nil {
		return err
	}
	if err := r.authorizeAutomationInvocation(ctx, req); err != nil {
		return err
	}
	// Floret settles the canonical approval. The live sandbox revision above
	// also constrains an invocation that waited for consent.
	policyRevision := floretEffectPolicyRevision(authorityThreadID, currentSnapshot)
	releaseAuthorization := func() {}
	if !isFloretNativeTool(req.ToolName) {
		releaseAuthorization, err = r.effectAuthorizations.authorize(req, currentSnapshot)
		if err != nil {
			return err
		}
	}
	executionContext, releaseExecution, err := r.beginExecutionAdmission(ctx)
	if err != nil {
		releaseAuthorization()
		return err
	}
	defer releaseExecution()
	// The effect may access the working tree. A provider stream only needs
	// the execution lifetime and can run concurrently with a fork snapshot.
	releaseFiles, err := r.taskFiles.acquire(executionContext, r.threadID)
	if err != nil {
		releaseAuthorization()
		return err
	}
	defer releaseFiles()
	proof := flruntime.EffectAuthorizationProof{
		EffectAttemptID: req.EffectAttemptID, RequestFingerprint: req.RequestFingerprint,
		ThreadID: req.ThreadID, TurnID: req.TurnID, RunID: req.RunID, ToolCallID: req.ToolCallID,
		PolicyRevision: policyRevision,
		AuditReference: "permission_snapshot:" + strings.TrimSpace(currentSnapshot.SnapshotID) + "/effect:" + strings.TrimSpace(req.EffectAttemptID),
		AuditHash:      floretEffectAuditHash(req, currentSnapshot, policyRevision, ""), AuthorizedAt: time.Now(),
	}
	if err := context.Cause(executionContext); err != nil {
		releaseAuthorization()
		return err
	}
	if req.ToolName == "computer_select_target" {
		ref := ""
		for _, resource := range req.Resources {
			if resource.Kind == "computer_candidate" {
				if ref != "" {
					releaseAuthorization()
					return errors.New("ambiguous computer candidate")
				}
				ref = resource.Value
			}
		}
		if ref == "" {
			releaseAuthorization()
			return errors.New("computer candidate is missing")
		}
		executionContext = context.WithValue(executionContext, computerAuthorizedCandidateKey{}, ref)
	}
	if isComputerUseTool(req.ToolName) && !isComputerManagementTool(req.ToolName) {
		var targetID string
		for _, resource := range req.Resources {
			if resource.Kind == "computer_target" {
				if targetID != "" {
					releaseAuthorization()
					return errors.New("ambiguous computer effect target")
				}
				targetID = resource.Value
			}
		}
		if targetID == "" {
			releaseAuthorization()
			return errors.New("computer effect target is missing")
		}
		executionContext = context.WithValue(executionContext, computerAuthorizedTargetKey{}, targetID)
		if req.ToolName == "browser_navigate" {
			for _, resource := range req.Resources {
				if resource.Kind == "url" {
					executionContext = context.WithValue(executionContext, computerAuthorizedNavigationKey{}, resource.Value)
				}
			}
		}
	}
	if sandboxedPermission(currentSnapshot.PermissionType) && req.ToolName == "terminal_exec" {
		for _, resource := range req.Resources {
			if resource.Kind == "working_directory" {
				executionContext = context.WithValue(executionContext, workspaceCommandKey{}, resource.Value)
			}
		}
	}
	if req.ToolName == "file_search" || (review != nil && reviewableFile(req.ToolName)) {
		var scope runPathScope
		if req.ToolName == "file_search" {
			scope, err = r.runPathScope()
			if err != nil {
				releaseAuthorization()
				return mapToolCwdError(err)
			}
		} else {
			scope, err = r.workspaceScope(append(r.host.workspaceGrants.list(r.workspaceOwner()), review.extra...))
			if err != nil || !review.valid(executionContext, r, req.TurnID, scope, scope.WorkingDirAbs) {
				releaseAuthorization()
				return errors.New("file authorization changed before execution")
			}
			scope.OverwriteTargets = review.overwrites
		}
		scope.ReviewedTargets = reviewedFileTargets(req.Resources)
		if len(scope.ReviewedTargets) == 0 {
			releaseAuthorization()
			return errors.New("missing file review targets")
		}
		executionContext = context.WithValue(executionContext, reviewedFileScopeKey{}, scope)
	}
	if req.ToolName == "file_apply_patch" && !r.shouldRouteTargetTool(req.ToolName) {
		executionContext = context.WithValue(executionContext, authorizedPatchResourcesKey{}, slices.DeleteFunc(slices.Clone(req.Resources), func(ref fltools.ResourceRef) bool { return ref.Kind != "file" }))
	}
	if r.pluginFlower != nil {
		executionContext = context.WithValue(executionContext, pluginFlowerInvocationKey{}, r.pluginFlower.authority)
		executionContext = context.WithValue(executionContext, pluginConversationScopeKey{}, r.pluginFlower.scope)
	}
	dispatchErr := dispatch(executionContext, proof)
	releaseAuthorization()
	return dispatchErr
}

func validateFloretEffectAuthorizationRequest(req flruntime.EffectAuthorizationRequest) error {
	if strings.TrimSpace(req.EffectAttemptID) == "" || strings.TrimSpace(req.RequestFingerprint) == "" ||
		strings.TrimSpace(string(req.ThreadID)) == "" || strings.TrimSpace(string(req.TurnID)) == "" ||
		strings.TrimSpace(string(req.RunID)) == "" || strings.TrimSpace(req.ToolCallID) == "" ||
		strings.TrimSpace(req.ToolName) == "" || strings.TrimSpace(req.ArgumentHash) == "" {
		return errors.New("floret effect authorization request identity is incomplete")
	}
	if req.Permission.Mode != fltools.PermissionAllow && req.Permission.Mode != fltools.PermissionAsk && req.Permission.Mode != fltools.PermissionDeny {
		return errors.New("floret effect authorization request has invalid permission mode")
	}
	return nil
}

func floretEffectAuthorizationContext(ctx context.Context, base *run, req flruntime.EffectAuthorizationRequest) (PermissionSnapshot, error) {
	ownerThreadID := strings.TrimSpace(string(req.ThreadID))
	ownerRunID := strings.TrimSpace(string(req.RunID))
	if childThreadID := strings.TrimSpace(req.HostContext[subagentToolHostContextChildThreadIDKey]); childThreadID != "" {
		if ownerThreadID != childThreadID {
			return PermissionSnapshot{}, errors.New("floret child effect thread identity mismatch")
		}
		ownerRunID = strings.TrimSpace(req.HostContext[subagentToolHostContextChildRunIDKey])
	}
	snapshot, err := base.loadFloretPermissionSnapshot(ctx, req.HostContext, ownerThreadID, ownerRunID)
	if err != nil {
		return PermissionSnapshot{}, err
	}
	if _, err := floretEffectAuthorizationRunContext(ctx, base, req, snapshot); err != nil {
		return PermissionSnapshot{}, err
	}
	return snapshot, nil
}

type bundledSkillOnlyKey struct{}

func bundledSkillRead(req flruntime.EffectAuthorizationRequest, snapshot PermissionSnapshot) bool {
	return req.ToolName == "skill_use" && snapshot.PermissionType == FlowerPermissionApprovalRequired && req.Permission.Mode == fltools.PermissionAllow
}

func validateFloretEffectRequestAgainstSnapshot(req flruntime.EffectAuthorizationRequest, snapshot PermissionSnapshot, review *workspaceReviewPermit) error {
	policy, ok := snapshot.ToolPolicies[strings.TrimSpace(req.ToolName)]
	if !ok || !stringSliceContains(snapshot.FloretToolNames, req.ToolName) {
		return errors.New("floret effect tool is absent from its invocation permission snapshot")
	}
	decision := policy.ApprovalDecision
	// Unconfirmed reads are restricted to embedded instructions at activation.
	if decision == ApprovalDecisionAsk && bundledSkillRead(req, snapshot) {
		decision = ApprovalDecisionAllow
	}
	if review != nil {
		if snapshot.PermissionType != FlowerPermissionAutoApproval || review.tool != req.ToolName || req.ArgumentHash != floretEffectArgumentHash(req.Arguments) || decision != ApprovalDecisionAllow {
			return errors.New("workspace review does not match effect")
		}
		if !review.automatic() {
			decision = ApprovalDecisionAsk
		}
	}
	if sandboxedPermission(snapshot.PermissionType) && req.ToolName == "terminal_exec" {
		var args map[string]any
		if err := json.Unmarshal([]byte(req.Arguments), &args); err != nil {
			return err
		}
		if hasAccessRequest(args) && snapshot.PermissionType != FlowerPermissionAutoApproval {
			return sandboxDenied()
		}
		grants, host := terminalAccess(args)
		if host {
			if review != nil || len(grants) > 0 || anyToString(args["stdin"]) != "" || strings.TrimSpace(anyToString(args["access_reason"])) == "" {
				return sandboxDenied()
			}
			decision = ApprovalDecisionAsk
		} else if len(grants) > 0 && (review == nil || !slices.Equal(grants, review.extra)) {
			return errors.New("workspace permit does not match the requested effect")
		}
	}
	if req.Permission.Mode != floretPermissionMode(decision) {
		return errors.New("floret effect permission mode differs from its invocation permission snapshot")
	}
	return nil
}

func floretEffectPolicyRevision(authorityThreadID string, snapshot PermissionSnapshot) string {
	sum := sha256.Sum256([]byte(strings.Join([]string{
		strings.TrimSpace(authorityThreadID), permissionTypeString(snapshot.PermissionType), strings.TrimSpace(snapshot.SnapshotHash),
	}, "\x00")))
	return "permission-v2:" + hex.EncodeToString(sum[:])
}

func floretEffectAuditHash(req flruntime.EffectAuthorizationRequest, snapshot PermissionSnapshot, policyRevision string, approvalID string) string {
	sum := sha256.Sum256([]byte(strings.Join([]string{
		strings.TrimSpace(req.EffectAttemptID), strings.TrimSpace(req.RequestFingerprint), strings.TrimSpace(req.ArgumentHash),
		strings.TrimSpace(snapshot.SnapshotID), strings.TrimSpace(snapshot.SnapshotHash), strings.TrimSpace(policyRevision), strings.TrimSpace(approvalID),
	}, "\x00")))
	return hex.EncodeToString(sum[:])
}
