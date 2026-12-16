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

type AutomationPresentation struct {
	Path   string `json:"path"`
	Title  string `json:"title"`
	NodeID string `json:"node_id"`
	Status string `json:"status"`
}

// Project successful file_present receipts from the run's own attempt threads.
func (s *Service) AutomationPresentations(ctx context.Context, meta *session.Meta, current automation.Run) ([]AutomationPresentation, error) {
	out := []AutomationPresentation{}
	seen := map[string]bool{}
	for _, a := range current.Attempts {
		if a.Invalidated || a.ThreadID == "" {
			continue
		}
		cursor := ""
		for {
			page, err := s.deliveredTaskFiles(ctx, meta, a.ThreadID, cursor)
			if err != nil {
				return nil, err
			}
			for _, f := range page.Files {
				if f.AutomationRunID != current.ID || f.ThreadID != a.ThreadID || !strings.HasPrefix(f.RunPath, "outputs/") || seen[f.RunPath] {
					continue
				}
				seen[f.RunPath] = true
				out = append(out, AutomationPresentation{Path: f.RunPath, Title: f.Title, NodeID: a.NodeID, Status: f.Status})
			}
			cursor = page.NextCursor
			if cursor == "" {
				break
			}
		}
	}
	return out, nil
}

// The retained thread binding, never a client path, selects a run's files.
func boundAutomationRun(ctx context.Context, store *automation.Store, meta *session.Meta, thread string) (automation.Run, bool, error) {
	if store == nil || thread == "" {
		return automation.Run{}, false, nil
	}
	owner, err := automationOwnerForContext(ctx, meta)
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
	relative, matches := current.FileRelativePath(path)
	if !matches {
		return nil, "", false, nil
	}
	if !strings.HasPrefix(relative, "outputs/") {
		failure := deliveryPathError("automation_output_required", "Present an existing final file in this automation run's outputs/ directory.", "automation_outputs")
		failure.Cause = filesystemscope.ErrPathOutsideScope
		return nil, "", true, failure
	}
	owner, err := automationOwnerForContext(ctx, meta)
	if err != nil {
		return nil, "", true, err
	}
	file, err := store.File(ctx, owner, current.ID, relative)
	return file, filepath.Join(current.Directory, filepath.FromSlash(relative)), true, err
}
