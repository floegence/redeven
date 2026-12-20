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

func (r *run) openRediWorkerThread(ctx context.Context, binding ProjectThreadBinding, item projects.WorkItem, scope nativeWorkerScope, model, work string) (*rediWorkerThread, error) {
	path, err := rediWorkerStore(r.stateDir, binding.ProjectID, item.ID)
	if err != nil {
		return nil, err
	}
	binding.ThreadID = "" // resuming the same work item in a new role chat is allowed
	signature, err := json.Marshal([]any{r.sessionMeta.PersonalOwner(), binding, item.RepositoryID, item.Generation, scope, model})
	if err != nil {
		return nil, err
	}
	key := flruntime.RequestKey(fmt.Sprintf("worker-%x", sha256.Sum256(signature)))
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
