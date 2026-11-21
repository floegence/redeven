package ai

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

var errToolMediaExecutionActive = errors.New("tool media execution is active")
var errToolMediaMaintenanceBusy = errors.New("tool media maintenance yielded to a writer")

func (s *Service) sweepToolMedia(ctx context.Context, executionDeferred bool) (int, error) {
	if s == nil || s.floretMediaInventory == nil {
		return 0, nil
	}
	return s.toolMedia.sweepUnreferenced(ctx, func(ctx context.Context) ([]string, error) {
		inventory, err := s.floretMediaInventory(ctx)
		if err != nil {
			return nil, err
		}
		if !executionDeferred && !inventory.Idle {
			return nil, errToolMediaExecutionActive
		}
		refs := make([]string, 0, len(inventory.References))
		for _, reference := range inventory.References {
			if isToolMediaRef(reference.Attachment.ResourceRef) {
				refs = append(refs, reference.Attachment.ResourceRef)
			}
		}
		return refs, nil
	})
}

func (s *Service) requestMediaSweep(reason string) {
	if reason == "periodic" {
		s.workloadMu.Lock()
		defer s.workloadMu.Unlock()
		if s.mediaSweepCancel != nil || s.mediaSweepDeferred {
			return
		}
	}
	select {
	case s.mediaSweepWake <- reason:
	default:
	}
}

func (s *Service) yieldMediaSweepLocked() {
	if s.mediaSweepCancel != nil {
		s.mediaSweepDeferred = true
		s.mediaSweepCancel()
		s.mediaSweepCancel = nil
	}
}

func (s *Service) resumeMediaSweepLocked() {
	if s.mediaSweepDeferred && len(s.workloadLeases) == 0 {
		s.mediaSweepDeferred = false
		s.requestMediaSweep("foreground_settled")
	}
}

func (s *Service) runMediaSweeps() {
	for s.lifecycleCtx.Err() == nil {
		select {
		case <-s.lifecycleCtx.Done():
			return
		case reason := <-s.mediaSweepWake:
			s.workloadMu.Lock()
			if len(s.workloadLeases) != 0 {
				s.mediaSweepDeferred = true
				s.workloadMu.Unlock()
				continue
			}
			ctx, cancel := context.WithCancel(s.lifecycleCtx)
			s.mediaSweepCancel = cancel
			s.workloadMu.Unlock()
			removed, err := s.sweepToolMedia(ctx, false)
			cancel()
			s.workloadMu.Lock()
			s.mediaSweepCancel = nil
			s.workloadMu.Unlock()
			if err != nil && !errors.Is(err, errToolMediaExecutionActive) && !errors.Is(err, errToolMediaMaintenanceBusy) && !errors.Is(err, context.Canceled) && s.log != nil {
				s.log.Warn("ai: tool media retention failed", "reason", reason, "error", err)
			} else if removed > 0 && s.log != nil {
				s.log.Info("ai: tool media retention reclaimed snapshots", "reason", reason, "count", removed)
			}
		}
	}
}

// sweepUnreferenced serializes new snapshots with one complete canonical
// retention snapshot. The caller must establish that execution is inactive;
// current-view or active-path inventories are never sufficient for deletion.
func (store toolMediaStore) sweepUnreferenced(ctx context.Context, retained func(context.Context) ([]string, error)) (int, error) {
	if store.writes == nil || retained == nil {
		return 0, errors.New("tool media retention authority is unavailable")
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	scan, release, acquired := store.writes.collect(ctx)
	if !acquired {
		return 0, errToolMediaMaintenanceBusy
	}
	defer release()
	ctx = scan
	var candidates []string
	if err := store.visitCandidates(ctx, func(path string) { candidates = append(candidates, path) }); err != nil || len(candidates) == 0 {
		return 0, err
	}
	references, err := retained(ctx)
	if err != nil {
		return 0, err
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	keep := make(map[string]struct{}, len(references))
	for _, ref := range references {
		if err := ctx.Err(); err != nil {
			return 0, err
		}
		if !isToolMediaRef(ref) {
			continue
		}
		path, err := store.path(ref)
		if err != nil {
			return 0, err
		}
		keep[path] = struct{}{}
	}
	removed := 0
	for _, path := range candidates {
		if err := ctx.Err(); err != nil {
			return removed, err
		}
		if _, owned := keep[path]; owned {
			continue
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return removed, err
		}
		removed++
	}
	return removed, nil
}

func (store toolMediaStore) visitCandidates(ctx context.Context, visit func(string)) error {
	return filepath.WalkDir(store.directory, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			if errors.Is(walkErr, os.ErrNotExist) && path == store.directory {
				return nil
			}
			return walkErr
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		relative, err := filepath.Rel(store.directory, path)
		if err != nil {
			return err
		}
		parts := strings.Split(filepath.ToSlash(relative), "/")
		if len(parts) != 2 {
			return nil
		}
		candidate := false
		if parts[0] == "images" {
			dot := strings.LastIndexByte(parts[1], '.')
			if dot > 0 {
				candidate = imageSnapshotResourcePattern.MatchString("image://" + parts[1][:dot] + "/" + parts[1][dot+1:])
			}
		}
		if !candidate && strings.HasSuffix(parts[1], ".png") {
			candidate = computerFrameResourcePattern.MatchString("computer://" + parts[0] + "/" + strings.TrimSuffix(parts[1], ".png"))
		}
		if !candidate {
			return nil
		}
		visit(path)
		return nil
	})
}
