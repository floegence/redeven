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

func exportIdentity(root *os.Root) (string, error) {
	info, err := root.Stat(".")
	if err != nil {
		return "", err
	}
	return filesystemscope.StableFileIdentity(info)
}

func (s *Store) exportOutputs(ctx context.Context, o Owner, r Run, path string) error {
	if r.ExportState == "complete" {
		return nil
	}
	if r.ExportState != "" {
		_, err := s.UpdateRun(ctx, o, r.ID, func(current *Run) error {
			if current.ExportState != "started" || terminal(current.Status) {
				return ErrConflict
			}
			current.ExportState = "incomplete"
			current.Status = "failed"
			current.FinishedAt = time.Now().UTC()
			current.Error = "export_interrupted"
			return nil
		})
		return errors.Join(ErrConflict, err)
	}
	workspace, prepareErr := s.openWorkspace(r)
	var digest string
	if prepareErr == nil {
		digest, prepareErr = treeDigest(ctx, workspace, "outputs")
		workspace.Close()
	}
	var grant Grant
	if _, err := s.UpdateRun(ctx, o, r.ID, func(current *Run) error {
		g, err := s.GrantVersion(ctx, o, current.WorkflowID, current.DefinitionVersion)
		if err != nil {
			return err
		}
		if !g.Enabled || !g.ExpiresAt.After(time.Now()) || g.ExportDirectory != path || path == "" {
			return ErrUnauthorized
		}
		grant = g
		if terminal(current.Status) || current.ContextRevision != r.ContextRevision || time.Now().After(current.DeadlineAt) || current.CancelRequested || current.ExportState != "" {
			return ErrConflict
		}
		current.ExportDigest = digest
		current.ExportState = "started"
		return nil
	}); err != nil {
		return err
	}
	err := prepareErr
	if err == nil {
		r.ExportDigest = digest
		err = s.copyOutputs(ctx, r, grant)
	}
	_, saved := s.UpdateRun(ctx, o, r.ID, func(current *Run) error {
		if err != nil {
			current.ExportState = "incomplete"
			current.Status = "failed"
			current.FinishedAt = time.Now().UTC()
			current.Error = "export_incomplete"
		} else {
			current.ExportState = "complete"
		}
		return nil
	})
	return errors.Join(err, saved)
}

func (s *Store) copyOutputs(ctx context.Context, r Run, grant Grant) error {
	path := grant.ExportDirectory
	dst, err := s.openExport(path)
	if err != nil {
		return err
	}
	defer dst.Close()
	identity, err := exportIdentity(dst)
	if err != nil {
		return err
	}
	// Publications issued before directory pinning authorize the original path.
	if dst.Name() != path || grant.ExportIdentity != "" && grant.ExportIdentity != identity {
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
	if err = ctx.Err(); err != nil {
		return err
	}
	if err = dst.Mkdir(name, 0700); err != nil {
		return err
	}
	out, err := dst.OpenRoot(name)
	if err != nil {
		return err
	}
	defer out.Close()
	err = fs.WalkDir(src.FS(), ".", func(p string, d fs.DirEntry, err error) error {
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
	if err != nil {
		return err
	}
	copied, err := treeDigest(ctx, dst, name)
	if err != nil {
		return err
	}
	if copied != r.ExportDigest {
		return ErrConflict
	}
	return nil
}
