package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type projectThreadDirectoryTestAdapter struct{ store *projects.Store }

func (adapter projectThreadDirectoryTestAdapter) ProjectExists(ctx context.Context, owner session.PersonalDataOwner, projectID string, allowArchived bool) error {
	return adapter.store.ProjectExists(ctx, owner, projectID, allowArchived)
}

func (adapter projectThreadDirectoryTestAdapter) ProjectRepository(ctx context.Context, owner session.PersonalDataOwner, projectID, path string) (bool, error) {
	return adapter.store.ProjectRepository(ctx, owner, projectID, path)
}

func (adapter projectThreadDirectoryTestAdapter) PrepareThread(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID string, roleVersion int64, requestID string, digest []byte) error {
	return adapter.store.PrepareThread(ctx, owner, projectID, roleID, roleVersion, requestID, digest)
}

func (adapter projectThreadDirectoryTestAdapter) BindThread(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID string, roleVersion int64, requestID, threadID string) error {
	return adapter.store.BindThread(ctx, owner, projectID, roleID, roleVersion, requestID, threadID)
}

func (adapter projectThreadDirectoryTestAdapter) Thread(ctx context.Context, owner session.PersonalDataOwner, threadID string) (ProjectThreadBinding, bool, error) {
	binding, found, err := adapter.store.Thread(ctx, owner, threadID)
	return projectThreadBindingFromProjects(binding), found, err
}

func (adapter projectThreadDirectoryTestAdapter) ThreadPage(ctx context.Context, owner session.PersonalDataOwner, projectID string, limit int, cursor string) (ProjectThreadPage, error) {
	page, err := adapter.store.ThreadPage(ctx, owner, projectID, limit, cursor)
	if err != nil {
		return ProjectThreadPage{}, err
	}
	out := ProjectThreadPage{Threads: make([]ProjectThreadBinding, 0, len(page.Threads)), NextCursor: page.NextCursor}
	for _, binding := range page.Threads {
		out.Threads = append(out.Threads, projectThreadBindingFromProjects(binding))
	}
	return out, nil
}

func (adapter projectThreadDirectoryTestAdapter) ThreadAssignments(ctx context.Context, threadIDs []string) (map[string]ProjectThreadBinding, error) {
	assignments, err := adapter.store.ThreadAssignments(ctx, threadIDs)
	if err != nil {
		return nil, err
	}
	out := make(map[string]ProjectThreadBinding, len(assignments))
	for id, binding := range assignments {
		out[id] = projectThreadBindingFromProjects(binding)
	}
	return out, nil
}

func projectThreadBindingFromProjects(binding projects.ThreadBinding) ProjectThreadBinding {
	connections := make([]ProjectMCPConnectionRef, 0, len(binding.RoleMCP))
	for _, connection := range binding.RoleMCP {
		connections = append(connections, ProjectMCPConnectionRef{ID: connection.ID, Revision: connection.Revision})
	}
	plugins := make([]ProjectAgentPluginRef, 0, len(binding.RolePlugins))
	for _, plugin := range binding.RolePlugins {
		plugins = append(plugins, ProjectAgentPluginRef{ID: plugin.ID, Revision: plugin.Revision})
	}
	return ProjectThreadBinding{Delivery: binding.Delivery, Manager: binding.Manager, Disabled: binding.Disabled, WorkItemID: binding.WorkItemID, ProjectID: binding.ProjectID, RoleID: binding.RoleID, RoleName: binding.RoleName,
		RoleSoul: binding.RoleSoul, RoleVersion: binding.RoleVersion,
		RoleSkills: append([]string(nil), binding.RoleSkills...), RoleMCP: connections, RolePlugins: plugins,
		RoleWorkers: append([]string(nil), binding.RoleWorkers...), ThreadID: binding.ThreadID, Archived: binding.Archived,
		Namespace: binding.Namespace, Environment: binding.Environment, Actor: binding.Actor}
}

func TestProjectRoleSoulIsFrozenIntoFlowerModelContext(t *testing.T) {
	ctx := t.Context()
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "user"}
	projectsStore, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer projectsStore.Close()
	projectID, err := projectsStore.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Project"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := projectsStore.Apply(ctx, owner, projectID, "roles", "", projects.Change{
		RequestID: uuid.NewString(), Revision: 1, Name: "Architect", Soul: "Use the approved architecture boundaries.",
	}); err != nil {
		t.Fatal(err)
	}
	workspace, err := projectsStore.Workspace(ctx, owner, projectID)
	if err != nil || len(workspace.Roles) != 2 {
		t.Fatalf("project roles = %+v, %v", workspace.Roles, err)
	}
	roleID := workspace.Roles[1].ID
	requestID := uuid.NewString()
	digest := sha256.Sum256([]byte("project-thread"))
	if err := projectsStore.PrepareThread(ctx, owner, projectID, roleID, 1, requestID, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := projectsStore.BindThread(ctx, owner, projectID, roleID, 1, requestID, "project-thread"); err != nil {
		t.Fatal(err)
	}
	if _, err := projectsStore.Apply(ctx, owner, projectID, "roles", roleID, projects.Change{
		RequestID: uuid.NewString(), Revision: 2, Name: "Architect", Soul: "This newer guidance applies only to new work.",
	}); err != nil {
		t.Fatal(err)
	}

	root := t.TempDir()
	r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, ThreadID: "project-thread"})
	r.sessionMeta = &session.Meta{NamespacePublicID: owner.Namespace, EndpointID: owner.Environment, UserPublicID: owner.User}
	r.host.authorityThreadID = "project-thread"
	r.host.projectThreads = projectThreadDirectoryTestAdapter{store: projectsStore}
	snapshot, err := r.collectModelContextSnapshot(ctx, FlowerPermissionFullAccess, func() time.Time { return time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC) })
	if err != nil {
		t.Fatal(err)
	}
	for _, section := range snapshot.Sections {
		if section.Key != "work_binding" {
			continue
		}
		if !strings.Contains(section.Text, "Revision: 1") || !strings.Contains(section.Text, "Use the approved architecture boundaries.") {
			t.Fatalf("project role context = %q", section.Text)
		}
		if strings.Contains(section.Text, "This newer guidance applies only to new work.") {
			t.Fatalf("existing thread received a newer role version: %q", section.Text)
		}
		return
	}
	t.Fatal("Flower model context did not include the project role binding")
}

func TestProjectFlowerMembershipIsolatedFromEnvironmentThreads(t *testing.T) {
	ctx := t.Context()
	owner := session.PersonalDataOwner{Namespace: "namespace", Environment: "environment", User: "user"}
	projectsStore, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer projectsStore.Close()
	projectID, err := projectsStore.Apply(ctx, owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "A"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := projectsStore.Apply(ctx, owner, projectID, "roles", "", projects.Change{RequestID: uuid.NewString(), Revision: 1, Name: "Architect", Soul: "Review APIs."}); err != nil {
		t.Fatal(err)
	}
	role, err := projectsStore.Workspace(ctx, owner, projectID)
	if err != nil || len(role.Roles) != 2 {
		t.Fatalf("project roles = %+v, %v", role.Roles, err)
	}
	requestID := uuid.NewString()
	digest := sha256.Sum256([]byte("project-thread"))
	if err := projectsStore.PrepareThread(ctx, owner, projectID, role.Roles[1].ID, role.Roles[1].Version, requestID, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := projectsStore.BindThread(ctx, owner, projectID, role.Roles[1].ID, role.Roles[1].Version, requestID, "project-thread"); err != nil {
		t.Fatal(err)
	}
	threadStore, err := threadstore.OpenMemory()
	if err != nil {
		t.Fatal(err)
	}
	defer threadStore.Close()
	for _, id := range []string{"environment-thread", "project-thread", "other-namespace-thread"} {
		namespace := owner.Namespace
		if id == "other-namespace-thread" {
			namespace = "another-namespace"
		}
		if err := threadStore.CreateThreadSettings(ctx, threadstore.ThreadSettings{
			ThreadID: id, EndpointID: owner.Environment, NamespacePublicID: namespace,
			PermissionType: "approval_required", SettingsCreatedAtUnixMs: 1,
		}); err != nil {
			t.Fatal(err)
		}
	}
	svc := &Service{threadsDB: threadStore, projectThreads: projectThreadDirectoryTestAdapter{store: projectsStore}}
	settings, err := threadStore.ProjectRootSettings(ctx, owner.Environment, owner.Namespace, []string{"project-thread", "project-thread"})
	if err != nil || len(settings) != 1 || settings[0].ThreadID != "project-thread" {
		t.Fatalf("batch project settings = %+v, %v", settings, err)
	}

	all := []threadstore.ThreadSettings{
		{ThreadID: "environment-thread", EndpointID: owner.Environment, NamespacePublicID: owner.Namespace},
		{ThreadID: "project-thread", EndpointID: owner.Environment, NamespacePublicID: owner.Namespace},
	}
	for index := range 199 {
		id := fmt.Sprintf("environment-thread-%d", index)
		if err := threadStore.CreateThreadSettings(ctx, threadstore.ThreadSettings{
			ThreadID: id, EndpointID: owner.Environment, NamespacePublicID: owner.Namespace,
			PermissionType: "approval_required", SettingsCreatedAtUnixMs: 1,
		}); err != nil {
			t.Fatal(err)
		}
		all = append(all, threadstore.ThreadSettings{ThreadID: id, EndpointID: owner.Environment, NamespacePublicID: owner.Namespace})
	}
	environmentVisible, err := svc.ordinaryThreadSettings(ctx, all)
	if err != nil || len(environmentVisible) != 200 {
		t.Fatalf("environment-visible settings = %+v, %v", environmentVisible, err)
	}
	projectVisible, err := svc.visibleThreadSettings(WithProjectScope(ctx, projectID, owner), all)
	if err != nil || len(projectVisible) != 1 || projectVisible[0].ThreadID != "project-thread" {
		t.Fatalf("project-visible settings = %+v, %v", projectVisible, err)
	}
	otherOwner := session.PersonalDataOwner{Namespace: owner.Namespace, Environment: owner.Environment, User: "other"}
	foreignVisible, err := svc.visibleThreadSettings(WithProjectScope(ctx, projectID, otherOwner), all)
	if err != nil || len(foreignVisible) != 0 {
		t.Fatalf("foreign actor saw project threads: %+v, %v", foreignVisible, err)
	}
	meta := &session.Meta{EndpointID: owner.Environment, NamespacePublicID: owner.Namespace, UserPublicID: owner.User, CanRead: true, CanWrite: true, CanExecute: true}
	foreign := *meta
	foreign.UserPublicID = otherOwner.User
	if _, err := svc.threadSettingsForRead(ctx, &foreign, "project-thread"); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("another principal opened the project thread as ordinary: %v", err)
	}
	if _, err := svc.threadSettingsForRead(ctx, meta, "project-thread"); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("environment direct read of project thread = %v", err)
	}
	if _, err := svc.threadSettingsForRead(WithProjectScope(ctx, projectID, otherOwner), meta, "project-thread"); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("foreign project scope direct read = %v", err)
	}
	if _, err := svc.CreateThreadWithOptions(WithProjectScope(ctx, projectID, otherOwner), meta, CreateThreadRequest{ClientRequestID: "valid-project-request"}); !errors.Is(err, ErrProjectThreadScope) {
		t.Fatalf("foreign project scope thread creation = %v", err)
	}
}
