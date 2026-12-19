package ai

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/gitruntime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

const developmentChannel = "project-development:"

// WorkerPinRequired lists the choices for an unattended grant before a task exists.
type WorkerPinRequired struct {
	Workers []string
}

func (*WorkerPinRequired) Error() string { return "choose one Worker for unattended development" }

func developmentRequest(meta *session.Meta) string {
	if meta == nil || !strings.HasPrefix(meta.ChannelID, developmentChannel) {
		return ""
	}
	return strings.TrimPrefix(meta.ChannelID, developmentChannel)
}

func (service *Service) PreviewDevelopment(ctx context.Context, meta *session.Meta, link projects.ChannelLink, repository, pin string) (projects.DevelopmentScope, error) {
	var empty projects.DevelopmentScope
	if meta == nil || meta.RestoredPersonalOwner != nil || !meta.CanRead || !session.AllowsProcessLaunch(meta) || meta.PersonalOwner() != link.Owner || meta.EndpointID != session.LocalEnvironmentEndpoint || meta.NamespacePublicID != session.LocalEnvironmentNamespace || meta.ChannelID == "local-ui" && (meta.LocalEntry == nil || meta.LocalEntry.Current == nil || !meta.LocalEntry.Current()) {
		return empty, ErrProjectThreadScope
	}
	service.mu.Lock()
	manager, scope := service.workerAgents, service.scope
	service.mu.Unlock()
	if manager == nil || manager.store == nil {
		return empty, ErrDeliveryWorker
	}
	workspace, err := manager.store.Workspace(ctx, link.Owner, link.Project)
	if err != nil {
		return empty, err
	}
	index := slices.IndexFunc(workspace.Roles, func(role projects.Role) bool { return role.ID == link.Role && !role.Disabled })
	if index < 0 || workspace.Project.Archived || link.Account == "" {
		return empty, projects.ErrConflict
	}
	role := workspace.Roles[index]
	repos, err := eligibleWorkerRepositories(ctx, manager.store, scope, service.stateDir, link.Owner, link.Project)
	position := slices.IndexFunc(repos, func(repo projects.Repository) bool { return repo.ID == repository })
	if err != nil || position < 0 {
		return empty, ErrDeliveryRepository
	}
	path := repos[position].Path
	baseline, err := gitruntime.New().ProjectBaseline(ctx, path)
	if err != nil || validateWorkerRepositoryTree(ctx, path) != nil {
		return empty, ErrDeliveryRepository
	}
	// An unattended grant has no task yet and the owner approves a single CLI for its lifetime.
	preference := workspace.Execution.ForRole(role.ID)
	if err := checkDeliveryVerifier(ctx, service.stateDir); err != nil {
		return empty, err
	}
	worker, _, err := manager.routeDevelopment(ctx, role.WorkerAgents, path, service.stateDir, pin, preference)
	if err != nil {
		return empty, err
	}
	if err := manager.store.CheckExecution(ctx, link.Owner, link.Project, role.ID, worker.ID); err != nil {
		return empty, err
	}
	model, profile, err := service.projectAnswerModel(ctx)
	if err != nil {
		return empty, err
	}
	if _, err := service.initResolvedProviderAdapter(model); err != nil {
		return empty, ErrNotConfigured
	}
	return projects.DevelopmentScope{Repository: repository, Baseline: baseline, Worker: worker.ID, WorkerModel: workspace.Execution.WorkerModels[worker.ID], Version: worker.Version, Policy: workspace.Execution.Revision, RoleVersion: role.Version, Model: model.ID, Profile: profile}, nil
}

func (service *Service) BeginDevelopment(ctx context.Context, claim projects.DevelopmentJob) error {
	service.mu.Lock()
	manager := service.workerAgents
	service.mu.Unlock()
	if manager == nil || manager.store == nil || claim.Owner.Environment != session.LocalEnvironmentEndpoint || claim.Owner.Namespace != session.LocalEnvironmentNamespace || uuid.Validate(claim.Request) != nil {
		return ErrProjectThreadScope
	}
	job, err := manager.store.Development(ctx, claim.Owner, claim.Request, "")
	if err != nil || job.Grant.ID != claim.Grant.ID || job.Goal == "" {
		return projects.ErrConflict
	}
	grant := job.Grant
	if _, current, err := service.projectAnswerModel(ctx); err != nil || current != grant.Profile {
		return ErrNotConfigured
	}
	meta := &session.Meta{ChannelID: developmentChannel + job.Request, EndpointID: job.Owner.Environment, NamespacePublicID: job.Owner.Namespace, UserPublicID: "project-development", RestoredPersonalOwner: &job.Owner, CanRead: true, CanWrite: true, CanExecute: true}
	request := ProjectDeliveryRequest{RequestID: job.Request, RoleID: job.Role, Version: grant.RoleVersion, PolicyRevision: grant.Policy, ModelID: grant.Model, Baseline: grant.Baseline, WorkerVersion: grant.Version,
		Delivery: projects.Delivery{WorkerModel: grant.WorkerModel, Development: true, Source: job.Request, Goal: job.Goal, Criteria: "Implement only this request in the authorized copy. Add or run a meaningful offline regression test. Review the resulting patch and independent test output before acceptance. If unclear or blocked, report what requires human review.", Repository: grant.Repository, Workers: []string{grant.Worker}}}
	item, err := service.beginProjectDelivery(ctx, meta, job.Project, request, job.Deadline)
	if err != nil {
		return err
	}
	if item.DeliveryStatus != "admitted" {
		return projects.ErrConflict
	}
	return nil
}

func (service *Service) authorizeDevelopment(ctx context.Context, meta *session.Meta, thread string) error {
	if meta == nil || meta.RestoredPersonalOwner == nil || meta.UserPublicID != "project-development" || meta.EndpointID != session.LocalEnvironmentEndpoint || meta.NamespacePublicID != session.LocalEnvironmentNamespace || thread == "" {
		return ErrProjectThreadScope
	}
	service.mu.Lock()
	manager := service.workerAgents
	service.mu.Unlock()
	if manager == nil || manager.store == nil {
		return ErrProjectThreadScope
	}
	job, err := manager.store.Development(ctx, meta.PersonalOwner(), developmentRequest(meta), thread)
	if err != nil {
		return err
	}
	if _, current, err := service.projectAnswerModel(ctx); err != nil || current != job.Grant.Profile {
		return ErrNotConfigured
	}
	return nil
}

func (r *run) checkDevelopment(ctx context.Context) error {
	if developmentRequest(r.sessionMeta) == "" {
		return nil
	}
	if !r.noUserInteraction || r.host.authorizeDevelopment == nil || r.threadID != r.host.authorityThreadID {
		return ErrProjectThreadScope
	}
	return r.host.authorizeDevelopment(ctx, r.sessionMeta, r.threadID)
}

func (r *run) workerInteractionAllowed() bool {
	return !r.noUserInteraction || developmentRequest(r.sessionMeta) != "" && r.host.authorizeDevelopment != nil
}

func (manager *workerAgentManager) watchDevelopment(ctx context.Context, process *workerAgentProcess, request workerAgentStartRequest) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if request.AuthorizeDevelopment(ctx) != nil {
				process.requestStop("authority")
				return
			}
		}
	}
}
