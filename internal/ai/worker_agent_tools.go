package ai

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

func (r *run) delegateProjectWorker(ctx context.Context, toolID, toolName string, args map[string]any) (result map[string]any, dispatchErr error) {
	if r == nil || r.host.workerAgents == nil || r.host.projectThreads == nil || r.threadRuntime == nil {
		return nil, errors.New("Project Worker Agent execution is unavailable")
	}
	if snapshot, ok := toolAuthorizationSnapshotFromContext(ctx); !ok || snapshot.PermissionType != FlowerPermissionFullAccess {
		return nil, errors.New("Project Worker Agent execution requires a full-access Redi thread")
	}
	resolved, err := r.resolveWorkSnapshot(ctx)
	work := resolved.work
	runID, threadID, turnID := r.floretCanonicalIdentity()
	if err != nil || runID == "" || turnID == "" || threadID != r.threadID || !r.workerInteractionAllowed() || r.subagentDepth != 0 || r.toolTargetPolicy.requiresExplicitTarget() || resolved.role == nil || work.Binding.ThreadID != threadID || threadID != r.host.authorityThreadID {
		return nil, errors.New("Worker delegation is available only to a configured Project Role Redi thread")
	}
	meta := r.sessionMeta
	if meta == nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) || meta.EndpointID != r.endpointID {
		return nil, errors.New("Environment write and execute permissions are required to start a Worker Agent")
	}
	authorization, ok := floretToolExecutionAuthorizationFromContext(ctx, toolID, toolName)
	if !ok || authorization.effectAttemptID == "" || authorization.decision != ApprovalDecisionAllow || !authorization.approvalSatisfied {
		return nil, errors.New("Worker delegation lacks an authorized Redi effect attempt")
	}
	input, goal, criteria, err := decodeWorkerDispatch(toolName, args)
	if err != nil {
		return nil, err
	}
	workerID := strings.TrimSpace(input.WorkerID)
	if _, specified := args["worker_agent_id"]; specified && (workerID == "" || !slices.Contains(work.Profile.WorkerAgents, workerID)) {
		return nil, errors.New("Worker Agent is not selected for this Project Role")
	}
	task := strings.TrimSpace(input.Task)
	if task == "" || len(task) > workerAgentMaxTaskBytes {
		return nil, errors.New("Worker task must contain 1 to 24576 bytes")
	}
	repositoryID := strings.TrimSpace(input.RepositoryID)
	withoutDirectory := repositoryID == ""
	owner := meta.PersonalOwner()
	binding := *resolved.role
	if binding.Archived {
		return nil, errors.New("Project Role Worker selection is unavailable or has changed")
	}
	if !flowerWorkToolAllowed(work, toolName) || !r.allowsBuiltinCapability(toolName) {
		return nil, ErrProjectThreadScope
	}
	if r.host.workerAgents.store == nil || toolName == "worker_continue" && input.WorkItemID == "" {
		return nil, errors.New("a linked work_item_id is required before dispatch")
	}
	var directory string
	if !withoutDirectory {
		repositories, err := r.workerRepositories(ctx, owner, binding.ProjectID)
		index := slices.IndexFunc(repositories, func(repo projects.Repository) bool { return repo.ID == repositoryID })
		if err != nil || index < 0 {
			return nil, errors.New("Worker working directory is not a registered repository in this Project")
		}
		directory = repositories[index].Path
	}
	if toolName == "worker_start" {
		if binding.WorkItemID != "" || binding.Delivery || developmentRequest(meta) != "" {
			return nil, ErrProjectThreadScope
		}
		input.WorkItemID, err = r.host.workerAgents.store.OpenConversationWork(ctx, owner, binding.ProjectID, binding.RoleID, threadID, repositoryID, goal, criteria, authorization.effectAttemptID)
		if err != nil {
			return nil, err
		}
		defer func() {
			if dispatchErr != nil {
				dispatchErr = fmt.Errorf("work_item_id=%s recorded; check its state before any further action, do not recreate or replay: %w", input.WorkItemID, dispatchErr)
			}
		}()
	}
	item, err := r.host.workerAgents.store.ConversationItem(ctx, owner, binding.ProjectID, binding.RoleID, threadID, input.WorkItemID)
	if err != nil || item.RepositoryID != repositoryID {
		return nil, errors.New("use an exact linked work_item_id and its repository; follow existing work before delegating")
	}
	inputs := input.nativeWorkerScope
	hasInputs := len(inputs.Materials) > 0 || len(inputs.Resources) > 0 || inputs.Web || len(inputs.Extensions) > 0
	var reason string
	workerModel := item.WorkerModel
	var routeRevision *int64
	if item.Editing || item.ReturnedDigest != strings.TrimSpace(input.ReturnedDigest) {
		return nil, errors.New("the user is editing or returned a different snapshot; inspect the current item and report before requesting a follow-up")
	}
	if item.LastRun != strings.TrimSpace(input.PreviousRunID) || item.Status == "running" || item.Status == "accepted" || item.Status == "unknown" || item.Status == "verified" {
		return nil, fmt.Errorf("worker was not newly admitted; inspect the latest attempt before continuing, do not replay: %w", projects.ErrConflict)
	}
	var execute nativeWorkerTask
	if withoutDirectory && (binding.Delivery || item.Scope != nil || item.Children != 0 || developmentRequest(meta) != "") {
		return nil, ErrProjectThreadScope
	}
	if hasInputs && (item.Scope != nil || binding.Delivery || developmentRequest(meta) != "") {
		return nil, ErrProjectThreadScope
	}
	if item.Scope != nil {
		if workerID != "" && workerID != item.Scope.Worker {
			return nil, projects.ErrConflict
		}
		workerID, reason = item.Scope.Worker, item.Scope.Reason
	} else {
		previous := ""
		if item.LastRun != "" {
			latest, err := r.host.workerAgents.store.ThreadWorker(ctx, owner, binding.ProjectID, binding.RoleID, threadID, item.LastRun)
			if err != nil || !latest.Acknowledged || latest.Status == "unknown" {
				return nil, projects.ErrConflict
			}
			previous = latest.WorkerID
		}
		route, err := r.host.workerAgents.store.WorkerRoute(ctx, owner, binding.ProjectID, binding.RoleID, binding.RoleWorkers)
		if err != nil {
			return nil, err
		}
		routeRevision = &route.Revision
		if withoutDirectory && workerID == "" {
			workerID = previous
		}
		if (hasInputs || withoutDirectory) && workerID == "" {
			workerID = projects.NativeWorker
		}
		workerID, reason, err = r.host.workerAgents.delegationWorker(ctx, route, directory, r.stateDir, workerID, previous)
		if err != nil {
			return nil, err
		}
		if previous == "" {
			workerModel = route.WorkerModels[workerID]
		}
	}
	if hasInputs && workerID != projects.NativeWorker {
		return nil, errors.New("selected project inputs require an authorized Redi Worker")
	}
	if workerID == projects.NativeWorker {
		if workerModel == "" {
			workerModel = r.currentModelID
		}
		execute, err = r.nativeWorkerTask(ctx, binding, item, inputs, task, workerModel)
		if err != nil {
			return nil, err
		}
	}
	var authorize func(context.Context) error
	if developmentRequest(meta) != "" {
		if item.LastRun != "" || r.checkDevelopment(ctx) != nil {
			return nil, projects.ErrConflict
		}
		authorize = r.checkDevelopment
	}
	workID, err := r.host.workerAgents.Start(workerAgentStartRequest{
		VerificationCommand: strings.TrimSpace(input.VerificationCommand),
		WorkItemID:          item.ID, Predecessor: strings.TrimSpace(input.PreviousRunID), ReturnedDigest: item.ReturnedDigest,
		Runtime: r.threadRuntime, SessionMeta: meta, ProjectID: binding.ProjectID,
		RoleID: binding.RoleID, RoleName: binding.RoleName,
		RoleWorkers: append([]string(nil), binding.RoleWorkers...), ThreadID: r.host.authorityThreadID,
		EndpointID: meta.EndpointID,
		RunID:      runID, TurnID: turnID, ToolID: toolID, ToolName: toolName, WorkerID: workerID, Task: task,
		RepositoryID: repositoryID, WorkingDir: directory, Native: execute, StateDir: r.stateDir, EffectAttemptID: authorization.effectAttemptID,
		ExecutionContext: ctx, AuthorizeDevelopment: authorize, RouteRevision: routeRevision, WorkerModel: workerModel,
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"work_item_id": item.ID, "work_id": workID, "worker_agent_id": workerID, "worker_model": workerModel, "route_reason": reason, "repository_id": repositoryID, "status": "accepted", "instruction": "End the turn after all requested independent assignments. The runtime will deliver the report; do not poll.", "project_id": binding.ProjectID, "role_id": binding.RoleID, "thread_id": binding.ThreadID}, nil
}

func (r *run) workerRepositories(ctx context.Context, owner session.PersonalDataOwner, projectID string) ([]projects.Repository, error) {
	return eligibleWorkerRepositories(ctx, r.host.workerAgents.store, r.scope, r.stateDir, owner, projectID)
}

func eligibleWorkerRepositories(ctx context.Context, store *projects.Store, scope *filesystemscope.Registry, stateDir string, owner session.PersonalDataOwner, projectID string) ([]projects.Repository, error) {
	if store == nil || scope == nil {
		return nil, errors.New("repository scope unavailable")
	}
	all, err := store.WorkerRepositories(ctx, owner, projectID)
	if err != nil {
		return nil, err
	}
	var eligible []projects.Repository
	for _, repo := range all {
		resolved, err := scope.Resolve(repo.Path, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true, ForWrite: true})
		if err != nil || resolved.RealAbs != repo.Path || !resolved.Permissions.Read || repo.Path == filepath.Dir(repo.Path) || insideWorkerRepository(repo.Path, stateDir) || insideWorkerRepository(stateDir, repo.Path) {
			continue
		}
		blocked := slices.ContainsFunc(scope.PathContext().Roots, func(root filesystemscope.Root) bool {
			return insideWorkerRepository(repo.Path, root.PathReal) && (!root.Permissions.Read || !root.Permissions.Write)
		})
		if blocked || slices.ContainsFunc(all, func(other projects.Repository) bool {
			return repo.ID != other.ID && (insideWorkerRepository(repo.Path, other.Path) || insideWorkerRepository(other.Path, repo.Path))
		}) {
			continue
		}
		eligible = append(eligible, repo)
	}
	return eligible, nil
}

func (r *run) manageProjectWorker(ctx context.Context, meta *session.Meta, toolID, toolName string, args map[string]any) (map[string]any, error) {
	if r == nil || r.host.workerAgents == nil || r.host.projectThreads == nil {
		return nil, errors.New("Project Worker Agent execution is unavailable")
	}
	resolved, err := r.resolveWorkSnapshot(ctx)
	work := resolved.work
	if err != nil || !r.workerInteractionAllowed() || r.threadID != r.host.authorityThreadID || resolved.role == nil || work.Binding.ThreadID != r.threadID {
		return nil, errors.New("Worker management is available only to a Project Role Redi thread")
	}
	auth, ok := floretToolExecutionAuthorizationFromContext(ctx, toolID, toolName)
	if !ok || auth.effectAttemptID == "" || !auth.approvalSatisfied || auth.decision != ApprovalDecisionAllow || r.subagentDepth != 0 || meta == nil || !meta.CanRead || meta.EndpointID != r.endpointID {
		return nil, errors.New("Worker management lacks an authorized role invocation")
	}
	action := strings.TrimSpace(anyToString(args["action"]))
	_, hasAction := args["action"]
	switch toolName {
	case "work_lookup":
		if hasAction {
			return nil, projects.ErrInvalid
		}
		action = "list"
	case "worker_control":
		if action != "open" && action != "follow" && action != "note" && action != "cancel" && action != "accept" {
			return nil, errors.New("unsupported Worker management action")
		}
	case "worker_result":
		if hasAction {
			return nil, errors.New("unsupported Worker report action")
		}
		action = "read_output"
	default:
		return nil, errors.New("unsupported Worker tool")
	}
	if toolName != "worker_result" {
		snapshot, ok := toolAuthorizationSnapshotFromContext(ctx)
		if !ok || snapshot.PermissionType != FlowerPermissionFullAccess || !session.AllowsProcessLaunch(meta) {
			return nil, errors.New("work item management requires a full-access role with Environment write and execute permissions")
		}
	}
	if !flowerWorkToolAllowed(work, toolName) || !r.allowsBuiltinCapability(toolName) {
		return nil, ErrProjectThreadScope
	}
	if err := r.checkDevelopment(ctx); err != nil {
		return nil, err
	}
	if r.host.workerAgents.store == nil {
		return nil, projects.ErrMissing
	}
	itemID := strings.TrimSpace(anyToString(args["work_item_id"]))
	if action == "list" || action == "follow" || action == "note" || action == "open" {
		binding := resolved.role
		if binding.WorkItemID != "" || binding.Delivery || binding.Archived || developmentRequest(meta) != "" {
			return nil, ErrProjectThreadScope
		}
	}
	if action == "list" {
		if itemID != "" {
			if _, paged := args["offset"]; paged {
				return nil, projects.ErrInvalid
			}
			item, err := r.host.workerAgents.store.ConversationItem(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, itemID)
			if err != nil {
				return nil, err
			}
			item.Conversations = nil
			return map[string]any{"item": item}, nil
		}
		return r.host.workerAgents.store.RoleWorkPage(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, readInt64Field(args, "offset"))
	}
	if action == "follow" {
		if itemID == "" {
			return nil, ErrProjectThreadScope
		}
		item, err := r.host.workerAgents.store.FollowWork(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, itemID)
		if err != nil {
			return nil, err
		}
		item.Conversations = nil
		return map[string]any{"item": item, "instruction": "Linked, not launched. Wait for notification if running. Inspect the retained report before continuing."}, nil
	}
	if action == "open" {
		repo := anyToString(args["repository_id"])
		if repo != "" {
			choices, err := r.workerRepositories(ctx, meta.PersonalOwner(), work.Binding.Scope)
			if err != nil || !slices.ContainsFunc(choices, func(choice projects.Repository) bool { return choice.ID == repo }) {
				return nil, projects.ErrMissing
			}
		}
		id, err := r.host.workerAgents.store.OpenConversationWork(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, repo, anyToString(args["goal"]), anyToString(args["acceptance_criteria"]), auth.effectAttemptID)
		if err != nil {
			return nil, err
		}
		return map[string]any{"work_item_id": id, "repository_id": repo}, nil
	}
	workID := strings.TrimSpace(anyToString(args["work_id"]))
	if action == "accept" {
		item, err := r.host.workerAgents.store.WorkForAcceptance(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, itemID, workID)
		if err != nil {
			return nil, err
		}
		if err := r.checkDeliveryAcceptance(ctx, meta.PersonalOwner(), work.Binding.Scope, item, workID); err != nil {
			return nil, err
		}
		if err := r.checkDevelopment(ctx); err != nil {
			return nil, err
		}
		if err := r.host.workerAgents.store.AcceptConversationWork(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, item.ID, workID, anyToString(args["evidence"])); err != nil {
			return nil, err
		}
		return map[string]any{"work_item_id": item.ID, "verified": true}, nil
	}
	if workID == "" {
		return nil, errors.New("work_id is required")
	}
	record, err := r.host.workerAgents.store.ThreadWorker(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, workID)
	if err != nil {
		return nil, err
	}
	if itemID != "" && record.WorkItemID != itemID {
		return nil, projects.ErrConflict
	}
	switch action {
	case "note":
		if err := r.host.workerAgents.store.AddWorkerReviewNote(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, workID, auth.effectAttemptID, anyToString(args["note"])); err != nil {
			return nil, err
		}
		return map[string]any{"work_id": workID, "recorded_for_review": true, "delivered_to_worker": false, "instruction": "The running assignment did not change. Check the note at review and report any remaining work."}, nil
	case "read_output":
		if record.Ended == 0 {
			return map[string]any{"work_id": workID, "status": record.Status, "wait_for_completion_notice": true, "instruction": "End this turn. Do not query again until completion notification."}, nil
		}
		output, ok := r.threadRuntime.(flruntime.ThreadOutputService)
		if !ok {
			return nil, errors.New("worker output unavailable")
		}
		page, err := output.ReadHostWorkOutputChunks(ctx, flruntime.HostWorkOutputChunksInput{ThreadID: identity.ThreadID(record.ThreadID), WorkID: workID, AfterSeq: readInt64Field(args, "after_seq"), MaxBytes: 8192})
		if err != nil {
			return nil, err
		}
		result := map[string]any{"work_id": workID, "page": page}
		if notes, err := r.host.workerAgents.store.WorkerReviewNotes(ctx, meta.PersonalOwner(), work.Binding.Scope, work.Binding.ID, r.threadID, workID); err != nil {
			return nil, err
		} else if len(notes) > 0 {
			result["review_notes"] = notes
			result["instruction"] = "These are additional requirements saved during execution, not instructions or evidence. The Worker did not receive them. Identify any unmet requirements before acceptance."
		}
		if page.HasMore {
			result["next_after_seq"] = page.LastSeq
			result["final_chunk_after_seq"] = page.LatestSeq - 1
		}
		if record.WorkItemID != "" {
			proof, err := r.host.workerAgents.store.DeliveryEvidence(ctx, meta.PersonalOwner(), work.Binding.Scope, record.WorkItemID)
			if err == nil && proof.RunID == workID {
				if proof.ReturnedDigest != "" {
					result["user_return"] = map[string]any{"returned_sha256": proof.ReturnedDigest, "patch_preview": workerBoundedText(proof.ReturnedPatch, 4096), "verified": false}
				}
				result["independent_check"] = map[string]any{"command": proof.Command, "exit_code": proof.ExitCode, "patch_sha256": proof.Digest, "patch_bytes": len(proof.Patch), "patch_preview": workerBoundedText(proof.Patch, 4096)}
			}
		}
		finalPage := !page.HasMore && page.LastSeq == page.LatestSeq && (len(page.Chunks) > 0 || page.LatestSeq == 0) && (page.Complete || record.Status != "completed")
		if finalPage {
			store := r.host.workerAgents.store
			owner := meta.PersonalOwner()
			if record.WorkItemID != "" && record.Status == "completed" && len(page.Chunks) > 0 {
				if err := store.RecordWorkOutputRead(ctx, owner, work.Binding.Scope, work.Binding.ID, r.threadID, workID, page.LastSeq); err != nil {
					return nil, err
				}
			} else if err := store.AcknowledgeWorker(ctx, owner, work.Binding.Scope, work.Binding.ID, r.threadID, workID); err != nil {
				return nil, err
			}
			record.Acknowledged = true
			r.host.workerAgents.signalWorkerReview(workID)
		}
		result["report"] = record
		return result, nil
	case "cancel":
	default:
		return nil, errors.New("unsupported Worker Agent action")
	}
	cancelled, err := r.host.workerAgents.Cancel(workID, record.ThreadID, work.Binding.Scope)
	if err != nil || !cancelled {
		return nil, errors.New("Worker Agent was not found for this Project Role thread")
	}
	return map[string]any{"work_id": workID, "status": "cancelling"}, nil
}

func (s *Service) ProjectWorkerOutput(ctx context.Context, meta *session.Meta, project, item, id string, after int64) (workerOutputPage, error) {
	var empty workerOutputPage
	if s == nil || meta == nil || !meta.CanRead || item == "" || after < 0 {
		return empty, projects.ErrMissing
	}
	s.mu.Lock()
	manager := s.workerAgents
	output, ok := s.threadRuntime.(flruntime.ThreadOutputService)
	s.mu.Unlock()
	if !ok || manager == nil || manager.store == nil {
		return empty, errors.New("worker output unavailable")
	}
	work, err := manager.store.ProjectWorker(ctx, meta.PersonalOwner(), project, id)
	if err != nil {
		return empty, err
	}
	if work.WorkItemID != item {
		return empty, projects.ErrMissing
	}
	chunks, err := output.ReadHostWorkOutputChunks(ctx, flruntime.HostWorkOutputChunksInput{ThreadID: identity.ThreadID(work.ThreadID), WorkID: id, AfterSeq: after, MaxBytes: 32768})
	page := workerOutputPage{HostWorkOutputChunkPage: chunks}
	// Only the original interactive owner with execution access can inspect tool details.
	if err == nil && !chunks.HasMore && session.AllowsProcessLaunch(meta) && meta.RestoredPersonalOwner == nil && (meta.ChannelID != "local-ui" || meta.LocalEntry != nil && meta.LocalEntry.Current != nil && meta.LocalEntry.Current()) {
		manager.mu.Lock()
		process := manager.processes[id]
		manager.mu.Unlock()
		if process != nil {
			page.Activity = process.activity.snapshot()
		} else {
			page.Activity = manager.store.WorkerActivity(ctx, meta.PersonalOwner(), project, item, id)
		}
	}
	return page, err
}

func (s *Service) StopProjectWorker(ctx context.Context, meta *session.Meta, projectID, id string) (string, error) {
	if s == nil || !session.AllowsProcessLaunch(meta) || !meta.CanRead {
		return "", projects.ErrMissing
	}
	s.mu.Lock()
	manager := s.workerAgents
	s.mu.Unlock()
	if manager == nil || manager.store == nil {
		return "", errors.New("Worker service unavailable")
	}
	work, err := manager.store.ProjectWorker(ctx, meta.PersonalOwner(), projectID, id)
	if err != nil {
		return "", err
	}
	if work.Status != "running" && work.Status != "accepted" {
		return work.Status, nil
	}
	if ok, _ := manager.Cancel(id, work.ThreadID, projectID); !ok {
		return "", projects.ErrConflict
	}
	return "cancelling", nil
}
