package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type countingRoleDirectory struct {
	ProjectThreadDirectory
	reads    int
	disabled bool
}

func (d *countingRoleDirectory) Thread(_ context.Context, _ session.PersonalDataOwner, id string) (projects.ThreadBinding, bool, error) {
	d.reads++
	return projects.ThreadBinding{ProjectID: "project", ThreadID: id, RoleID: "role", RoleVersion: int64(d.reads), RoleSoul: fmt.Sprintf("PIN_%d", d.reads), Disabled: d.disabled}, true, nil
}

func TestProjectRoleProviderUsesOneFreshBinding(t *testing.T) {
	root := t.TempDir()
	r := newRun(runOptions{WorkingDir: root, AgentHomeDir: root, ThreadID: "thread", RunID: "run"})
	directory := &countingRoleDirectory{}
	r.sessionMeta, r.host.authorityThreadID, r.host.projectThreads = testSendTurnMeta(), r.threadID, directory
	r.product.currentSettings = func(context.Context) (*threadstore.ThreadSettings, error) {
		return &threadstore.ThreadSettings{PermissionType: string(FlowerPermissionFullAccess)}, nil
	}
	prepare := r.liveFloretToolSurface(runToolSurfaceConfig{})
	for i, phase := range []string{"provider_request", "compact", "provider_request"} {
		surface, err := prepare(t.Context(), flruntime.ToolSurfaceRequest{Phase: phase})
		if err != nil || directory.reads != i+1 || !strings.Contains(surface.SystemPrompt, coordinatorPolicy) || surface.ModelContextSnapshot == nil {
			t.Fatalf("%s: %d reads, err=%v", phase, directory.reads, err)
		}
		found := false
		for _, section := range surface.ModelContextSnapshot.Sections {
			switch section.Key {
			case "work_binding":
				found = strings.Contains(section.Text, fmt.Sprintf("PIN_%d", i+1))
			case "repository_rules", "skills":
				t.Fatalf("unexpected role context: %s", section.Key)
			}
		}
		if !found {
			t.Fatal("role context did not use this request's binding")
		}
	}
	directory.disabled = true
	if _, err := prepare(t.Context(), flruntime.ToolSurfaceRequest{Phase: "tool_dispatch"}); !errors.Is(err, ErrProjectThreadScope) || directory.reads != 4 {
		t.Fatalf("dispatch reused stale authority: %d reads, err=%v", directory.reads, err)
	}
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
	apply(project, "roles", "", projects.Change{Revision: 1, Name: "Developer", Soul: "Original role profile", WorkerAgents: []string{"codex"}})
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
	r.host.projectThreads = store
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
	models := ws.Roles[1].Models
	models.Worker = "fixture-model"
	apply(project, "roles", role, projects.Change{Revision: 2, Models: &models})
	if got := snapshot(FlowerPermissionFullAccess); !strings.Contains(got, "fixture-model") || !strings.Contains(got, "codex") || strings.Contains(got, "instruction") {
		t.Fatalf("role context: %s", got)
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
	args["worker_agent_id"] = "opencode"
	if _, err := r.prepareProjectDelivery(ctx, binding, args); !errors.Is(err, ErrDeliveryWorker) || len(r.host.workerAgents.previews) != 0 {
		t.Fatal("unauthorized preview", err)
	}
	apply(project, "roles", role, projects.Change{Revision: 4, WorkerAgents: []string{"opencode"}, Name: "Developer", Soul: "Updated profile"})
	if got := snapshot(FlowerPermissionFullAccess); strings.Contains(got, "fixture-model") || strings.Contains(got, "codex") || strings.Contains(got, "opencode") {
		t.Fatalf("stale role routing: %s", got)
	}
	if got := snapshot(FlowerPermissionReadonly); got != "" {
		t.Fatalf("routing exposed to read-only session: %s", got)
	}
	r.toolAllowlist = map[string]struct{}{"capability_lookup": {}}
	if got := snapshot(FlowerPermissionFullAccess); got != "" {
		t.Fatalf("routing exposed with delegation and proposals excluded: %s", got)
	}
	r.toolAllowlist = nil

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
	r.host.projectThreads = projectsStore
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
	svc := &Service{threadsDB: threadStore, projectThreads: projectsStore}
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

func TestProjectRetireUnusedRoleDraftsOnRestart(t *testing.T) {
	store, err := projects.Open(filepath.Join(t.TempDir(), "projects.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		writeAskUserIntegrationTextResponse(w, w.(http.Flusher), "answer", "Retain this reply.")
	}))
	defer provider.Close()
	opts := encodingIntegrationOptions(t, provider.URL, &encodingComputerExecutor{})
	opts.ProjectThreads = store
	open := func() *Service {
		service, err := NewService(opts)
		if err != nil {
			t.Fatal(err)
		}
		return service
	}
	service := open()
	defer func() { service.Close() }()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	project, err := store.Apply(t.Context(), owner, "", "create", "", projects.Change{RequestID: uuid.NewString(), Name: "Atlas"})
	if err != nil {
		t.Fatal(err)
	}
	ctx := WithProjectScope(t.Context(), project, owner)
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role := workspace.Roles[0]
	create := func(scope context.Context, title string) string {
		key := uuid.NewString()
		digest := sha256.Sum256([]byte(key))
		input := CreateThreadRequest{ClientRequestID: key, Title: title, ModelID: "openai/gpt-5-mini", PermissionType: config.AIPermissionFullAccess}
		if _, scoped := ProjectScope(scope); scoped {
			scope = WithProjectThreadCreation(scope, project, role.ID, role.Version, key, digest[:])
		}
		view, err := service.CreateThreadWithOptions(scope, meta, input)
		if err != nil {
			t.Fatal(err)
		}
		return view.ThreadID
	}
	ordinary := create(t.Context(), "")
	empty := create(ctx, "")
	home := create(projects.WithRoleHome(ctx), "")
	named := create(ctx, "User title")
	linked := create(ctx, "")
	if _, err := store.OpenWorkItem(ctx, owner, project, role.ID, linked, "", "Review", "Keep evidence"); err != nil {
		t.Fatal(err)
	}
	withFiles := create(ctx, "")
	scratch, err := service.threadWorkspacePath(withFiles)
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(scratch, "keep.txt")
	if err := os.WriteFile(file, []byte("user content"), 0600); err != nil {
		t.Fatal(err)
	}
	history := create(ctx, "")
	if _, err := runTypedTurnForTest(t, ctx, service, meta, uuid.NewString(), RunStartRequest{ThreadID: history, Input: RunInput{Text: "Keep this question."}, Options: RunOptions{PermissionType: config.AIPermissionFullAccess}}); err != nil {
		t.Fatal(err)
	}
	emptyFiles, err := taskFiles(opts.StateDir, empty)
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := service.Close(); err != nil {
			t.Fatal(err)
		}
		service = open()
		if _, err := service.readCanonicalThreadState(ctx, empty); !errors.Is(err, flruntime.ErrThreadDeleted) {
			t.Errorf("legacy empty root has no deletion receipt: %v", err)
		}
		if settings, err := service.threadsDB.GetThreadSettings(ctx, meta.EndpointID, empty); err != nil || settings != nil {
			t.Errorf("legacy empty root still in catalog: %v %v", settings, err)
		}
		if _, err := os.Stat(emptyFiles.Root); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("unused workspace was not removed: %v", err)
		}
		if _, found, err := store.Thread(ctx, owner, empty); err != nil || found {
			t.Errorf("legacy empty root still in project: %t %v", found, err)
		}
		for _, keep := range []string{home, ordinary, named, linked, withFiles, history} {
			if _, err := service.readCanonicalThreadState(ctx, keep); err != nil {
				t.Fatalf("lost %s: %v", keep, err)
			}
		}
		if data, err := os.ReadFile(file); err != nil || string(data) != "user content" {
			t.Fatal("lost scratch contents", err)
		}
		if homes, err := store.RoleHomes(ctx, owner, project); err != nil || homes[role.ID] != home {
			t.Fatal("lost home", err)
		}
	}
}

func TestProjectAnswerRejectsForkAndPreservesHistory(t *testing.T) {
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
	opts.ProjectThreads = store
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
	if _, err := svc.ForkThreadWithOptions(ctx, meta, source.ThreadID, input); !errors.Is(err, ErrProjectThreadScope) {
		t.Fatalf("role answer created a second conversation: %v", err)
	}
	if rows, err := store.Threads(ctx, owner, project); err != nil || len(rows) != 1 || rows[0].ThreadID != source.ThreadID {
		t.Fatalf("project conversations: %+v %v", rows, err)
	}
	if detail, err := svc.GetFlowerThreadHistory(t.Context(), meta, source.ThreadID, FlowerHistoryRequest{}); err == nil || detail != nil {
		t.Error("project history appeared outside its project")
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
	if _, err := svc.ForkThreadWithOptions(ctx, meta, source.ThreadID, ForkThreadRequest{ClientRequestID: uuid.NewString(), Title: "Review branch"}); !errors.Is(err, ErrProjectThreadScope) {
		t.Fatalf("work fork: %v", err)
	}
	if _, err := store.ConversationItem(ctx, owner, project, role.ID, source.ThreadID, item); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Apply(ctx, owner, project, "archive", "", projects.Change{RequestID: uuid.NewString(), Revision: ws.Project.Revision + 1}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ForkThreadWithOptions(ctx, meta, source.ThreadID, ForkThreadRequest{ClientRequestID: uuid.NewString()}); err == nil {
		t.Error("created a fork after archival")
	}
	if _, err := svc.GetFlowerThreadHistory(ctx, meta, source.ThreadID, FlowerHistoryRequest{}); err != nil {
		t.Fatalf("archival hid role history: %v", err)
	}
}

func TestWorkerConversationKeyPreservesReleasedBinding(t *testing.T) {
	owner := session.PersonalDataOwner{User: "person", Environment: "env", Namespace: "ns"}
	role := projects.ThreadBinding{Manager: true, ProjectID: "project", RoleID: "manager", RoleName: "Redi", RoleSoul: "coordinate", RoleVersion: 3, RoleMCP: []projects.MCPConnectionRef{{ID: "server", Revision: 4}}, RoleWorkers: []string{"redi"}, ThreadID: "first", Namespace: "ns", Environment: "env", Actor: "person"}
	item := projects.WorkItem{RepositoryID: "repo", Generation: "copy"}
	const previous = "worker-0764a5b65df93ce3c5e94cdd7ce472b7557b9e68aeb91fb600b513f33ef9db66"
	key := func() string {
		t.Helper()
		value, err := workerConversationKey(owner, role, item, nativeWorkerScope{}, "model")
		if err != nil {
			t.Fatal(err)
		}
		return string(value)
	}
	if got := key(); got != previous {
		t.Fatalf("released identity changed: %s", got)
	}
	role.ThreadID, role.Created = "second", 123
	if key() != previous {
		t.Fatal("switching conversations discarded Worker history")
	}
	role.RoleMCP[0].Revision++
	if key() == previous {
		t.Fatal("changed grants reused Worker history")
	}
}
