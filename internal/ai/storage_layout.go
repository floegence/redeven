package ai

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const flowerMaintenanceDir = "flower-maintenance"
const flowerReadStateRelative = "apps/appserver/thread_read_state.sqlite"

var errUnsettledFlowerReplacement = errors.New("Flower storage contains an unsettled pre-baseline replacement; offline maintenance is required")

func flowerStateDir(stateRoot, stateDir string) (string, error) {
	relative, err := filepath.Rel(stateRoot, stateDir)
	if err != nil {
		return "", err
	}
	if !filepath.IsLocal(relative) {
		return stateDir, nil
	}
	if err := os.MkdirAll(stateRoot, 0o700); err != nil {
		return "", err
	}
	root, err := filepath.EvalSymlinks(stateRoot)
	if err != nil {
		return "", err
	}
	if err := validateFlowerDestination(root, filepath.ToSlash(relative)); err != nil {
		return "", err
	}
	return filepath.Join(root, relative), nil
}

func checkFlowerStorageLayout(ctx context.Context, state string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	for _, root := range []string{"ai/threads.sqlite", "ai/floret_threads.sqlite", flowerReadStateRelative} {
		for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
			if err := validateFlowerDestination(state, root+suffix); err != nil {
				return err
			}
		}
	}
	for _, path := range []string{"ai/floret_threads.sqlite.d", "ai/uploads", "computer/keyframes", flowerMaintenanceDir + "/storage-generation.json", flowerMaintenanceDir + "/restore.json"} {
		if err := validateFlowerDestination(state, path); err != nil {
			return err
		}
	}
	_, err := os.Lstat(filepath.Join(state, flowerMaintenanceDir, "restore.json"))
	if err == nil {
		return errUnsettledFlowerReplacement
	}
	if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return ctx.Err()
}

func validateFlowerDestination(state, relative string) error {
	path := state
	for _, part := range strings.Split(relative, "/") {
		path = filepath.Join(path, part)
		info, err := os.Lstat(path)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return errors.New("storage destination contains a symlink")
		}
	}
	return nil
}

func validFlowerSnapshotID(id string) bool {
	decoded, err := hex.DecodeString(id)
	return err == nil && len(decoded) == 16 && strings.ToLower(id) == id
}

func readMaintenanceJSON(path string, out any) error {
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() > 32<<20 {
		return errors.New("invalid maintenance JSON file")
	}
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	decoder := json.NewDecoder(file)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(out); err != nil {
		return err
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return errors.New("unexpected maintenance JSON data")
	}
	return nil
}
