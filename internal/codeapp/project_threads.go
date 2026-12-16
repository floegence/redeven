package codeapp

import (
	"context"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

type projectThreadDirectory struct {
	store *projects.Store
}

func (directory projectThreadDirectory) ProjectExists(ctx context.Context, owner session.PersonalDataOwner, projectID string, allowArchived bool) error {
	return directory.store.ProjectExists(ctx, owner, projectID, allowArchived)
}

func (directory projectThreadDirectory) ProjectRepository(ctx context.Context, owner session.PersonalDataOwner, projectID, path string) (bool, error) {
	return directory.store.ProjectRepository(ctx, owner, projectID, path)
}

func (directory projectThreadDirectory) PrepareThread(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID string, roleVersion int64, requestID string, digest []byte) error {
	return directory.store.PrepareThread(ctx, owner, projectID, roleID, roleVersion, requestID, digest)
}

func (directory projectThreadDirectory) BindThread(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID string, roleVersion int64, requestID, threadID string) error {
	return directory.store.BindThread(ctx, owner, projectID, roleID, roleVersion, requestID, threadID)
}

func (directory projectThreadDirectory) Thread(ctx context.Context, owner session.PersonalDataOwner, threadID string) (ai.ProjectThreadBinding, bool, error) {
	binding, found, err := directory.store.Thread(ctx, owner, threadID)
	return toAIProjectThreadBinding(binding), found, err
}

func (directory projectThreadDirectory) ThreadPage(ctx context.Context, owner session.PersonalDataOwner, projectID string, limit int, cursor string) (ai.ProjectThreadPage, error) {
	page, err := directory.store.ThreadPage(ctx, owner, projectID, limit, cursor)
	if err != nil {
		return ai.ProjectThreadPage{}, err
	}
	out := ai.ProjectThreadPage{Threads: make([]ai.ProjectThreadBinding, 0, len(page.Threads)), NextCursor: page.NextCursor}
	for _, binding := range page.Threads {
		out.Threads = append(out.Threads, toAIProjectThreadBinding(binding))
	}
	return out, nil
}

func (directory projectThreadDirectory) ThreadAssignments(ctx context.Context, threadIDs []string) (map[string]ai.ProjectThreadBinding, error) {
	assignments, err := directory.store.ThreadAssignments(ctx, threadIDs)
	if err != nil {
		return nil, err
	}
	out := make(map[string]ai.ProjectThreadBinding, len(assignments))
	for id, binding := range assignments {
		out[id] = toAIProjectThreadBinding(binding)
	}
	return out, nil
}

func toAIProjectThreadBinding(binding projects.ThreadBinding) ai.ProjectThreadBinding {
	connections := make([]ai.ProjectMCPConnectionRef, 0, len(binding.RoleMCP))
	for _, connection := range binding.RoleMCP {
		connections = append(connections, ai.ProjectMCPConnectionRef{ID: connection.ID, Revision: connection.Revision})
	}
	plugins := make([]ai.ProjectAgentPluginRef, 0, len(binding.RolePlugins))
	for _, plugin := range binding.RolePlugins {
		plugins = append(plugins, ai.ProjectAgentPluginRef{ID: plugin.ID, Revision: plugin.Revision})
	}
	return ai.ProjectThreadBinding{
		Delivery: binding.Delivery,
		Manager:  binding.Manager, Disabled: binding.Disabled,
		WorkItemID: binding.WorkItemID,
		ProjectID:  binding.ProjectID, RoleID: binding.RoleID, RoleName: binding.RoleName,
		RoleSoul: binding.RoleSoul, RoleVersion: binding.RoleVersion,
		RoleSkills: append([]string(nil), binding.RoleSkills...), RoleMCP: connections, RolePlugins: plugins,
		RoleWorkers: append([]string(nil), binding.RoleWorkers...), ThreadID: binding.ThreadID,
		Archived: binding.Archived, Namespace: binding.Namespace, Environment: binding.Environment, Actor: binding.Actor,
	}
}
