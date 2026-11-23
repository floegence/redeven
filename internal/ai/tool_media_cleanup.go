package ai

import (
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/floegence/floret/v7/identity"
)

var errToolMediaExecutionActive = errors.New("tool media execution is active")
var errToolMediaMaintenanceBusy = errors.New("tool media maintenance yielded to a writer")

const maxRetainedMediaOwners = 256

type retainedMediaCandidates struct {
	paths  [sha256.Size]byte
	owners map[identity.ThreadID]struct{}
}

func mediaCandidateDigest(paths []string) (digest [sha256.Size]byte) {
	hash := sha256.New()
	for _, path := range paths {
		io.WriteString(hash, path)
		hash.Write([]byte{0})
	}
	hash.Sum(digest[:0])
	return digest
}

func (s *Service) alreadyRetained(ctx context.Context, candidates []string) bool {
	previous := &s.mediaSweepRetained
	if len(previous.owners) == 0 || previous.paths != mediaCandidateDigest(candidates) || s.floretThreadReadiness == nil {
		return false
	}
	for owner := range previous.owners {
		state, err := s.floretThreadReadiness(ctx, owner)
		if err != nil || state.ThreadID != owner || !state.Ready {
			return false
		}
	}
	return true
}

func (s *Service) sweepToolMedia(ctx context.Context, executionDeferred bool) (int, error) {
	if s == nil || s.floretMediaInventory == nil {
		return 0, nil
	}
	return s.toolMedia.collectCandidates(ctx, func(ctx context.Context, candidates []string) (int, error) {
		if s.alreadyRetained(ctx, candidates) {
			return 0, ctx.Err()
		}
		s.mediaSweepRetained = retainedMediaCandidates{}
		if err := ctx.Err(); err != nil {
			return 0, err
		}
		inventory, err := s.floretMediaInventory(ctx)
		if err != nil {
			return 0, err
		}
		if !executionDeferred && !inventory.Idle {
			return 0, errToolMediaExecutionActive
		}
		refs := make([]string, 0, len(inventory.References))
		owners := make(map[identity.ThreadID]struct{})
		for _, reference := range inventory.References {
			if isToolMediaRef(reference.Attachment.ResourceRef) {
				refs = append(refs, reference.Attachment.ResourceRef)
				if owners != nil {
					owners[reference.ThreadID] = struct{}{}
					if reference.ThreadID == "" || len(owners) > maxRetainedMediaOwners {
						owners = nil
					}
				}
			}
		}
		kept, removed, err := s.toolMedia.collectUnreferenced(ctx, candidates, refs)
		if err == nil && len(kept) > 0 && len(owners) > 0 && inventory.Idle {
			s.mediaSweepRetained = retainedMediaCandidates{paths: mediaCandidateDigest(kept), owners: owners}
		}
		return removed, err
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

func (store toolMediaStore) collectCandidates(ctx context.Context, collect func(context.Context, []string) (int, error)) (int, error) {
	if store.writes == nil || collect == nil {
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
	return collect(ctx, candidates)
}

func (store toolMediaStore) collectUnreferenced(ctx context.Context, candidates, references []string) ([]string, int, error) {
	if err := ctx.Err(); err != nil {
		return nil, 0, err
	}
	keep := make(map[string]struct{}, len(references))
	for _, ref := range references {
		if err := ctx.Err(); err != nil {
			return nil, 0, err
		}
		if !isToolMediaRef(ref) {
			continue
		}
		path, err := store.path(ref)
		if err != nil {
			return nil, 0, err
		}
		keep[path] = struct{}{}
	}
	removed := 0
	kept := candidates[:0]
	for _, path := range candidates {
		if err := ctx.Err(); err != nil {
			return nil, removed, err
		}
		if _, owned := keep[path]; owned {
			kept = append(kept, path)
			continue
		}
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return nil, removed, err
		}
		removed++
	}
	return kept, removed, ctx.Err()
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
