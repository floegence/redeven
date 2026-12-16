package ai

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
)

type pluginScopeBackend struct{ root string }

func TestPluginConversationContinuesAfterSourceRelocation(t *testing.T) {
	server := newRealtimeTestServer(t, 10*time.Millisecond)
	state := t.TempDir()
	svc := openRealtimeTestService(t, state, server.URL)
	t.Cleanup(func() { _ = svc.Close() })
	meta := testSendTurnMeta()
	store, err := plugincreation.Open(filepath.Join(t.TempDir(), "drafts.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	product := plugincreation.New(store)
	product.SetBackend(pluginScopeBackend{root})
	svc.pluginCreation = product
	draft, err := product.Create(t.Context(), meta, "relocated-project")
	if err != nil {
		t.Fatal(err)
	}
	source, err := product.SourceScope(t.Context(), meta, draft.ID)
	if err != nil {
		t.Fatal(err)
	}
	owner, _ := plugincreation.OwnerFromSession(meta)
	req := CreateThreadRequest{ClientRequestID: "relocated-launch", WorkingDir: new(source.Directory), managedSource: &source, appDraftID: draft.ID}
	raw, _ := json.Marshal(req)
	if _, err := store.FreezeLaunch(t.Context(), owner, draft.ID, req.ClientRequestID, string(raw)); err != nil {
		t.Fatal(err)
	}
	thread, err := svc.CreateThreadWithOptions(t.Context(), meta, req)
	if err != nil {
		t.Fatal(err)
	}
	next := filepath.Join(t.TempDir(), "moved")
	if err := os.Rename(root, next); err != nil {
		t.Fatal(err)
	}
	next, err = filepath.EvalSymlinks(next)
	if err != nil {
		t.Fatal(err)
	}
	product.SetBackend(pluginScopeBackend{next})
	current, err := product.SourceScope(t.Context(), meta, draft.ID)
	if err != nil {
		t.Fatal(err)
	}
	send := SendUserTurnRequest{ClientRequestID: "continued-after-relocation", ThreadID: thread.ThreadID, Input: RunInput{Text: "continue"}, Options: RunOptions{PermissionType: "full_access"}}
	workspace, err := svc.workspaceForAdmission(t.Context(), meta, send)
	if err != nil {
		t.Fatalf("relocated model context: %v", err)
	}
	snapshot, err := workspace.collectModelContextSnapshot(t.Context(), workspace.currentPermissionType(), time.Now)
	if err != nil {
		t.Fatal(err)
	}
	if text := modelContextSnapshotText(snapshot); !strings.Contains(text, current.Directory) || strings.Contains(text, source.Directory) {
		t.Fatalf("context retained obsolete directory: %s", text)
	}
	effect, err := svc.prepareThreadEffect(t.Context(), meta, send.ClientRequestID, RunStartRequest{ThreadID: thread.ThreadID, Input: send.Input, Options: send.Options})
	if err != nil {
		t.Fatal(err)
	}
	if effect.builder.projectDir != current.Directory || effect.builder.workingDir == current.Directory {
		t.Fatalf("execution cwd=%q", effect.builder.workingDir)
	}
	// An unavailable source never consumes the request identity.
	parked := current.Directory + ".unavailable"
	if err := os.Rename(current.Directory, parked); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SendUserTurn(t.Context(), meta, send); !errors.Is(err, ErrPluginWorkspaceUnavailable) {
		t.Fatalf("missing source admission: %v", err)
	}
	if err := os.Rename(parked, current.Directory); err != nil {
		t.Fatal(err)
	}
	first, err := svc.SendUserTurn(t.Context(), meta, send)
	if err != nil {
		t.Fatal(err)
	}
	again, err := svc.SendUserTurn(t.Context(), meta, send)
	if err != nil || first.TurnID == "" || first.TurnID != again.TurnID {
		t.Fatalf("retry changed admitted turn: %+v %+v %v", first, again, err)
	}
	// Retry the same receipt and wait for actual provider execution, not only admission.
	view, err := runTypedTurnForTest(t, t.Context(), svc, meta, send.ClientRequestID, RunStartRequest{ThreadID: thread.ThreadID, Input: send.Input, Options: send.Options})
	if err != nil || view.LastOutcome == nil || *view.LastOutcome != flruntime.TurnOutcomeCompleted {
		t.Fatalf("continued execution: %+v %v", view, err)
	}
	if err := svc.Close(); err != nil {
		t.Fatal(err)
	}
	svc = openRealtimeTestService(t, state, server.URL)
	svc.pluginCreation = product
	send.ClientRequestID = "continued-after-restart"
	view, err = runTypedTurnForTest(t, t.Context(), svc, meta, send.ClientRequestID, RunStartRequest{ThreadID: thread.ThreadID, Input: send.Input, Options: send.Options})
	if err != nil || view.LastOutcome == nil || *view.LastOutcome != flruntime.TurnOutcomeCompleted {
		t.Fatalf("restart execution: %+v %v", view, err)
	}
	// Frozen create evidence remains byte-identical when recovering missing product settings.
	if err := svc.threadsDB.DeleteThreadProductData(t.Context(), meta.EndpointID, thread.ThreadID); err != nil {
		t.Fatal(err)
	}
	recovered, err := svc.ResumePluginDraft(t.Context(), meta, draft.ID)
	if err != nil || recovered.ThreadID != thread.ThreadID {
		t.Fatalf("frozen create recovery: %+v %v", recovered, err)
	}
	retained, err := store.Get(t.Context(), owner, draft.ID)
	if err != nil || retained.LaunchSnapshot != string(raw) {
		t.Fatal("frozen create evidence changed", err)
	}
	settings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, thread.ThreadID)
	if err != nil || settings.WorkingDir != current.Directory {
		t.Fatalf("recovered settings: %+v %v", settings, err)
	}
	foreign := *meta
	foreign.UserPublicID = "other-owner"
	if _, err := svc.workspaceForAdmission(t.Context(), &foreign, send); err == nil {
		t.Fatal("foreign owner acquired managed source")
	}
}

func (b pluginScopeBackend) CreateWorkspace(_ context.Context, _ *session.Meta, id string) (string, error) {
	return id, os.MkdirAll(filepath.Join(b.root, id, "source"), 0700)
}
func (b pluginScopeBackend) SourceScope(_ context.Context, _ *session.Meta, id string) (plugincreation.SourceScope, error) {
	return plugincreation.SourceScope{PrivateRoot: b.root, Directory: filepath.Join(b.root, id, "source")}, nil
}
func (b pluginScopeBackend) RemoveWorkspace(_ context.Context, _ *session.Meta, id string) error {
	return os.RemoveAll(filepath.Join(b.root, id))
}
func (b pluginScopeBackend) AuthorOperation(context.Context, *session.Meta, string, string, map[string]any) (any, error) {
	return nil, nil
}

func TestPluginDraftSandboxScope(t *testing.T) {
	svc := newWorkingDirTestService(t, t.TempDir())
	meta := workingDirTestMeta()
	id, source, other := createSandboxDraft(t, svc, meta, "auto_approval")
	for _, mode := range []string{"workspace", "auto_approval"} {
		t.Run(mode, func(t *testing.T) {
			r, err := svc.workspaceForAdmission(t.Context(), meta, SendUserTurnRequest{ThreadID: id, Options: RunOptions{PermissionType: mode}})
			if err != nil {
				t.Fatal(err)
			}
			scope, err := r.runPathScope()
			if err != nil {
				t.Fatal(err)
			}
			if scope.WorkingDirAbs != scope.Sandbox.Scratch || len(scope.Sandbox.Roots) != 2 {
				t.Fatalf("unexpected workspace: %+v", scope.Sandbox)
			}
			file := filepath.Join(source, mode+".ts")
			if _, err := r.toolFileWrite(t.Context(), FileWriteArgs{FilePath: file, Content: "const reasoning = false"}); err != nil {
				t.Fatal(err)
			}
			if _, err := scope.ResolveExistingPath(file); err != nil {
				t.Fatal(err)
			}
			if _, cwd, err := r.commandScope(r.currentPermissionType(), map[string]any{"cwd": source}); err != nil || cwd != source {
				t.Fatalf("draft cwd %q: %v", cwd, err)
			}
			snapshot, err := r.collectModelContextSnapshot(t.Context(), r.currentPermissionType(), time.Now)
			if err != nil {
				t.Fatal(err)
			}
			if text := modelContextSnapshotText(snapshot); !strings.Contains(text, source) || strings.Contains(text, other) {
				t.Fatal("unexpected model-visible source scope")
			}
			alias := filepath.Join(source, "alias-"+mode)
			if err := os.Symlink(other, alias); err != nil {
				t.Fatal(err)
			}
			search := func(paths ...string) (readonlyGrepResult, error) {
				return r.toolReadonlyGrep(t.Context(), "reasoning", paths, nil, false, true, 10, 0)
			}
			refs, err := r.fileSearchResources(`{"query":"reasoning"}`)
			if err != nil || len(refs) != 1 || refs[0].Kind != "file" || refs[0].Value != scope.Sandbox.Scratch {
				t.Fatalf("missing default search root: %v %v", refs, err)
			}
			args, _ := json.Marshal(map[string]any{"query": "reasoning", "paths": []string{".", file}})
			refs, err = r.fileSearchResources(string(args))
			if err != nil || len(refs) != 2 || refs[0].Value != scope.Sandbox.Scratch || refs[1].Value != file {
				t.Fatalf("unexpected search roots: %v %v", refs, err)
			}
			cancelled, cancel := context.WithCancel(t.Context())
			cancel()
			if _, err := r.toolReadonlyGrep(cancelled, "reasoning", nil, nil, false, true, 1, 0); !errors.Is(err, context.Canceled) {
				t.Errorf("expected cancellation, got %v", err)
			}
			for _, path := range []string{filepath.Join(source, ".env"), filepath.Join(other, "secret")} {
				if err := os.WriteFile(path, []byte("reasoning private"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if result, err := search(); err != nil || len(result.Matches) != 0 {
				t.Fatalf("default search escaped scratch: %+v %v", result, err)
			}
			if result, err := search(".", file); err != nil || len(result.Matches) != 1 || result.Matches[0].Path != file {
				t.Fatalf("draft search: %+v %v", result, err)
			}
			if result, err := search(source); err != nil || len(result.Matches) == 0 {
				t.Fatalf("recursive search: %+v %v", result, err)
			} else {
				for _, match := range result.Matches {
					if strings.Contains(match.Text, "private") {
						t.Error("read a protected file")
					}
				}
			}
			link := filepath.Join(source, "link-"+mode)
			if err := os.Symlink(file, link); err != nil {
				t.Fatal(err)
			}
			for _, denied := range []string{other, filepath.Join(other, "absent"), alias, link, filepath.Join(source, ".env"), " "} {
				args, _ := json.Marshal(map[string]any{"query": "reasoning", "paths": []string{file, denied}})
				refs, err := r.fileSearchResources(string(args))
				if err == nil || len(refs) != 0 {
					t.Errorf("prepared mixed roots: %v %v", refs, err)
				}
				var deniedErr *fltools.PreparationError
				if denied != " " && (!errors.As(err, &deniedErr) || deniedErr.Code != "sandbox_access_denied") {
					t.Errorf("expected scope denial for %q, got %v", denied, err)
				}
				if result, err := search(file, denied); err == nil || len(result.Matches) != 0 {
					t.Errorf("searched before validating all roots: %q matches=%d error=%v", denied, len(result.Matches), err)
				}
			}
			if os.Getenv("FLOWER_NATIVE_SANDBOX_TEST") == "1" {
				checkDraftProcess(t, scope, source, other, alias, file)
			}
			for _, path := range []string{other, filepath.Dir(source), alias, svc.stateDir, filepath.Dir(scope.Sandbox.Scratch), filepath.Join(source, ".env")} {
				if _, err := scope.ResolveTargetPath(filepath.Join(path, "unexpected")); err == nil {
					t.Errorf("unexpected access to %s", path)
				}
				if _, err := r.workspaceScope([]WorkspaceGrant{{Kind: "write", Value: path}}); err == nil {
					t.Errorf("unexpected grant for %s", path)
				}
			}
			if _, err := svc.WorkspaceAccess(t.Context(), meta, id, &WorkspaceAccessChange{Action: "add", Grant: WorkspaceGrant{Kind: "write", Value: source}}); err == nil {
				t.Error("draft source persisted as an additional grant")
			}
			r.host.authorityThreadID = "ordinary-thread"
			if result, err := search(source); err == nil || len(result.Matches) != 0 {
				t.Error("unbound thread searched draft source")
			}
			ordinary, err := r.runPathScope()
			if err != nil || len(ordinary.Sandbox.Roots) != 1 {
				t.Fatal("project path without a live binding granted access", err)
			}
			r.host.authorityThreadID = id
			foreign := *meta
			foreign.UserPublicID = "another-user"
			r.sessionMeta = &foreign
			if _, err := r.runPathScope(); err == nil {
				t.Error("foreign user acquired draft source")
			}
		})
	}
	if err := os.Rename(source, source+"-moved"); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(other, source); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.workspaceForAdmission(t.Context(), meta, SendUserTurnRequest{ThreadID: id, Options: RunOptions{PermissionType: "auto_approval"}}); !errors.Is(err, ErrPluginWorkspaceUnavailable) {
		t.Fatalf("redirected source: %v", err)
	}
}

func checkDraftProcess(t *testing.T, scope runPathScope, source, other, alias, file string) {
	t.Helper()
	for _, path := range []string{filepath.Join(other, "private"), filepath.Join(source, ".env"), filepath.Join(filepath.Dir(source), "metadata")} {
		if err := os.WriteFile(path, []byte("private"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	const command = `set -eu
cd "$1"
cat "$2" > result
for target in .env ../metadata "$3/private" "$4/private"; do
  if cat "$target" 2>/dev/null; then exit 41; fi
  if (echo unexpected > "$target") 2>/dev/null; then exit 42; fi
done`
	launch, err := scope.Sandbox.Prepare(scope.WorkingDirAbs, []string{"/bin/sh", "-c", command, "draft", source, file, other, alias})
	if err != nil {
		t.Fatal(err)
	}
	defer launch.Close()
	if output, err := launch.Cmd.CombinedOutput(); err != nil {
		t.Fatalf("draft process: %v %s", err, output)
	}
	if data, err := os.ReadFile(filepath.Join(source, "result")); err != nil || string(data) != "const reasoning = false" {
		t.Fatal("missing draft output", err)
	}
}

func createSandboxDraft(t *testing.T, svc *Service, meta *session.Meta, mode string) (string, string, string) {
	t.Helper()
	state, err := filepath.EvalSymlinks(svc.stateDir)
	if err != nil {
		t.Fatal(err)
	}
	store, err := plugincreation.Open(filepath.Join(state, "drafts.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	product := plugincreation.New(store)
	product.SetBackend(pluginScopeBackend{filepath.Join(state, "author-workspaces")})
	svc.pluginCreation = product
	create := func(key string) (string, plugincreation.SourceScope) {
		draft, err := product.Create(t.Context(), meta, key)
		if err != nil {
			t.Fatal(err)
		}
		src, err := product.SourceScope(t.Context(), meta, draft.ID)
		if err != nil {
			t.Fatal(err)
		}
		return draft.ID, src
	}
	draft, source := create("current-draft")
	_, other := create("other-draft")
	owner, err := plugincreation.OwnerFromSession(meta)
	if err != nil {
		t.Fatal(err)
	}
	req := CreateThreadRequest{ClientRequestID: "draft-launch", WorkingDir: new(source.Directory), managedSource: &source, appDraftID: draft, PermissionType: mode}
	raw, err := json.Marshal(req)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.FreezeLaunch(t.Context(), owner, draft, req.ClientRequestID, string(raw)); err != nil {
		t.Fatal(err)
	}
	thread, err := svc.CreateThreadWithOptions(t.Context(), meta, req)
	if err != nil {
		t.Fatal(err)
	}
	return thread.ThreadID, source.Directory, other.Directory
}

func TestPluginDraftManagedSourceAdmissionRecoveryAndScope(t *testing.T) {
	svc := newWorkingDirTestService(t, t.TempDir())
	store, err := plugincreation.Open(filepath.Join(t.TempDir(), "drafts.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	product := plugincreation.New(store)
	product.SetBackend(pluginScopeBackend{root})
	svc.pluginCreation = product
	meta := workingDirTestMeta()
	owner, err := plugincreation.OwnerFromSession(meta)
	if err != nil {
		t.Fatal(err)
	}
	draft, err := product.Create(t.Context(), meta, "draft-request")
	if err != nil {
		t.Fatal(err)
	}
	sibling, err := product.Create(t.Context(), meta, "sibling-request")
	if err != nil {
		t.Fatal(err)
	}
	source, err := product.SourceScope(t.Context(), meta, draft.ID)
	if err != nil {
		t.Fatal(err)
	}
	// An arbitrary create request cannot claim managed source authority.
	req := CreateThreadRequest{ClientRequestID: "managed-create", WorkingDir: new(source.Directory)}
	if _, err = svc.buildThreadCreateSettings(t.Context(), meta, req); err == nil {
		t.Fatal("unbound create admitted private source")
	}
	req.managedSource = &source
	settings, err := svc.buildThreadCreateSettings(t.Context(), meta, req)
	if err != nil || settings.WorkingDir != source.Directory {
		t.Fatalf("managed source admission: %+v %v", settings, err)
	}
	snapshot, err := json.Marshal(req)
	if err != nil {
		t.Fatal(err)
	}
	draft, err = store.FreezeLaunch(t.Context(), owner, draft.ID, req.ClientRequestID, string(snapshot))
	if err != nil {
		t.Fatal(err)
	}
	resumed, err := svc.ResumePluginDraft(t.Context(), meta, draft.ID)
	if err != nil {
		t.Fatal(err)
	}
	again, err := svc.ResumePluginDraft(t.Context(), meta, draft.ID)
	if err != nil || resumed.ThreadID == "" || resumed.ThreadID != again.ThreadID {
		t.Fatalf("resume identity: %+v %v", again, err)
	}
	// Dedicated conversations remain readable by their canvas, but never enter
	// the ordinary paginated list or live sidebar baseline.
	ordinary, err := svc.CreateThread(t.Context(), meta, "Ordinary conversation", "", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.threadsDB.SetThreadPinned(t.Context(), meta.EndpointID, resumed.ThreadID, true); err != nil {
		t.Fatal(err)
	}
	page, err := svc.ListThreads(t.Context(), meta, 1, "")
	if err != nil || len(page.Threads) != 1 || page.Threads[0].ThreadID != ordinary.ThreadID || page.NextCursor != "" {
		t.Fatalf("ordinary list leaked or skipped a thread: %+v %v", page, err)
	}
	if _, err := svc.GetThread(t.Context(), meta, resumed.ThreadID); err != nil {
		t.Fatal(err)
	}
	baseline := collectRootBaseline(t, svc, meta)
	if len(baseline) != 1 || baseline[0].ThreadID != ordinary.ThreadID {
		t.Fatalf("baseline: %+v", baseline)
	}
	hostSettings, err := svc.threadsDB.GetThreadSettings(t.Context(), meta.EndpointID, resumed.ThreadID)
	if err != nil {
		t.Fatal(err)
	}
	host, err := svc.bindRunHostCapabilities(meta, hostSettings, nil)
	if err != nil {
		t.Fatal(err)
	}
	r := newRun(runOptions{StateDir: svc.stateDir, TaskFiles: &svc.taskFiles, AgentHomeDir: svc.agentHomeDir, WorkingDir: source.Directory, FilesystemScope: svc.scope, HostCapabilities: host, ThreadID: resumed.ThreadID, SessionMeta: meta, EndpointID: meta.EndpointID})
	ordinaryRun := newRun(runOptions{AgentHomeDir: svc.agentHomeDir, WorkingDir: svc.agentHomeDir, SessionMeta: meta})
	ordinaryRun.ensureSkillManager().userHome = t.TempDir()
	contextSnapshot, err := ordinaryRun.collectModelContextSnapshot(t.Context(), FlowerPermissionFullAccess, time.Now)
	if err != nil {
		t.Fatal(err)
	}
	for _, section := range contextSnapshot.Sections {
		if section.Key == "work_binding" {
			t.Fatal("ordinary model context contains plugin workspace guidance")
		}
		if section.Key == "skills" && strings.Contains(section.Text, "redeven-app-authoring") {
			t.Fatal("ordinary model context advertises plugin authoring")
		}
	}
	activationContext := contextWithToolAuthorizationSnapshot(t.Context(), PermissionSnapshot{SnapshotID: "authoring", PermissionType: FlowerPermissionFullAccess})
	if _, _, err := ordinaryRun.activateSkill(activationContext, "redeven-app-authoring"); err == nil {
		t.Fatal("ordinary run activated dedicated authoring skill")
	}
	assertAuthorTools := func(run *run, want int) {
		t.Helper()
		registry := NewInMemoryToolRegistry()
		if err := registerBuiltInTools(registry, run); err != nil {
			t.Fatal(err)
		}
		count := 0
		for _, def := range registry.Snapshot() {
			if strings.HasPrefix(def.Name, "app_author_") {
				count++
			}
		}
		if count != want {
			t.Fatalf("author tools=%d want=%d", count, want)
		}
	}
	assertAuthorTools(ordinaryRun, 0)
	assertAuthorTools(r, 6)
	r.ensureSkillManager().userHome = t.TempDir()
	contextSnapshot, err = r.collectModelContextSnapshot(t.Context(), FlowerPermissionFullAccess, time.Now)
	if err != nil || !strings.Contains(modelContextSnapshotText(contextSnapshot), pluginAuthoringSkillName) {
		t.Fatalf("dedicated catalog: %v", err)
	}
	guidanceCount := 0
	for _, section := range contextSnapshot.Sections {
		if section.Key == "work_binding" {
			guidanceCount++
			if !strings.Contains(section.Text, "app_author_get_status") || !strings.Contains(section.Text, pluginAuthoringSkillName) {
				t.Fatal("dedicated runtime context lost authoring guidance")
			}
		}
	}
	if guidanceCount != 1 {
		t.Fatalf("plugin workspace context sections=%d want=1", guidanceCount)
	}
	if _, _, err := r.activateSkill(activationContext, "redeven-app-authoring"); err != nil {
		t.Fatal(err)
	}
	scope, err := r.runPathScope()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = scope.ResolveTargetPath("ui/new.ts"); err != nil {
		t.Fatal(err)
	}
	task, err := r.prepareTaskFiles()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = scope.ResolveTargetPath(filepath.Join(task.Root, "result.txt")); err != nil {
		t.Fatal(err)
	}
	other, err := product.SourceScope(t.Context(), meta, sibling.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{other.Directory, filepath.Dir(source.Directory), root, filepath.Join(filepath.Dir(task.Root), "another-task")} {
		if _, err = scope.ResolveTargetPath(path); !errors.Is(err, filesystemscope.ErrPathOutsideScope) {
			t.Fatalf("private path %s: %v", path, err)
		}
	}
	foreign := *meta
	foreign.UserPublicID = "another-user"
	r.sessionMeta = &foreign
	assertAuthorTools(r, 0)
	if _, _, err := r.activateSkill(activationContext, pluginAuthoringSkillName); err == nil {
		t.Fatal("foreign owner loaded authoring skill")
	}
	if _, err = r.runPathScope(); !errors.Is(err, plugincreation.ErrNotFound) {
		t.Fatalf("foreign owner: %v", err)
	}
	r.sessionMeta = meta
	deleting, err := store.BeginDelete(t.Context(), owner, draft.ID, again.Revision)
	if err != nil {
		t.Fatal(err)
	}
	assertAuthorTools(r, 0)
	if _, _, err := r.activateSkill(activationContext, pluginAuthoringSkillName); err == nil {
		t.Fatal("deleting project loaded authoring skill")
	}
	if _, err = r.runPathScope(); !errors.Is(err, plugincreation.ErrDeleting) {
		t.Fatalf("deleted authority: %v", err)
	}
	if _, err = svc.DeletePluginDraft(t.Context(), meta, draft.ID, deleting.Revision); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(source.Directory); !os.IsNotExist(err) {
		t.Fatalf("deleted source remains: %v", err)
	}
	if _, err = os.Stat(other.Directory); err != nil {
		t.Fatalf("sibling removed: %v", err)
	}
	pending, err := product.Create(t.Context(), meta, "discard-pending")
	if err != nil {
		t.Fatal(err)
	}
	pendingSource, err := product.SourceScope(t.Context(), meta, pending.ID)
	if err != nil {
		t.Fatal(err)
	}
	pendingRequest := CreateThreadRequest{ClientRequestID: "discard-pending-create", WorkingDir: new(pendingSource.Directory)}
	raw, err := json.Marshal(pendingRequest)
	if err != nil {
		t.Fatal(err)
	}
	pending, err = store.FreezeLaunch(t.Context(), owner, pending.ID, pendingRequest.ClientRequestID, string(raw))
	if err != nil {
		t.Fatal(err)
	}
	removed, err := svc.DeletePluginDraft(t.Context(), meta, pending.ID, pending.Revision)
	if err != nil || removed.Lifecycle != "deleted" || removed.ThreadID == "" {
		t.Fatalf("pending launch cleanup: %+v %v", removed, err)
	}

}

func TestPluginDraftRecoversOwnershipBeforeSettingsAdmission(t *testing.T) {
	svc := newWorkingDirTestService(t, t.TempDir())
	store, err := plugincreation.Open(filepath.Join(t.TempDir(), "drafts.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	product := plugincreation.New(store)
	product.SetBackend(pluginScopeBackend{root})
	svc.pluginCreation = product
	meta := workingDirTestMeta()
	owner, _ := plugincreation.OwnerFromSession(meta)
	draft, err := product.Create(t.Context(), meta, "crash-project")
	if err != nil {
		t.Fatal(err)
	}
	source, err := product.SourceScope(t.Context(), meta, draft.ID)
	if err != nil {
		t.Fatal(err)
	}
	request := CreateThreadRequest{ClientRequestID: "crash-launch", WorkingDir: new(source.Directory)}
	raw, _ := json.Marshal(request)
	draft, err = store.FreezeLaunch(t.Context(), owner, draft.ID, request.ClientRequestID, string(raw))
	if err != nil {
		t.Fatal(err)
	}
	canonical, err := svc.threadRuntime.Create(t.Context(), flruntime.CreateThreadInput{RequestKey: flruntime.RequestKey(request.ClientRequestID)})
	if err != nil {
		t.Fatal(err)
	}
	draft, err = store.BindThread(t.Context(), owner, draft.ID, request.ClientRequestID, canonical.ThreadID.String())
	if err != nil {
		t.Fatal(err)
	}
	// Simulate interruption after durable ownership and before settings adoption.
	recovered, err := svc.ResumePluginDraft(t.Context(), meta, draft.ID)
	if err != nil || recovered.ThreadID != canonical.ThreadID.String() {
		t.Fatalf("recovery: %+v %v", recovered, err)
	}
	if _, err := svc.GetThread(t.Context(), meta, recovered.ThreadID); err != nil {
		t.Fatal(err)
	}
	page, err := svc.ListThreads(t.Context(), meta, 25, "")
	if err != nil || len(page.Threads) != 0 {
		t.Fatalf("recovered project leaked: %+v %v", page, err)
	}
	deleted, err := svc.DeletePluginDraft(t.Context(), meta, draft.ID, recovered.Revision)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.DeletePluginDraft(t.Context(), meta, draft.ID, deleted.Revision); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.threadRuntime.View(t.Context(), identity.ThreadID(recovered.ThreadID)); !errors.Is(err, flruntime.ErrThreadDeleted) && !errors.Is(err, flruntime.ErrThreadNotFound) {
		t.Fatalf("deleted thread returned: %v", err)
	}
}
