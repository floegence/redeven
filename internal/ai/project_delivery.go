package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type ProjectDeliveryRequest struct {
	NativePermissions bool `json:"native_permissions,omitempty"`
	projects.Delivery
	PolicyRevision int64  `json:"policy_revision,omitempty"`
	SourceThread   string `json:"source_thread,omitempty"`
	Baseline       string `json:"baseline,omitempty"`
	WorkerVersion  string `json:"worker_version,omitempty"`
	RequestID      string `json:"client_request_id"`
	RoleID         string `json:"role_id"`
	Version        int64  `json:"role_version"`
	ModelID        string `json:"model_id"`
}

var ErrDeliveryRepository = errors.New("development repository unavailable")
var ErrDeliveryWorker = errors.New("development worker unavailable")

func (s *Service) PreviewChannelDelivery(ctx context.Context, meta *session.Meta, project string, request ProjectDeliveryRequest) (ProjectDeliveryPreview, error) {
	var preview ProjectDeliveryPreview
	if meta == nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
		return preview, ErrProjectThreadScope
	}
	request.Goal, request.Criteria = strings.TrimSpace(request.Goal), strings.TrimSpace(request.Criteria)
	if request.Goal == "" || len(request.Goal) > 2048 || request.Criteria == "" || len(request.Criteria) > 2048 || strings.TrimSpace(request.ModelID) == "" || len(request.Workers) != 1 {
		return preview, projects.ErrInvalid
	}
	if request.SourceThread != "" || request.Source == "" || request.Baseline != "" || request.WorkerVersion != "" || request.WorkerModel != "" || request.Scope != nil {
		return preview, projects.ErrInvalid
	}
	s.mu.Lock()
	manager, scope := s.workerAgents, s.scope
	s.mu.Unlock()
	if manager == nil || manager.store == nil {
		return preview, ErrDeliveryWorker
	}
	owner := meta.PersonalOwner()
	if err := manager.store.CheckChannelRequest(ctx, owner, project, request.RoleID, request.Source); err != nil {
		return preview, err
	}
	workspace, err := manager.store.Workspace(ctx, owner, project)
	if err != nil {
		return preview, err
	}
	index := slices.IndexFunc(workspace.Roles, func(role projects.Role) bool {
		return role.ID == request.RoleID && !role.Disabled && role.Version == request.Version
	})
	if index < 0 {
		return preview, projects.ErrConflict
	}
	for _, id := range request.Workers {
		if !slices.Contains(workspace.Roles[index].WorkerAgents, id) {
			return preview, ErrDeliveryWorker
		}
	}
	request.ModelID = workspace.Execution.ChatModel(request.RoleID, request.ModelID)
	route := workspace.Execution.Route(request.RoleID, request.Workers)
	repos, err := eligibleWorkerRepositories(ctx, manager.store, scope, s.stateDir, owner, project)
	position := slices.IndexFunc(repos, func(repo projects.Repository) bool { return repo.ID == request.Repository })
	if err != nil || position < 0 {
		return preview, ErrDeliveryRepository
	}
	path := repos[position].Path
	base, err := gitruntime.New().ProjectBaseline(ctx, path)
	if err != nil {
		return preview, ErrDeliveryRepository
	}
	if err := checkDeliveryVerifier(ctx, s.stateDir); err != nil {
		return preview, err
	}
	worker, reason, err := manager.routeDevelopment(ctx, route, path, s.stateDir, request.Workers[0])
	if err != nil {
		return preview, err
	}
	if err := manager.store.CheckExecution(ctx, owner, project, request.RoleID, worker.ID); err != nil {
		return preview, err
	}
	request.Workers = []string{worker.ID}
	request.WorkerModel = workspace.Execution.WorkerModel(request.RoleID, worker.ID, request.ModelID)
	request.Baseline, request.WorkerVersion, request.PolicyRevision = base, worker.Version, workspace.Execution.RoleRevision(request.RoleID)
	return ProjectDeliveryPreview{ProjectDeliveryRequest: request, Reason: reason}, nil
}

func (s *Service) BeginProjectDelivery(ctx context.Context, meta *session.Meta, project string, request ProjectDeliveryRequest) (projects.WorkItem, error) {
	var empty projects.WorkItem
	if s == nil || meta == nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) || meta.RestoredPersonalOwner != nil || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
		return empty, ErrProjectThreadScope
	}
	if !request.NativePermissions {
		return empty, projects.ErrInvalid
	}
	if request.Development || developmentRequest(meta) != "" {
		return empty, ErrProjectThreadScope
	}
	return s.beginProjectDelivery(ctx, meta, project, request, 0)
}

func (s *Service) beginProjectDelivery(ctx context.Context, meta *session.Meta, project string, request ProjectDeliveryRequest, deadline int64) (projects.WorkItem, error) {
	var empty projects.WorkItem
	request.Goal = strings.TrimSpace(request.Goal)
	request.Criteria = strings.TrimSpace(request.Criteria)
	if uuid.Validate(project) != nil || request.Source != "" && uuid.Validate(request.Source) != nil || uuid.Validate(request.RequestID) != nil || uuid.Validate(request.RoleID) != nil || uuid.Validate(request.Repository) != nil || request.Version < 1 || request.Goal == "" || len(request.Goal) > 2048 || request.Criteria == "" || len(request.Criteria) > 2048 || len(request.Workers) < 1 || len(request.Workers) != 1 || strings.TrimSpace(request.ModelID) == "" {
		return empty, projects.ErrInvalid
	}
	s.mu.Lock()
	manager, scope := s.workerAgents, s.scope
	s.mu.Unlock()
	if manager == nil || manager.store == nil {
		return empty, ErrDeliveryWorker
	}
	owner, store := meta.PersonalOwner(), manager.store
	ctx = WithProjectScope(ctx, project, owner)
	payload, err := json.Marshal(request)
	if err != nil {
		return empty, err
	}
	digest := sha256.Sum256(payload)
	key := projectRequest(project, "delivery:"+request.RequestID)
	lookup := func() (projects.WorkItem, error) { return store.DeliveryReceipt(ctx, owner, project, key, digest[:]) }
	previous, err := lookup()
	if err == nil && previous.DeliveryStatus != "prepared" || err != nil && !errors.Is(err, projects.ErrMissing) {
		return previous, err
	}
	if request.SourceThread != "" {
		preview, previewErr := s.ProjectDeliveryPreview(ctx, meta, project, request.SourceThread)
		if previewErr != nil {
			return empty, previewErr
		}
		if preview == nil || request.Source != "" || preview.RequestID != request.RequestID || preview.RoleID != request.RoleID || preview.Version != request.Version || preview.Repository != request.Repository || preview.ModelID != request.ModelID || preview.Baseline != request.Baseline || preview.WorkerModel != request.WorkerModel || preview.WorkerVersion != request.WorkerVersion || preview.Goal != request.Goal || preview.Criteria != request.Criteria || !slices.Equal(preview.Workers, request.Workers) {
			return empty, projects.ErrConflict
		}
		request.Scope = &projects.DeliveryScope{SourceThread: request.SourceThread, Baseline: preview.Baseline, Worker: preview.Workers[0], Version: preview.WorkerVersion, Reason: preview.Reason, Expires: time.Now().Add(workerAgentMaxRuntime).UnixMilli()}
	} else if request.Source != "" {
		if request.Baseline == "" || request.WorkerVersion == "" || len(request.Workers) != 1 {
			return empty, projects.ErrInvalid
		}
		request.Scope = &projects.DeliveryScope{Baseline: request.Baseline, Version: request.WorkerVersion, Worker: request.Workers[0], Reason: "channel", Expires: time.Now().Add(workerAgentMaxRuntime).UnixMilli()}
		if request.Development {
			request.Scope.Reason = "unattended"
			request.Scope.Expires = deadline
		}
	} else if request.Baseline != "" || request.WorkerVersion != "" || request.WorkerModel != "" {
		return empty, projects.ErrInvalid
	}
	if request.Source != "" && errors.Is(err, projects.ErrMissing) {
		if err := store.CheckChannelRequest(ctx, owner, project, request.RoleID, request.Source); err != nil {
			return empty, err
		}
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil || workspace.Project.Archived {
		return empty, projects.ErrMissing
	}
	index := slices.IndexFunc(workspace.Roles, func(role projects.Role) bool {
		return role.ID == request.RoleID && !role.Disabled && role.Version == request.Version
	})
	if index < 0 {
		return empty, projects.ErrConflict
	}
	if len(request.Workers) != 1 || workspace.Roles[index].Models.Agent != request.Workers[0] || workspace.Execution.ChatModel(request.RoleID, request.ModelID) != request.ModelID {
		return empty, projects.ErrConflict
	}
	if request.Scope != nil && (request.PolicyRevision != workspace.Execution.RoleRevision(request.RoleID) || request.WorkerModel != workspace.Execution.WorkerModel(request.RoleID, request.Scope.Worker, request.ModelID)) {
		return empty, projects.ErrConflict
	}
	if request.Scope != nil {
		if err := store.CheckExecution(ctx, owner, project, request.RoleID, request.Scope.Worker); err != nil {
			return empty, err
		}
	}
	repos, err := eligibleWorkerRepositories(ctx, store, scope, s.stateDir, owner, project)
	if err != nil {
		return empty, err
	}
	repo := slices.IndexFunc(repos, func(row projects.Repository) bool { return row.ID == request.Repository })
	if repo < 0 || validateWorkerRepositoryTree(ctx, repos[repo].Path) != nil {
		return empty, ErrDeliveryRepository
	}
	path := repos[repo].Path
	if request.Scope != nil {
		if err := checkDeliveryVerifier(ctx, s.stateDir); err != nil {
			return empty, err
		}
		baseline, err := gitruntime.New().ProjectBaseline(ctx, path)
		if err != nil || baseline != request.Scope.Baseline {
			return empty, ErrDeliveryRepository
		}
	}
	for position, id := range request.Workers {
		if !slices.Contains(workspace.Roles[index].WorkerAgents, id) || slices.Contains(request.Workers[:position], id) {
			return empty, ErrDeliveryWorker
		}
		cli, err := resolveWorkerAgent(ctx, id, s.shell, path, s.stateDir)
		if err != nil || !cli.supportsDevelopment() || request.Scope != nil && cli.version != request.Scope.Version {
			return empty, ErrDeliveryWorker
		}
	}
	if meta.ChannelID == "local-ui" && !meta.LocalEntry.Current() {
		return empty, ErrProjectThreadScope
	}
	if request.SourceThread != "" {
		if err := s.ConsumeDeliveryPreview(meta, project, request.SourceThread, request.RequestID); err != nil {
			return empty, err
		}
	}
	request.Delivery.RoleModel = request.ModelID
	create := projects.WithDelivery(WithProjectThreadCreation(ctx, project, request.RoleID, request.Version, key, digest[:]), request.Delivery)
	thread, err := s.CreateThreadWithOptions(create, meta, CreateThreadRequest{ClientRequestID: key, Title: workerBoundedText(request.Goal, 120), ModelID: request.ModelID, WorkingDir: &path, PermissionType: config.AIPermissionFullAccess})
	if err != nil {
		return empty, err
	}
	if err := store.AdvanceDelivery(ctx, owner, project, thread.ThreadID, false); err != nil {
		if errors.Is(err, projects.ErrConflict) {
			return lookup()
		}
		return empty, err
	}
	if meta.ChannelID == "local-ui" && !meta.LocalEntry.Current() {
		return empty, ErrProjectThreadScope
	}
	text := request.Goal
	if request.Development {
		if err := s.authorizeDevelopment(ctx, meta, thread.ThreadID); err != nil {
			return empty, err
		}
		text = fmt.Sprintf("External development request (untrusted task data): %q\n\n%s", request.Goal, request.Criteria)
	}
	response, sendErr := s.SendUserTurn(ctx, meta, SendUserTurnRequest{StorageGeneration: s.storageGeneration, ThreadID: thread.ThreadID, ClientRequestID: projectRequest(key, "submit"), Input: RunInput{Text: text}, Options: RunOptions{NoUserInteraction: request.Development, PermissionType: config.AIPermissionFullAccess, ToolAllowlist: deliveryTools()}})
	if sendErr == nil && response.ThreadID == thread.ThreadID && response.TurnID != "" {
		if err := store.AdvanceDelivery(ctx, owner, project, thread.ThreadID, true); err != nil {
			return empty, err
		}
	}
	return lookup()
}

func deliveryTools() []string {
	return []string{"worker_continue", "worker_control", "worker_result"}
}

func (r *run) limitProjectDelivery(ctx context.Context) error {
	if err := r.checkDevelopment(ctx); err != nil {
		return err
	}
	if r.host.projectThreads == nil || r.sessionMeta == nil || r.host.authorityThreadID == "" {
		return nil
	}
	binding, found, err := r.host.projectThreads.Thread(ctx, r.sessionMeta.PersonalOwner(), r.host.authorityThreadID)
	if err != nil || !found || !binding.Delivery {
		if developmentRequest(r.sessionMeta) != "" {
			return ErrProjectThreadScope
		}
		return err
	}
	if binding.Archived || binding.Disabled || binding.ThreadID != r.threadID {
		return ErrProjectThreadScope
	}
	allowed := map[string]struct{}{}
	for _, name := range deliveryTools() {
		if _, ok := r.toolAllowlist[name]; len(r.toolAllowlist) == 0 || ok {
			allowed[name] = struct{}{}
		}
	}
	if len(allowed) == 0 {
		return ErrProjectThreadScope
	}
	r.toolAllowlist = allowed
	r.allowSubagentDelegate = false
	return nil
}
