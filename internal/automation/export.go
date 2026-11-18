package automation

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/filesystemscope"
)

// Export is a host effect, outside the model's filesystem policy. Recheck the
// destination grant and pin the opened directory before creating anything.
func (s *Store) openExport(path string) (*os.Root, error) {
	if s.sourceScope == nil || !filepath.IsAbs(path) {
		return nil, ErrUnauthorized
	}
	resolved, err := s.sourceScope.Resolve(path, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true, ForWrite: true})
	if err != nil {
		return nil, err
	}
	state := filepath.Dir(s.workspaceRoot)
	rel, err := filepath.Rel(state, resolved.RealAbs)
	if err != nil || filepath.IsLocal(rel) {
		return nil, ErrUnauthorized
	}
	before, err := s.sourceScope.OpenRead(resolved.RealAbs)
	if err != nil {
		return nil, err
	}
	defer before.Close()
	expected, err := before.Stat()
	if err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(resolved.RealAbs)
	if err != nil {
		return nil, err
	}
	actual, err := root.Stat(".")
	if err != nil || !os.SameFile(expected, actual) {
		root.Close()
		return nil, ErrConflict
	}
	return root, nil
}

func (s *Store) exportOutputs(ctx context.Context, o Owner, r Run, path string) error {
	if r.ExportState == "complete" {
		return nil
	}
	if r.ExportState != "" {
		_, err := s.UpdateRun(ctx, o, r.ID, func(current *Run) error {
			current.Status = "failed"
			current.FinishedAt = time.Now().UTC()
			current.Error = "Export interrupted. Inspect the destination; no files have been replayed."
			return nil
		})
		return errors.Join(ErrConflict, err)
	}
	if _, err := s.UpdateRun(ctx, o, r.ID, func(current *Run) error {
		if current.CancelRequested || current.ExportState != "" {
			return ErrConflict
		}
		current.ExportState = "started"
		return nil
	}); err != nil {
		return err
	}
	err := s.copyOutputs(ctx, r, path)
	_, saved := s.UpdateRun(ctx, o, r.ID, func(current *Run) error {
		if err != nil {
			current.ExportState = "incomplete"
			current.Status = "failed"
			current.FinishedAt = time.Now().UTC()
			current.Error = "export: " + err.Error()
		} else {
			current.ExportState = "complete"
		}
		return nil
	})
	return errors.Join(err, saved)
}

func (s *Store) copyOutputs(ctx context.Context, r Run, path string) error {
	dst, err := s.openExport(path)
	if err != nil {
		return err
	}
	defer dst.Close()
	if dst.Name() != path {
		return fmt.Errorf("selected export directory changed: %w", ErrConflict)
	}
	workspace, err := s.openWorkspace(r)
	if err != nil {
		return err
	}
	defer workspace.Close()
	src, err := workspace.OpenRoot("outputs")
	if err != nil {
		return err
	}
	defer src.Close()
	name := filepath.Base(r.Directory)
	if err = dst.Mkdir(name, 0700); err != nil {
		return err
	}
	out, err := dst.OpenRoot(name)
	if err != nil {
		return err
	}
	defer out.Close()
	return fs.WalkDir(src.FS(), ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if err = ctx.Err(); err != nil {
			return err
		}
		if p == "." {
			return nil
		}
		p = filepath.FromSlash(p)
		if !filepath.IsLocal(p) || strings.ContainsRune(p, 0) {
			return ErrInvalid
		}
		if d.IsDir() {
			return out.Mkdir(p, 0700)
		}
		if !d.Type().IsRegular() {
			return ErrInvalid
		}
		f, err := src.Open(p)
		if err != nil {
			return err
		}
		defer f.Close()
		dest, err := out.OpenFile(p, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		_, err = io.Copy(dest, f)
		return errors.Join(err, dest.Close())
	})
}
