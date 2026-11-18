package ai

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/floegence/redeven/internal/ai/threadstore"
)

var ErrThreadWorkspaceUnavailable = errors.New("thread working directory is unavailable")

const threadWorkspaceOwnerFile = ".workspace-owner"

func (s *Service) threadWorkspacePath(thread string) (string, error) {
	if !filepath.IsAbs(s.stateDir) {
		return "", ErrThreadWorkspaceUnavailable
	}
	state, err := filepath.EvalSymlinks(s.stateDir)
	if err != nil {
		return "", err
	}
	space, err := taskFiles(state, thread)
	return space.Scratch, err
}

func (s *Service) prepareThreadWorkspace(settings *threadstore.ThreadSettings) error {
	if _, err := s.threadWorkspacePath(settings.ThreadID); err != nil {
		return err
	}
	if _, err := prepareTaskFiles(s.stateDir, settings.ThreadID); err != nil {
		return fmt.Errorf("%w: %w", ErrThreadWorkspaceUnavailable, err)
	}
	root, err := openTaskFileRoot(s.stateDir, settings.ThreadID, false)
	if err != nil {
		return err
	}
	defer root.Close()
	token, err := newProductRequestID(".workspace-")
	if err != nil {
		return err
	}
	file, err := root.OpenFile(token, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer root.Remove(token)
	_, writeErr := io.WriteString(file, settings.ThreadID)
	err = errors.Join(writeErr, file.Sync(), file.Close())
	if err == nil {
		// Publish complete bytes without replacing an existing owner marker.
		err = root.Link(token, threadWorkspaceOwnerFile)
		if errors.Is(err, os.ErrExist) {
			err = verifyThreadWorkspaceOwner(root, settings.ThreadID)
		}
	}
	if err != nil {
		return fmt.Errorf("%w: %w", ErrThreadWorkspaceUnavailable, err)
	}
	settings.WorkspaceReady = true
	return nil
}

func verifyThreadWorkspaceOwner(root *os.Root, thread string) error {
	info, err := root.Lstat(threadWorkspaceOwnerFile)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() != int64(len(thread)) {
		return ErrThreadWorkspaceUnavailable
	}
	file, err := root.Open(threadWorkspaceOwnerFile)
	if err != nil {
		return err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, int64(len(thread))+1))
	if err != nil {
		return err
	}
	if string(data) != thread {
		return ErrThreadWorkspaceUnavailable
	}
	return nil
}

func (s *Service) requireThreadWorkspace(ctx context.Context, settings *threadstore.ThreadSettings) (string, error) {
	if settings == nil {
		return "", ErrThreadWorkspaceUnavailable
	}
	release, err := s.taskFiles.acquire(ctx, settings.ThreadID)
	if err != nil {
		return "", err
	}
	defer release()
	current, err := s.threadsDB.GetThreadSettings(ctx, settings.EndpointID, settings.ThreadID)
	if err != nil {
		return "", err
	}
	if current == nil || !current.WorkspaceReady {
		return "", ErrThreadWorkspaceUnavailable
	}
	space, err := existingTaskFiles(s.stateDir, settings.ThreadID)
	return space.Scratch, err
}

// Prepare old product settings once before admission. No canonical histories or
// user projects are scanned or moved. Completed directories are never recreated.
func (s *Service) migrateThreadWorkspaces(ctx context.Context) error {
	for {
		batch, err := s.threadsDB.UnpreparedWorkspaces(ctx)
		if err != nil {
			return err
		}
		if len(batch) == 0 {
			return nil
		}
		for _, item := range batch {
			if err := ctx.Err(); err != nil {
				return err
			}
			if err := s.prepareThreadWorkspace(&item); err != nil {
				return err
			}
			if err := s.threadsDB.MarkWorkspaceReady(ctx, item.EndpointID, item.ThreadID); err != nil {
				return err
			}
		}
	}
}
