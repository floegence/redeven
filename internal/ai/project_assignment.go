package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

type teamAssignment struct {
	Parent                 string                    `json:"parent_work_item_id,omitempty"`
	Dependencies           []projects.WorkDependency `json:"depends_on,omitempty"`
	Request                string                    `json:"request_id"`
	Role                   string                    `json:"role_id"`
	Version                int64                     `json:"role_version"`
	Goal                   string                    `json:"goal"`
	Criteria               string                    `json:"acceptance_criteria"`
	Repository             string                    `json:"repository_id,omitempty"`
	source, project, model string
	sender                 string
	workingDir             *string
	allowlist              []string
}

type assignmentReceipt struct {
	Parent       string `json:"parent_work_item_id,omitempty"`
	Reviewed     bool   `json:"reviewed_and_acknowledged,omitempty"`
	WorkerRun    string `json:"last_run_id,omitempty"`
	WorkerStatus string `json:"worker_status,omitempty"`
	Item         string `json:"work_item_id"`
	Thread       string `json:"thread_id"`
	Role         string `json:"role_id"`
	Status       string `json:"assignment_status"`
	Summary      string `json:"summary,omitempty"`
	turnID       string
}

func (s *Service) sendProjectAssignment(ctx context.Context, meta *session.Meta, req teamAssignment) (assignmentReceipt, error) {
	var receipt assignmentReceipt
	s.mu.Lock()
	manager := s.workerAgents
	s.mu.Unlock()
	if manager == nil || manager.store == nil || meta == nil || !session.AllowsProcessLaunch(meta) {
		return receipt, ErrProjectThreadScope
	}
	owner := meta.PersonalOwner()
	ctx = WithProjectScope(ctx, req.project, owner)
	payload, err := json.Marshal(req)
	if err != nil {
		return receipt, err
	}
	digest := sha256.Sum256(payload)
	create := WithProjectThreadCreation(ctx, req.project, req.Role, req.Version, req.Request, digest[:])
	create = projects.WithAssignment(create, projects.Assignment{Parent: req.Parent, Source: req.source, Goal: req.Goal, Criteria: req.Criteria, Repository: req.Repository, Dependencies: req.Dependencies})
	thread, err := s.CreateThreadWithOptions(create, meta, CreateThreadRequest{ClientRequestID: req.Request, Title: workerBoundedText(req.Goal, 120), ModelID: req.model, WorkingDir: req.workingDir, PermissionType: config.AIPermissionFullAccess})
	if err != nil {
		return receipt, err
	}
	item, err := manager.store.ThreadWorkItem(ctx, owner, req.project, req.Role, thread.ThreadID)
	if err != nil {
		return receipt, err
	}
	receipt = assignmentReceipt{Parent: item.Parent, Item: item.ID, Thread: thread.ThreadID, Role: req.Role, Status: item.AssignmentStatus, Summary: item.AssignmentSummary, WorkerRun: item.LastRun, Reviewed: item.WorkerReviewed}
	if item.ReportThread != "" {
		receipt.Summary = item.Report
	}
	if item.AssignmentStatus != "pending" {
		return receipt, nil
	}
	if err := manager.store.ClaimAssignment(ctx, thread.ThreadID, req.Request); err != nil {
		return receipt, err
	}
	text := req.sender + " → " + item.Goal
	response, err := s.SendUserTurn(ctx, meta, SendUserTurnRequest{StorageGeneration: s.storageGeneration, ThreadID: thread.ThreadID, ClientRequestID: projectRequest(req.Request, "send"), Input: RunInput{Text: text}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess, ToolAllowlist: req.allowlist}})
	if err != nil || response.ThreadID != thread.ThreadID || response.TurnID == "" {
		receipt.Status = "unknown"
		if finishErr := manager.store.FinishAssignment(context.WithoutCancel(ctx), thread.ThreadID, req.Request, receipt.Status, ""); finishErr != nil {
			return receipt, errors.Join(err, finishErr)
		}
		return receipt, fmt.Errorf("assignment %s admission uncertain; inspect work before any further action: %w", item.ID, errors.Join(err, projects.ErrConflict))
	}
	receipt.Status = "running"
	receipt.turnID = response.TurnID
	return receipt, nil
}

func (r *run) assignProject(ctx context.Context, binding projects.ThreadBinding, toolID, effect string, args map[string]any) (assignmentReceipt, error) {
	var req teamAssignment
	var empty assignmentReceipt
	if decodeAutomationArgs(args, &req) != nil || strings.TrimSpace(req.Request) == "" || len(req.Request) > 128 || strings.TrimSpace(req.Goal) == "" || strings.TrimSpace(req.Criteria) == "" || len(req.Goal) > 2048 || len(req.Criteria) > 2048 || req.Version < 1 {
		return empty, projects.ErrInvalid
	}
	req.source, req.project, req.model = r.threadID, binding.ProjectID, r.currentModelID
	req.sender = binding.RoleName
	req.allowlist = slices.Sorted(maps.Keys(r.toolAllowlist))
	req.Request = projectRequest(req.project, "assignment:"+req.Request)
	manager := r.host.workerAgents
	owner := r.sessionMeta.PersonalOwner()
	workspace, err := manager.store.Workspace(ctx, owner, req.project)
	if err != nil {
		return empty, err
	}
	if req.Parent != "" {
		parent, err := manager.store.RoleWorkItem(ctx, owner, req.project, binding.RoleID, req.Parent)
		if err != nil || parent.RepositoryID != "" || parent.Scope != nil || parent.AssignmentStatus != "" || parent.LastRun != "" || parent.Status != "open" {
			return empty, errors.New("parent must be an open coordination item owned by this manager, without a repository or worker")
		}
	}
	if len(req.Dependencies) > 16 {
		return empty, projects.ErrInvalid
	}
	seen := map[string]bool{}
	for _, dependency := range req.Dependencies {
		if dependency.Item == "" || seen[dependency.Item] {
			return empty, projects.ErrInvalid
		}
		seen[dependency.Item] = true
	}
	if err := manager.checkRelatedWork(ctx, r.stateDir, owner, req.project, projects.WorkItem{Dependencies: req.Dependencies}); err != nil {
		return empty, err
	}
	if workspace.Project.Archived || !slices.ContainsFunc(workspace.Roles, func(role projects.Role) bool {
		return !role.Manager && !role.Disabled && role.ID == req.Role && role.Version == req.Version
	}) {
		return empty, ErrProjectThreadScope
	}
	if req.Repository != "" {
		repositories, err := r.workerRepositories(ctx, owner, req.project)
		index := slices.IndexFunc(repositories, func(repo projects.Repository) bool { return repo.ID == req.Repository })
		if err != nil || index < 0 {
			return empty, ErrProjectThreadScope
		}
		req.workingDir = &repositories[index].Path
	}
	host, ok := r.threadRuntime.(flruntime.ThreadHostWorkService)
	waiter, canWait := r.threadRuntime.(flruntime.ThreadWaiter)
	runID, threadID, turnID := r.floretCanonicalIdentity()
	if !ok || !canWait || runID == "" || turnID == "" || threadID != req.source {
		return empty, ErrProjectThreadScope
	}
	manager.mu.Lock()
	if manager.closing || manager.assignmentContext == nil {
		manager.mu.Unlock()
		return empty, projects.ErrConflict
	}
	manager.assignments.Add(1)
	manager.mu.Unlock()
	observing := false
	defer func() {
		if !observing {
			manager.assignments.Done()
		}
	}()
	workID := "assignment_" + projectRequest(req.Request, effect)
	if err := host.BindHostWork(ctx, flruntime.BindHostWorkInput{ThreadID: identity.ThreadID(threadID), TurnID: identity.TurnID(turnID), RunID: identity.RunID(runID), ToolCallID: toolID, EffectAttemptID: effect, WorkID: workID}); err != nil {
		return empty, err
	}
	receipt, err := r.host.projectAssignment(ctx, r.sessionMeta, req)
	if err != nil || receipt.turnID == "" {
		facts, _ := json.Marshal(receipt)
		notice := "Existing project assignment; no duplicate turn started. Inspect its work item for current status."
		if err != nil {
			notice = "Project assignment not confirmed. Inspect work before retrying; never dispatch under a different key."
		}
		manager.completeHostWork(host, flruntime.CompleteHostWorkInput{ThreadID: identity.ThreadID(threadID), WorkID: workID, Result: facts, Notice: notice})
		return receipt, err
	}
	observing = true
	go manager.observeAssignment(host, waiter, *r.sessionMeta, req, workID, receipt)
	return receipt, nil
}

func (manager *workerAgentManager) readAssignmentTurn(meta *session.Meta, req teamAssignment, receipt *assignmentReceipt) {
	owner := meta.PersonalOwner()
	ctx := WithProjectScope(manager.assignmentContext, req.project, owner)
	binding, found, err := manager.store.Thread(ctx, owner, receipt.Thread)
	if err != nil || !found || binding.Archived || binding.Disabled || binding.ProjectID != req.project || binding.RoleID != req.Role || binding.RoleVersion != req.Version || binding.WorkItemID != receipt.Item {
		return
	}
	scope, err := manager.service.ownedThreadQueryScope(ctx, meta, receipt.Thread)
	if err != nil {
		return
	}
	page, err := manager.service.readFlowerHistoryPage(ctx, scope, flruntime.ThreadItemPageInput{ThreadID: identity.ThreadID(receipt.Thread), Direction: flruntime.ThreadWindowAfter, Limit: 40})
	if err != nil || page.ThreadID.String() != receipt.Thread {
		return
	}
	for _, turn := range page.Turns {
		if turn.TurnID.String() != receipt.turnID || turn.EndedAt == nil || turn.Outcome == nil {
			continue
		}
		receipt.Status = string(*turn.Outcome)
		if *turn.Outcome != flruntime.TurnOutcomeCompleted || !turn.FinalBoundaryComplete || len(turn.FinalItemIDs) == 0 {
			return
		}
		final := turn.FinalItemIDs[len(turn.FinalItemIDs)-1]
		for _, item := range page.Items {
			if item.TurnID == turn.TurnID && item.ID == final && item.Kind == flruntime.ThreadItemAssistant {
				receipt.Summary = workerBoundedText(item.Text, 1000)
				return
			}
		}
		return
	}
}

func (manager *workerAgentManager) observeAssignment(host flruntime.ThreadHostWorkService, waiter flruntime.ThreadWaiter, meta session.Meta, req teamAssignment, workID string, receipt assignmentReceipt) {
	defer manager.assignments.Done()
	owner := meta.PersonalOwner()
	result, err := waiter.WaitThreads(manager.assignmentContext, flruntime.WaitThreadsInput{ThreadIDs: []identity.ThreadID{identity.ThreadID(receipt.Thread)}, Timeout: time.Hour})
	receipt.Status, receipt.Summary = "unknown", ""
	if err == nil && len(result.Threads) == 1 && result.Threads[0].ID.String() == receipt.Thread {
		target := result.Threads[0]
		if target.TurnID != "" && target.TurnID.String() != receipt.turnID {
			manager.readAssignmentTurn(&meta, req, &receipt)
		} else if target.TurnID.String() == receipt.turnID {
			switch result.Reason {
			case flruntime.ThreadWaitCompleted, flruntime.ThreadWaitUnsuccessful:
				if target.LastOutcome != nil {
					receipt.Status = string(*target.LastOutcome)
				}
				if receipt.Status == string(flruntime.TurnOutcomeCompleted) {
					receipt.Summary = workerBoundedText(target.LastItemPreview, 1000)
				}
			case flruntime.ThreadWaitAttentionRequired, flruntime.ThreadWaitYielded:
				receipt.Status = string(result.Reason)
			}
		}
	}
	if err := persistWorkerSettlement(func(ctx context.Context) error {
		return manager.store.FinishAssignment(ctx, receipt.Thread, req.Request, receipt.Status, receipt.Summary)
	}); err != nil {
		receipt.Status = "unknown"
		receipt.Summary = ""
	}
	notice := fmt.Sprintf("Specialist %s assignment turn: %s. Inspect work_item_id %s for its report and any outstanding workers. This is not acceptance. Do not repeat the assignment.", receipt.Role, receipt.Status, receipt.Item)
	if receipt.Parent != "" {
		notice += fmt.Sprintf(" Parent work_item_id %s: inspect all children before coordinating further work. Never accept the parent without integration evidence.", receipt.Parent)
	}
	if receipt.Status == "completed" {
		manager.followAssignmentWorker(owner, req.project, &receipt)
		if receipt.WorkerRun != "" {
			notice += fmt.Sprintf(" Worker %s status=%s reviewed_and_acknowledged=%t. Inspect the latest attempt and evidence. If not reviewed, report the pending receipt; never acknowledge for the specialist. Do not start dependent work before verification.", receipt.WorkerRun, receipt.WorkerStatus, receipt.Reviewed)
		}
	}
	facts, _ := json.Marshal(receipt)
	manager.completeHostWork(host, flruntime.CompleteHostWorkInput{ThreadID: identity.ThreadID(req.source), WorkID: workID, Notice: notice, Result: facts, Notify: receipt.Status != "unknown"})
}

func (manager *workerAgentManager) followAssignmentWorker(owner session.PersonalDataOwner, project string, receipt *assignmentReceipt) {
	ctx := manager.assignmentContext
	item, err := manager.store.RoleWorkItem(ctx, owner, project, receipt.Role, receipt.Item)
	if err != nil || item.LastRun == "" {
		return
	}
	receipt.WorkerRun, receipt.WorkerStatus = item.LastRun, "unknown"
	manager.mu.Lock()
	process := manager.processes[item.LastRun]
	manager.mu.Unlock()
	if process != nil && process.projectID == project && process.threadID == receipt.Thread {
		select {
		case <-ctx.Done():
			return
		case <-process.completion:
		}
	}
	worker, err := manager.store.ProjectWorker(ctx, owner, project, item.LastRun)
	if err == nil && worker.WorkItemID == item.ID && worker.ThreadID == receipt.Thread && worker.RoleID == receipt.Role {
		receipt.WorkerStatus = worker.Status
	}
	if receipt.WorkerStatus != "completed" {
		return
	}
	signal := make(chan struct{}, 1)
	manager.reviewSignals.Store(item.LastRun, signal)
	defer manager.reviewSignals.Delete(item.LastRun)
	deadline := time.NewTimer(2 * time.Minute)
	defer deadline.Stop()
	for {
		current, err := manager.store.RoleWorkItem(ctx, owner, project, receipt.Role, receipt.Item)
		if err != nil || current.LastRun != item.LastRun {
			receipt.WorkerStatus = "unknown"
			return
		}
		if current.WorkerReviewed {
			receipt.Reviewed = true
			return
		}
		select {
		case <-signal:
		case <-deadline.C:
			return
		case <-ctx.Done():
			return
		}
	}
}

func (manager *workerAgentManager) signalWorkerReview(workID string) {
	if signal, ok := manager.reviewSignals.Load(workID); ok {
		select {
		case signal.(chan struct{}) <- struct{}{}:
		default:
		}
	}
}
