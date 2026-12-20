package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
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

func TestProjectRoleWorkerRoutingContext(t *testing.T) {
	ctx := t.Context()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	apply := func(project, action, target string, change projects.Change) string {
		change.RequestID = uuid.NewString()
		id, err := store.Apply(ctx, owner, project, action, target, change)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	project := apply("", "create", "", projects.Change{Name: "Team"})
	apply(project, "roles", "", projects.Change{Revision: 1, Name: "Developer", Soul: "Original role profile", WorkerAgents: []string{"codex", "pi"}})
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := ws.Roles[1].ID
	request := uuid.NewString()
	digest := sha256.Sum256([]byte(request))
	if err := store.PrepareThread(ctx, owner, project, role, 1, request, digest[:]); err != nil {
		t.Fatal(err)
	}
	if err := store.BindThread(ctx, owner, project, role, 1, request, "worker-context"); err != nil {
		t.Fatal(err)
	}
	home := t.TempDir()
	scope, err := filesystemscope.NewDefaultRegistry(home)
	if err != nil {
		t.Fatal(err)
	}
	r := newRun(runOptions{WorkingDir: home, AgentHomeDir: home, FilesystemScope: scope, ThreadID: "worker-context"})
	r.sessionMeta = meta
	r.endpointID = meta.EndpointID
	r.host.authorityThreadID = r.threadID
	r.currentModelID = "fixture/role"
	r.host.projectCatalog = func(*session.Meta, string) ([]projectCapability, error) {
		t.Fatal("building the routing context must not probe CLIs")
		return nil, nil
	}
	r.host.projectAssignment = func(context.Context, *session.Meta, teamAssignment) (assignmentReceipt, error) {
		t.Fatal("unexpected assignment")
		return assignmentReceipt{}, nil
	}
	r.host.projectThreads = projectThreadDirectoryTestAdapter{store: store}
	r.host.workerAgents = newWorkerAgentManager(ctx, nil)
	r.host.workerAgents.store = store
	r.host.workerAgents.processes["other"] = &workerAgentProcess{workerID: "codex", projectID: "another-project"}
	r.host.workerAgents.processes["busy"] = &workerAgentProcess{workerID: "codex", projectID: project}
	snapshot := func(permission FlowerPermissionType) string {
		snap, err := r.collectModelContextSnapshot(ctx, permission, time.Now)
		if err != nil {
			t.Fatal(err)
		}
		for _, section := range snap.Sections {
			if section.Key == "project_worker_routing" {
				return section.Text
			}
		}
		return ""
	}
	policy := ws.Execution
	policy.WorkerModels = map[string]string{"codex": "fixture-model", "opencode": "private/other-model"}
	policy.Default = projects.WorkerPreference{Mode: "instruction", Instruction: "Choose the least busy Worker"}
	policy.Roles[ws.Roles[0].ID] = projects.WorkerPreference{Mode: "instruction", Instruction: "Manager-only rule"}
	apply(project, "execution", "", projects.Change{Revision: 2, Execution: &policy})
	if got := snapshot(FlowerPermissionFullAccess); !strings.Contains(got, policy.Default.Instruction) || strings.Contains(got, "Manager-only") || !strings.Contains(got, `"worker_model":"fixture-model"`) || strings.Contains(got, "private/other-model") || !strings.Contains(got, "codex") || !strings.Contains(got, "pi") || !strings.Contains(got, "\"active_runs\":1") || strings.Contains(got, "\"active_runs\":2") {
		t.Fatalf("missing or unscoped inherited routing: %s", got)
	}
	if got := snapshot(FlowerPermissionApprovalRequired); !strings.Contains(got, policy.Default.Instruction) || strings.Contains(got, "on_path") {
		t.Fatalf("approval-required role must see policy without executable inspection: %s", got)
	}
	apply(project, "repositories", "", projects.Change{Revision: 3, Name: "Code", Path: home})
	ws, err = store.Workspace(ctx, owner, project)
	if err != nil || len(ws.Repositories) != 1 {
		t.Fatal(ws.Repositories, err)
	}
	repo := ws.Repositories[0].ID
	binding, found, err := store.Thread(ctx, owner, r.threadID)
	if err != nil || !found {
		t.Fatal(binding, err)
	}
	args := map[string]any{"repository_id": repo, "goal": "review", "acceptance_criteria": "tests pass"}
	if _, err := r.prepareProjectDelivery(ctx, binding, args); !errors.Is(err, errWorkerChoiceRequired) {
		t.Fatal("missing choice", err)
	}
	args["worker_agent_id"] = "opencode"
	if _, err := r.prepareProjectDelivery(ctx, binding, args); !errors.Is(err, ErrDeliveryWorker) || len(r.host.workerAgents.previews) != 0 {
		t.Fatal("unauthorized preview", err)
	}
	policy.Roles[role] = projects.WorkerPreference{Mode: "instruction", Instruction: "Prefer the faster candidate"}
	apply(project, "execution", "", projects.Change{Revision: 4, Execution: &policy})
	apply(project, "roles", role, projects.Change{Revision: 5, WorkerAgents: []string{"codex", "opencode"}, Name: "Developer", Soul: "Updated profile"})
	if got := snapshot(FlowerPermissionFullAccess); !strings.Contains(got, policy.Roles[role].Instruction) || strings.Contains(got, policy.Default.Instruction) || !strings.Contains(got, "codex") || strings.Contains(got, "opencode") || strings.Contains(got, "\"pi\"") {
		t.Fatalf("stale role routing: %s", got)
	}
	if got := snapshot(FlowerPermissionReadonly); got != "" {
		t.Fatalf("routing exposed to read-only session: %s", got)
	}
	r.toolAllowlist = map[string]struct{}{"project_resources": {}}
	if got := snapshot(FlowerPermissionFullAccess); got != "" {
		t.Fatalf("routing exposed with delegation and proposals excluded: %s", got)
	}
	r.toolAllowlist = nil
	policy.Roles[role] = projects.WorkerPreference{Mode: "auto"}
	apply(project, "execution", "", projects.Change{Revision: 6, Execution: &policy})
	if got := snapshot(FlowerPermissionFullAccess); strings.Contains(got, "instruction") || strings.Contains(got, "faster") {
		t.Fatalf("old rule after switching: %s", got)
	}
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
	t.Fatal("Redi model context did not include the project role binding")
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

func TestProjectAnswerForkKeepsMembershipAndHistory(t *testing.T) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "answer", "Project answer.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	opts.ProjectThreads = projectThreadDirectoryTestAdapter{store: store}
	svc, err := NewService(opts)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Atlas"})
	if err != nil {
		t.Fatal(err)
	}
	ctx := WithProjectScope(t.Context(), project, owner)
	ws, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := ws.Roles[0]
	key := uuid.NewString()
	digest := sha256.Sum256([]byte(key))
	source, err := svc.CreateThreadWithOptions(WithProjectThreadCreation(ctx, project, role.ID, role.Version, key, digest[:]), meta, CreateThreadRequest{ClientRequestID: key, Title: "Plan", ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess})
	if err != nil {
		t.Fatal(err)
	}
	view, err := runTypedTurnForTest(t, ctx, svc, meta, uuid.NewString(), RunStartRequest{ThreadID: source.ThreadID, Input: RunInput{Text: "Review the plan."}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess}})
	if err != nil || len(view.Turns) != 1 || len(view.Turns[0].FinalItemIDs) != 1 {
		t.Fatalf("source turn: %v, %v", view.Turns, err)
	}
	input := ForkThreadRequest{ClientRequestID: uuid.NewString(), SourceItemID: view.Turns[0].FinalItemIDs[0], Title: "Plan · Fork"}
	fork, err := svc.ForkThreadWithOptions(ctx, meta, source.ThreadID, input)
	if err != nil {
		t.Fatal(err)
	}
	if detail, err := svc.GetFlowerThreadHistory(ctx, meta, fork.ThreadID, FlowerHistoryRequest{}); err != nil || detail == nil || detail.Thread.LastMessagePreview != "Project answer." {
		t.Fatalf("open project fork %s: %v", fork.ThreadID, err)
	}
	list, err := svc.ListProjectThreads(ctx, meta, project, 50, "")
	if err != nil || len(list.Threads) != 2 || list.Threads[0].ThreadID != fork.ThreadID || list.Threads[0].ProjectRoleID != role.ID || list.Threads[0].ProjectRoleVersion != role.Version {
		t.Errorf("project list missing fork or its role: %+v %v", list, err)
	}
	if detail, err := svc.GetFlowerThreadHistory(t.Context(), meta, fork.ThreadID, FlowerHistoryRequest{}); err == nil || detail != nil {
		t.Error("project fork appeared outside its project")
	}
	replay, err := svc.ForkThreadWithOptions(ctx, meta, source.ThreadID, input)
	if err != nil || replay.ThreadID != fork.ThreadID {
		t.Fatalf("replay: %+v %v", replay, err)
	}
	changed := input
	changed.Title = "Different intent"
	if _, err := svc.ForkThreadWithOptions(ctx, meta, source.ThreadID, changed); !errors.Is(err, projects.ErrConflict) {
		t.Fatalf("reused project fork key with different intent: %v", err)
	}
	other := owner
	other.User = "other-user"
	for _, scope := range []context.Context{t.Context(), WithProjectScope(ctx, uuid.NewString(), owner), WithProjectScope(ctx, project, other)} {
		if _, err := svc.ForkThreadWithOptions(scope, meta, source.ThreadID, ForkThreadRequest{ClientRequestID: uuid.NewString()}); err == nil {
			t.Error("forked a project conversation without its owner and scope")
		}
	}
	item, err := store.OpenWorkItem(ctx, owner, project, role.ID, source.ThreadID, "", "Review", "Verify the plan")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "roles", role.ID, projects.Change{RequestID: uuid.NewString(), Revision: ws.Project.Revision, Name: "Lead", Soul: "New instructions."}); err != nil {
		t.Fatal(err)
	}
	workFork, err := svc.ForkThreadWithOptions(ctx, meta, source.ThreadID, ForkThreadRequest{ClientRequestID: uuid.NewString(), Title: "Review branch"})
	if err != nil {
		t.Fatal(err)
	}
	binding, found, err := store.Thread(ctx, owner, workFork.ThreadID)
	if _, linkErr := store.ConversationItem(ctx, owner, project, role.ID, workFork.ThreadID, item); linkErr != nil {
		t.Fatal(linkErr)
	}
	if err != nil || !found || binding.WorkItemID != "" || binding.RoleID != role.ID || binding.RoleVersion != role.Version {
		t.Fatalf("fork lost the work item or changed role version: %+v %v", binding, err)
	}
	if _, err := store.Apply(ctx, owner, project, "archive", "", projects.Change{RequestID: uuid.NewString(), Revision: ws.Project.Revision + 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ForkThreadWithOptions(ctx, meta, source.ThreadID, ForkThreadRequest{ClientRequestID: uuid.NewString()}); err == nil {
		t.Error("created a fork after archival")
	}
	if _, err := svc.GetFlowerThreadHistory(ctx, meta, fork.ThreadID, FlowerHistoryRequest{}); err != nil {
		t.Fatalf("archival hid fork history: %v", err)
	}
}
