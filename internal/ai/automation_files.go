package ai

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/session"
)

// The retained thread binding, never a client path, selects a run's files.
func boundAutomationRun(ctx context.Context, store *automation.Store, meta *session.Meta, thread string) (automation.Run, bool, error) {
	if store == nil || thread == "" {
		return automation.Run{}, false, nil
	}
	owner, err := automation.OwnerFromSession(meta)
	if err != nil {
		return automation.Run{}, false, err
	}
	_, binding, err := store.WorkflowForThread(ctx, owner, thread)
	if errors.Is(err, automation.ErrNotFound) {
		return automation.Run{}, false, nil
	}
	if err != nil {
		return automation.Run{}, false, err
	}
	if binding.RunID == "" {
		return automation.Run{}, false, nil
	}
	current, err := store.Run(ctx, owner, binding.RunID)
	return current, current.Definition.Format == automation.FlowFormat, err
}

// Only an execution's retained outputs may be presented as managed deliveries.
// Scratch, internal state and other runs retain their existing boundaries.
func openAutomationOutput(ctx context.Context, store *automation.Store, meta *session.Meta, thread, path string) (*os.File, string, bool, error) {
	current, found, err := boundAutomationRun(ctx, store, meta, thread)
	if err != nil || !found {
		return nil, "", found, err
	}
	if !store.ManagedWorkspace(current) {
		return nil, "", false, nil
	}
	relative, matches := current.FileRelativePath(path)
	if !matches {
		return nil, "", false, nil
	}
	if !strings.HasPrefix(relative, "outputs/") {
		return nil, "", true, filesystemscope.ErrPathOutsideScope
	}
	owner, err := automation.OwnerFromSession(meta)
	if err != nil {
		return nil, "", true, err
	}
	file, err := store.File(ctx, owner, current.ID, relative)
	return file, filepath.Join(current.Directory, filepath.FromSlash(relative)), true, err
}
