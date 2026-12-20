package ai

import (
	"context"
	"errors"
	"path/filepath"
	"strings"

	"github.com/floegence/redeven/internal/session"
)

// The caller names a file, never a source thread or destination. Recheck the
// private membership at dispatch, including after a pending approval.
func (s *Service) sideFileCopier(bind runScopeBinder, parent, child string) func(context.Context, *session.Meta, string, string) (map[string]any, error) {
	return func(ctx context.Context, meta *session.Meta, thread, path string) (map[string]any, error) {
		if err := requireRWX(meta); err != nil {
			return nil, err
		}
		bound, err := bind(ctx)
		if err != nil {
			return nil, err
		}
		side, ok := sideSessionFromContext(bound)
		if !ok || thread != child || side.child != child || side.parent != parent || !side.matches(meta) {
			return nil, errReadPermissionDenied
		}
		settings, err := s.threadsDB.GetThreadSettings(bound, side.storageEndpoint, parent)
		if err != nil {
			return nil, err
		}
		if settings == nil || !settings.WorkspaceReady || settings.NamespacePublicID != side.storageNamespace {
			return nil, ErrThreadWorkspaceUnavailable
		}
		// Share access with running tools. Only cleanup and exclusive snapshots
		// need to wait for the read. Never freeze the parent or join its jobs.
		release, err := s.taskFiles.acquire(ctx, parent)
		if err != nil {
			return nil, err
		}
		defer release()
		return copySideFile(ctx, s.stateDir, parent, child, path)
	}
}

func copySideFile(ctx context.Context, state, parent, child, path string) (_ map[string]any, err error) {
	state, err = filepath.EvalSymlinks(state)
	if err != nil {
		return nil, err
	}
	from, err := taskFiles(state, parent)
	if err != nil {
		return nil, err
	}
	to, err := taskFiles(state, child)
	if err != nil || parent == child {
		return nil, errReadPermissionDenied
	}
	path = filepath.FromSlash(path)
	if path != filepath.Clean(path) || strings.ContainsAny(path, "\r\n") {
		return nil, errInvalidToolPath
	}
	if filepath.IsAbs(path) {
		path, err = filepath.Rel(from.Scratch, path)
		if err != nil {
			return nil, errInvalidToolPath
		}
	}
	if !filepath.IsLocal(path) || strings.Contains(path, ":") {
		return nil, errInvalidToolPath
	}
	src, err := openOwnedScratch(state, parent)
	if err != nil {
		return nil, ErrThreadWorkspaceUnavailable
	}
	defer func() { src.Close() }()
	parts := strings.Split(path, string(filepath.Separator))
	for _, part := range parts[:len(parts)-1] {
		next, err := openTaskDirectory(src, part, false)
		if err != nil {
			return nil, err
		}
		src.Close()
		src = next
	}
	name := filepath.Base(path)
	if !taskFileComponent(name) {
		return nil, errInvalidToolPath
	}
	info, err := src.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("expected a regular parent scratch file")
	}
	dst, err := openOwnedScratch(state, child)
	if err != nil {
		return nil, ErrThreadWorkspaceUnavailable
	}
	defer dst.Close()
	dir, err := newProductRequestID("parent-")
	if err != nil {
		return nil, err
	}
	staging := "." + dir
	if err := dst.Mkdir(staging, 0700); err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, dst.RemoveAll(staging))
		}
	}()
	work, err := openTaskDirectory(dst, staging, false)
	if err != nil {
		return nil, err
	}
	defer work.Close()
	if err := copyTaskFile(ctx, src, work, name, info); err != nil {
		return nil, err
	}
	// The parent may replace a path while the open descriptor still reads
	// successfully. Check the original relative path again before publishing.
	root, err := openOwnedScratch(state, parent)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	after, err := root.Lstat(path)
	if err != nil || !sameTaskFile(info, after) {
		return nil, errors.New("parent working file changed during copy")
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err := dst.Rename(staging, dir); err != nil {
		return nil, err
	}
	return map[string]any{"file_path": filepath.Join(to.Scratch, dir, name), "display_name": name, "size_bytes": info.Size()}, nil
}
