package ai

import (
	"context"
	"crypto/sha256"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/projects"
	"github.com/google/uuid"
)

func TestProjectHandoff(t *testing.T) {
	ctx := t.Context()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	state, source := filepath.Join(root, "state"), filepath.Join(root, "code")
	for _, directory := range []string{state, source} {
		if err := os.Mkdir(directory, 0700); err != nil {
			t.Fatal(err)
		}
	}
	initializeWorkerTestRepository(t, source, "before")
	base := workerTestGit(t, source, "rev-parse", "HEAD")
	registry, err := filesystemscope.NewDefaultRegistry(root)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(state, "test.sqlite")
	store, err := projects.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { store.Close() }()
	meta := testSendTurnMeta()
	owner := meta.PersonalOwner()
	project, err := store.Apply(ctx, owner, "", "create", "", projects.Change{WorkerAgents: []string{"codex"}, Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Apply(ctx, owner, project, "repositories", "", projects.Change{Revision: 1, Name: "Code", Path: source, RequestID: uuid.NewString()}); err != nil {
		t.Fatal(err)
	}
	workspace, err := store.Workspace(ctx, owner, project)
	if err != nil {
		t.Fatal(err)
	}
	role, repo := workspace.Roles[0].ID, workspace.Repositories[0].ID
	bind := func(binding context.Context, thread string) {
		request := uuid.NewString()
		digest := sha256.Sum256([]byte(thread))
		if err := store.PrepareThread(binding, owner, project, role, 1, request, digest[:]); err != nil {
			t.Fatal(err)
		}
		if err := store.BindThread(binding, owner, project, role, 1, request, thread); err != nil {
			t.Fatal(err)
		}
	}
	bind(ctx, "source")
	bind(projects.WithDelivery(ctx, projects.Delivery{Goal: "Implement", Criteria: "Tests", Repository: repo, Workers: []string{"codex"}, Scope: &projects.DeliveryScope{Baseline: base, SourceThread: "source", Worker: "codex", Version: "v1", Expires: time.Now().Add(time.Minute).UnixMilli()}}), "job")
	item, err := store.ThreadWorkItem(ctx, owner, project, role, "job")
	if err != nil {
		t.Fatal(err)
	}
	manager := &workerAgentManager{store: store}
	service := &Service{scope: registry, workerAgents: manager, stateDir: state}
	attempt := projects.WorkerRun{ID: uuid.NewString(), ThreadID: "job", WorkItemID: item.ID, RoleID: role, ProjectID: project, RepositoryID: repo, WorkerID: "codex", Task: item.Goal}
	reserve := func() error {
		return store.ReserveWorker(ctx, owner, attempt, attempt.ID, attempt.ID, attempt.ID, "v1", source)
	}
	if err := reserve(); err != nil {
		t.Fatal(err)
	}
	if err := store.WorkerStarted(ctx, attempt.ID); err != nil {
		t.Fatal(err)
	}
	request := workerAgentStartRequest{Scope: item.Scope, StateDir: state, WorkingDir: source, WorkItemID: item.ID}
	if err := request.useDeliveryCopy(ctx); err != nil {
		t.Fatal(err)
	}
	first := request.WorkingDir
	if err := os.WriteFile(filepath.Join(first, "value.sh"), []byte("echo partial\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("value.sh", filepath.Join(first, "link")); err != nil {
		t.Fatal(err)
	}
	patch, err := deliveryPatch(ctx, first, base)
	if err != nil {
		t.Fatal(err)
	}
	checking, cancel := context.WithCancel(ctx)
	defer cancel()
	request.AuthorizeDevelopment = func(context.Context) error {
		cancel()
		return projects.ErrConflict
	}
	request.VerificationCommand = "exit 0"
	capture := &workerAgentOutputCapture{workID: attempt.ID}
	if err = manager.finishDelivery(checking, request, capture, "completed"); err == nil || checking.Err() == nil {
		t.Fatal("expected cancellation at independent verification", err)
	}
	request.AuthorizeDevelopment = nil
	proof, err := store.DeliveryEvidence(ctx, owner, project, item.ID)
	if err != nil || proof.ExitCode == 0 || proof.Patch != patch || proof.Output != "" {
		t.Fatal("lost partial evidence or credited cancelled check", err)
	}
	edit := ProjectHandoffRequest{Run: attempt.ID, Digest: proof.Digest, EditID: uuid.NewString(), Action: "edit"}
	if _, err = service.ProjectHandoff(ctx, meta, project, item.ID, edit); err == nil {
		t.Fatal("edited while running")
	}
	if err = store.SettleWorker(ctx, attempt.ID, "interrupted", "confirmed stopped"); err != nil {
		t.Fatal(err)
	}
	if err = store.AcknowledgeWorker(ctx, owner, project, role, "job", attempt.ID); err != nil {
		t.Fatal(err)
	}
	other := *meta
	other.UserPublicID = "other"
	if _, err = service.ProjectHandoff(ctx, &other, project, item.ID, edit); err == nil {
		t.Fatal("other owner edited")
	}
	result, err := service.ProjectHandoff(ctx, meta, project, item.ID, edit)
	if err != nil || len(result.Files) != 1 || result.Files["value.sh"] != "echo partial\n" {
		t.Fatal(result, err)
	}
	attempt.ID, attempt.Predecessor = uuid.NewString(), attempt.ID
	if reserve() == nil {
		t.Fatal("admitted during edit")
	}
	if err = store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = projects.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	manager.store = store
	if _, err = service.ProjectHandoff(ctx, meta, project, item.ID, edit); err != nil {
		t.Fatal("resume edit", err)
	}
	edit.Action = "discard"
	if _, err = service.ProjectHandoff(ctx, meta, project, item.ID, edit); err != nil {
		t.Fatal(err)
	}
	edit.Action, edit.EditID = "edit", uuid.NewString()
	if _, err = service.ProjectHandoff(ctx, meta, project, item.ID, edit); err != nil {
		t.Fatal(err)
	}
	edit.Action = "return"
	for _, name := range []string{"test.sh", "../other", "link", ".git/config"} {
		edit.Files = map[string]string{name: "not allowed"}
		if _, err = service.ProjectHandoff(ctx, meta, project, item.ID, edit); err == nil {
			t.Fatal(name)
		}
	}
	edit.Files = map[string]string{"value.sh": "echo manual\n"}
	if _, err = service.ProjectHandoff(ctx, meta, project, item.ID, edit); err != nil {
		t.Fatal(err)
	}
	if _, err = service.ProjectHandoff(ctx, meta, project, item.ID, edit); err == nil || !errors.Is(reserve(), projects.ErrConflict) {
		t.Fatal("stale return or admission")
	}
	item, err = store.ProjectWorkItem(ctx, owner, project, item.ID)
	if err != nil || item.Editing || item.ReturnedDigest == "" || item.Generation == "" || item.Status != "interrupted" {
		t.Fatal(item, err)
	}
	updated, err := store.DeliveryEvidence(ctx, owner, project, item.ID)
	if err != nil || updated.Patch != patch || !strings.Contains(updated.ReturnedPatch, "+echo manual") || validateDeliverySnapshot(ctx, state, item, proof) == nil || validateDeliverySnapshot(ctx, state, item, updated) != nil {
		t.Fatal(updated, err)
	}
	attempt.ReturnedDigest = item.ReturnedDigest
	if err = reserve(); err != nil {
		t.Fatal(err)
	}
	request.WorkingDir, request.Generation, request.Predecessor = source, item.Generation, item.LastRun
	if err = request.useDeliveryCopy(ctx); err != nil {
		t.Fatal(err)
	}
	for directory, want := range map[string]string{first: "echo partial\n", request.WorkingDir: "echo manual\n"} {
		if data, err := os.ReadFile(filepath.Join(directory, "value.sh")); err != nil || string(data) != want {
			t.Fatal(directory, err)
		}
	}
	if err := store.WorkerStarted(ctx, attempt.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.RecordDeliveryEvidence(ctx, projects.DeliveryEvidence{Patch: updated.ReturnedPatch, RunID: attempt.ID, Command: "fixture", ExitCode: 0}); err != nil {
		t.Fatal(err)
	}
	if err := store.SettleWorker(ctx, attempt.ID, "completed", "fixture"); err != nil {
		t.Fatal(err)
	}
	if err := store.RecordWorkOutputRead(ctx, owner, project, role, "job", attempt.ID, 1); err != nil {
		t.Fatal(err)
	}
	if err := store.AcknowledgeWorker(ctx, owner, project, role, "job", attempt.ID); err != nil {
		t.Fatal(err)
	}
	if err := store.AcceptWorkItem(ctx, owner, project, role, "job", attempt.ID, "fixture evidence"); err != nil {
		t.Fatal(err)
	}
	dependent := projects.WorkItem{Dependencies: []projects.WorkDependency{{Item: item.ID, Run: attempt.Predecessor}}}
	if manager.checkRelatedWork(ctx, state, owner, project, dependent) == nil {
		t.Fatal("accepted old attempt")
	}
	dependent.Dependencies[0].Run = attempt.ID
	if err := manager.checkRelatedWork(ctx, state, owner, project, dependent); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(request.WorkingDir, "value.sh"), []byte("echo stale\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if manager.checkRelatedWork(ctx, state, owner, project, dependent) == nil {
		t.Fatal("accepted modified prerequisite")
	}
	if workerTestGit(t, source, "status", "--porcelain") != "" {
		t.Fatal("source changed")
	}
}
