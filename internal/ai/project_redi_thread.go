package ai

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/google/uuid"
)

// A project Worker never registers a root, a sidebar entry or an observer on
// the Environment runtime. Only the original role's sealed report crosses back.
func rediWorkerStore(state, project, item string) (string, error) {
	if !filepath.IsAbs(state) || uuid.Validate(item) != nil || uuid.Validate(project) != nil {
		return "", projects.ErrInvalid
	}
	root := filepath.Join(storagecontract.LocationPath(state, "projects"), "worker-threads", project, item)
	relative, err := filepath.Rel(state, root)
	if err != nil || !filepath.IsLocal(relative) {
		return "", projects.ErrInvalid
	}
	parent, err := os.OpenRoot(state)
	if err != nil {
		return "", err
	}
	for _, part := range strings.Split(relative, string(filepath.Separator)) {
		child, err := openTaskDirectory(parent, part, true)
		parent.Close()
		if err != nil {
			return "", err
		}
		parent = child
	}
	defer parent.Close()
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		info, err := parent.Lstat("floret.sqlite" + suffix)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil || !info.Mode().IsRegular() {
			return "", projects.ErrInvalid
		}
	}
	physical, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", err
	}
	return filepath.Join(physical, "floret.sqlite"), nil
}

// Only a matching input scope can continue a conversation. A change to role,
// selected material, extension grants or working copy starts a fresh context.
type rediWorkerThread struct {
	host    *flruntime.Host
	threads flruntime.ThreadService
	thread  flruntime.ThreadView
	agent   *flruntime.Agent
}

// Keep the released JSON field order, reference casing and empty collections
// stable. A new conversation can continue the same item. Adding a display
// field to projects.ThreadBinding must never change this persisted identity.
type workerGrantRef struct {
	ID       string
	Revision int64
}
type workerRoleIdentity struct {
	Delivery    bool
	Manager     bool
	Disabled    bool
	WorkItemID  string
	ProjectID   string
	RoleID      string
	RoleName    string
	RoleSoul    string
	RoleVersion int64
	RoleSkills  []string
	RoleMCP     []workerGrantRef
	RolePlugins []workerGrantRef
	RoleWorkers []string
	ThreadID    string
	Archived    bool
	Namespace   string
	Environment string
	Actor       string
}

func workerConversationKey(owner session.PersonalDataOwner, b projects.ThreadBinding, item projects.WorkItem, scope nativeWorkerScope, model string) (flruntime.RequestKey, error) {
	role := workerRoleIdentity{
		Delivery: b.Delivery, Manager: b.Manager, Disabled: b.Disabled, WorkItemID: b.WorkItemID, ProjectID: b.ProjectID, RoleID: b.RoleID, RoleName: b.RoleName, RoleSoul: b.RoleSoul, RoleVersion: b.RoleVersion,
		RoleSkills: append([]string(nil), b.RoleSkills...), RoleMCP: make([]workerGrantRef, len(b.RoleMCP)), RolePlugins: make([]workerGrantRef, len(b.RolePlugins)), RoleWorkers: append([]string(nil), b.RoleWorkers...),
		Archived: b.Archived, Namespace: b.Namespace, Environment: b.Environment, Actor: b.Actor,
	}
	for i, ref := range b.RoleMCP {
		role.RoleMCP[i] = workerGrantRef(ref)
	}
	for i, ref := range b.RolePlugins {
		role.RolePlugins[i] = workerGrantRef(ref)
	}
	signature, err := json.Marshal([]any{owner, role, item.RepositoryID, item.Generation, scope, model})
	if err != nil {
		return "", err
	}
	return flruntime.RequestKey(fmt.Sprintf("worker-%x", sha256.Sum256(signature))), nil
}

func (r *run) openRediWorkerThread(ctx context.Context, binding projects.ThreadBinding, item projects.WorkItem, scope nativeWorkerScope, model, work string) (*rediWorkerThread, error) {
	path, err := rediWorkerStore(r.stateDir, binding.ProjectID, item.ID)
	if err != nil {
		return nil, err
	}
	key, err := workerConversationKey(r.sessionMeta.PersonalOwner(), binding, item, scope, model)
	if err != nil {
		return nil, err
	}
	host, err := openFloretHost(ctx, path, nil, r.log, flruntime.Open)
	if err != nil {
		return nil, err
	}
	worker := &rediWorkerThread{host: host}
	defer func() {
		if worker.threads == nil {
			host.Shutdown(context.Background())
		}
	}()
	threads, err := host.ThreadService(flruntime.AgentFactoryFunc(func(_ context.Context, req flruntime.AgentRequest) (*flruntime.Agent, error) {
		// Reopening a store must never authorize recovery of another attempt.
		if req.RequestKey != work || req.ThreadID != worker.thread.ThreadID || worker.agent == nil {
			return nil, ErrProjectThreadScope
		}
		return worker.agent, nil
	}))
	if err != nil {
		return nil, err
	}
	thread, err := threads.Create(ctx, flruntime.CreateThreadInput{RequestKey: key})
	if err != nil {
		return nil, err
	}
	if thread.Activity != flruntime.ThreadActivityIdle || len(thread.Queue) != 0 {
		return nil, projects.ErrConflict
	}
	worker.thread, worker.threads = thread, threads
	return worker, nil
}

func (w *rediWorkerThread) send(ctx context.Context, agent *flruntime.Agent, work string, input flruntime.UserInput) (temporaryChatReply, error) {
	w.agent = agent
	if err := w.host.Activate(ctx); err != nil {
		return temporaryChatReply{}, err
	}
	return sendBoundChat(ctx, w.threads, w.thread, flruntime.RequestKey(work), input)
}
