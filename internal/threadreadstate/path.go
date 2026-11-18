package threadreadstate

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/floegence/redeven/internal/storagecontract"
)

// ExistingPath selects the existing authoritative store without changing paths.
func ExistingPath(stateDir string) (string, error) {
	current := filepath.Join(storagecontract.LocationPath(stateDir, "read_state"), "thread_read_state.sqlite")
	previous := filepath.Join(stateDir, "gateway", "thread_read_state.sqlite")
	found := ""
	for _, candidate := range []string{current, previous} {
		info, err := os.Lstat(candidate)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return "", err
		}
		if !info.Mode().IsRegular() {
			return "", fmt.Errorf("read-state database must be a regular file: %s", candidate)
		}
		if found != "" {
			return "", errors.New("conflicting current and retired read-state databases; resolve placement before startup")
		}
		found = candidate
	}
	if found != "" {
		return found, nil
	}
	return current, nil
}

// PreparePath moves the selected legacy store only after the caller has saved
// its upgrade snapshot. Publishing one complete database avoids split WAL moves.
func PreparePath(ctx context.Context, stateDir string) (string, error) {
	source, err := ExistingPath(stateDir)
	if err != nil {
		return "", err
	}
	current := filepath.Join(storagecontract.LocationPath(stateDir, "read_state"), "thread_read_state.sqlite")
	if source == current {
		return current, nil
	}
	if err := os.MkdirAll(filepath.Dir(current), 0700); err != nil {
		return "", err
	}
	// Persist newly created ancestors before publishing the database and
	// removing the former path. A child-directory sync alone is insufficient.
	for _, directory := range []string{filepath.Dir(current), filepath.Join(stateDir, "apps"), stateDir} {
		dir, err := os.Open(directory)
		if err != nil {
			return "", err
		}
		if err := errors.Join(dir.Sync(), dir.Close()); err != nil {
			return "", err
		}
	}
	stage, err := os.MkdirTemp(filepath.Dir(current), ".read-state-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	staged := filepath.Join(stage, "state.sqlite")
	if err := Backup(ctx, source, staged); err != nil {
		return "", err
	}
	if err := os.Rename(staged, current); err != nil {
		return "", err
	}
	dir, err := os.Open(filepath.Dir(current))
	if err != nil {
		return "", err
	}
	if err := errors.Join(dir.Sync(), dir.Close()); err != nil {
		return "", err
	}
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		if err := os.Remove(source + suffix); err != nil && !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
	}
	return current, nil
}
