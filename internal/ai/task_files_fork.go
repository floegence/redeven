package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

const taskForkSourceFile = ".fork-source.json"

type taskForkSource struct {
	ContextOnly    bool   `json:"context_only,omitempty"`
	ThreadID       string `json:"thread_id"`
	SourceItemID   string `json:"source_item_id,omitempty"`
	SideRequestKey string `json:"side_request_key,omitempty"`
	SideUserHash   string `json:"side_user_hash,omitempty"`
}

func forkTaskStagingName(sourceID, requestKey string) string {
	hash := sha256.Sum256([]byte(sourceID + "\x00" + requestKey))
	return ".fork-" + hex.EncodeToString(hash[:])
}

// stageForkTaskFiles prepares a private copy. Only complete directories are
// renamed into a thread root, before settings publish the fork to the product.
func stageForkTaskFiles(ctx context.Context, state, sourceID, requestKey, item string, owned ...bool) (*os.Root, string, func(), error) {
	return stageForkSnapshot(ctx, state, requestKey, taskForkSource{ThreadID: sourceID, SourceItemID: item}, len(owned) > 0 && owned[0])
}

func stageForkSnapshot(ctx context.Context, state, requestKey string, origin taskForkSource, owned bool) (*os.Root, string, func(), error) {
	sourceID := origin.ThreadID
	if !origin.ContextOnly {
		if owned {
			if _, err := existingTaskFiles(state, sourceID); err != nil {
				return nil, "", nil, err
			}
		} else if _, err := prepareTaskFiles(state, sourceID); err != nil {
			return nil, "", nil, err
		}
	}
	base, err := openTaskFilesParent(state, false)
	if err != nil {
		return nil, "", nil, err
	}
	staging := forkTaskStagingName(sourceID, requestKey)
	cleanup := func() { _ = base.RemoveAll(staging); _ = base.Close() }
	fail := func(e error) (*os.Root, string, func(), error) { cleanup(); return nil, "", nil, e }
	if err = base.RemoveAll(staging); err != nil {
		base.Close()
		return nil, "", nil, err
	}
	if err = base.Mkdir(staging, 0700); err != nil {
		return fail(err)
	}
	dst, err := base.OpenRoot(staging)
	if err != nil {
		return fail(err)
	}
	defer dst.Close()
	if !origin.ContextOnly {
		if err := copyForkWorkingFiles(ctx, base, dst, sourceID); err != nil {
			return fail(err)
		}
	}
	encoded, err := json.Marshal(origin)
	if err != nil {
		return fail(err)
	}
	f, err := dst.OpenFile(taskForkSourceFile, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return fail(err)
	}
	_, writeErr := f.Write(encoded)
	closeErr := f.Close()
	if writeErr != nil {
		return fail(writeErr)
	}
	if closeErr != nil {
		return fail(closeErr)
	}
	if err = ctx.Err(); err != nil {
		return fail(err)
	}
	return base, staging, cleanup, nil
}

func copyForkWorkingFiles(ctx context.Context, base, dst *os.Root, sourceID string) error {
	src, err := openTaskDirectory(base, sourceID, false)
	if err != nil {
		return err
	}
	defer src.Close()
	before, err := src.Stat(".")
	if err != nil {
		return err
	}
	observed := map[string]os.FileInfo{".": before}
	if err = forEachTaskWorkingFile(ctx, src, func(name string) error { return copyTaskTree(ctx, src, dst, name, observed) }); err != nil {
		return fmt.Errorf("copy fork working files: %w", err)
	}
	// Install relative links only after copying the real tree. No file writes
	// traverse a copied link. Resolve each link through the *staged* root
	// before publishing provenance: excluded files cannot become targets.
	for name, info := range observed {
		if info.Mode()&os.ModeSymlink == 0 {
			continue
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		target, err := src.Readlink(name)
		if err != nil {
			return err
		}
		if target == "" || filepath.IsAbs(target) || filepath.VolumeName(target) != "" || os.IsPathSeparator(target[0]) {
			return fmt.Errorf("working file link must be relative: %s", name)
		}
		if err := dst.Symlink(target, name); err != nil {
			return err
		}
	}
	for name, before := range observed {
		if err = ctx.Err(); err != nil {
			return err
		}
		after, e := src.Lstat(name)
		if e != nil || !sameTaskFile(before, after) {
			return fmt.Errorf("working file changed while forking: %s", name)
		}
		if before.Mode()&os.ModeSymlink != 0 {
			if _, err := dst.Stat(name); err != nil {
				return fmt.Errorf("working file link must resolve inside the copied workspace: %s", name)
			}
		}
	}
	return nil
}

func publishForkTaskFiles(ctx context.Context, base *os.Root, staging, sourceID, targetID, item string) error {
	if !taskFileComponent(targetID) || sourceID == targetID {
		return errors.New("invalid fork file identity")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	ready, err := publishedForkTaskFiles(base, sourceID, targetID, item)
	if err != nil {
		return err
	}
	if ready {
		return nil
	}
	return base.Rename(staging, targetID)
}

func publishedForkTaskFiles(base *os.Root, sourceID, targetID, item string) (bool, error) {
	return matchesForkTaskSnapshot(base, targetID, taskForkSource{ThreadID: sourceID, SourceItemID: item})
}

func matchesForkTaskSnapshot(base *os.Root, targetID string, expected taskForkSource) (bool, error) {
	previous, err := ownedForkTaskSnapshot(base, targetID, expected)
	if err != nil || previous == nil {
		return false, err
	}
	if previous.ContextOnly != expected.ContextOnly {
		return false, errors.New("fork workspace mode mismatch")
	}
	return true, nil
}

func ownedForkTaskSnapshot(base *os.Root, targetID string, expected taskForkSource) (*taskForkSource, error) {
	info, err := base.Lstat(targetID)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, errors.New("invalid fork working directory")
	}
	root, err := openTaskDirectory(base, targetID, false)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	previous, err := readTaskForkSource(root)
	if err != nil {
		return nil, err
	}
	if previous == nil {
		return nil, errors.New("missing fork working file identity")
	}
	// Family deletion checks the owner and exact request for either mode.
	expected.ContextOnly = previous.ContextOnly
	if *previous != expected {
		return nil, errors.New("fork working file identity mismatch")
	}
	return previous, nil
}

// Replay uses only the copy prepared before the canonical fork. There is no
// authority to reconstruct that snapshot from today's parent workspace.
func publishSideForkSnapshot(ctx context.Context, state, child string, origin taskForkSource) error {
	if !taskFileComponent(child) || child == origin.ThreadID || origin.SideRequestKey == "" {
		return errors.New("invalid side snapshot identity")
	}
	base, err := openTaskFilesParent(state, false)
	if err != nil {
		return err
	}
	defer base.Close()
	if ready, err := matchesForkTaskSnapshot(base, child, origin); err != nil || ready {
		return err
	}
	stage := forkTaskStagingName(origin.ThreadID, origin.SideRequestKey)
	ready, err := matchesForkTaskSnapshot(base, stage, origin)
	if err != nil {
		return err
	}
	if !ready {
		return errors.New("original side conversation working files are unavailable")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	return base.Rename(stage, child)
}

func inheritForkTaskFiles(ctx context.Context, state, sourceID, targetID, requestKey, item string, owned ...bool) error {
	if _, err := taskFiles(state, targetID); err != nil {
		return err
	}
	// Recover a completed publication without requiring its source to still exist.
	parent, err := openTaskFilesParent(state, false)
	if err == nil {
		ready, e := publishedForkTaskFiles(parent, sourceID, targetID, item)
		parent.Close()
		if e != nil {
			return e
		}
		if ready {
			return ctx.Err()
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	base, staging, discard, err := stageForkTaskFiles(ctx, state, sourceID, requestKey, item, owned...)
	if err != nil {
		return err
	}
	defer discard()
	return publishForkTaskFiles(ctx, base, staging, sourceID, targetID, item)
}

func readTaskForkSource(root *os.Root) (*taskForkSource, error) {
	info, err := root.Lstat(taskForkSourceFile)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("invalid fork working file provenance")
	}
	f, err := root.Open(taskForkSourceFile)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var source taskForkSource
	if err = json.NewDecoder(io.LimitReader(f, 4096)).Decode(&source); err != nil {
		return nil, err
	}
	if !taskFileComponent(source.ThreadID) {
		return nil, errors.New("invalid fork file source")
	}
	return &source, nil
}

func threadForkSource(state, thread string) (*taskForkSource, error) {
	root, err := openTaskFileRoot(state, thread, false)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return readTaskForkSource(root)
}

func taskForkContext(space taskFileSpace) (string, error) {
	source, err := threadForkSource(filepath.Dir(filepath.Dir(space.Root)), filepath.Base(space.Root))
	if err != nil || source == nil {
		return "", err
	}
	if source.ContextOnly {
		return "- This side conversation started with the parent's conversation context and a fresh scratch directory. Parent processes and paths are historical references. If needed and available, use parent_file_copy for a current independent copy of a specific parent scratch file. Work only on the returned copy. Do not control parent processes.", nil
	}
	// Preserve ancestor task-root-relative paths, including nested forks.
	return "- Fork working files: independent copies of files available when this fork was created from thread " + source.ThreadID + ". These are current files, not a historical filesystem snapshot. Inherited paths under each ancestor's task-files/<ThreadID>/ root map by relative path to the current task root, including paths from earlier ancestors. Existing scratch and other subdirectories keep their names. Ancestor task directories are outside this task's authority. Files outside the task directories remain at their existing shared locations.", nil
}
func sameTaskFile(a, b os.FileInfo) bool {
	return a != nil && b != nil && os.SameFile(a, b) && a.Mode() == b.Mode() && a.Size() == b.Size() && a.ModTime().Equal(b.ModTime())
}
func copyTaskTree(ctx context.Context, src, dst *os.Root, name string, observed map[string]os.FileInfo) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	info, err := src.Lstat(name)
	if err != nil {
		return err
	}
	observed[name] = info
	if info.IsDir() {
		if err = dst.Mkdir(name, 0700); err != nil {
			return err
		}
		dir, err := src.Open(name)
		if err != nil {
			return err
		}
		defer dir.Close()
		for {
			entries, e := dir.ReadDir(128)
			for _, entry := range entries {
				if err = copyTaskTree(ctx, src, dst, filepath.Join(name, entry.Name()), observed); err != nil {
					return err
				}
			}
			if e == io.EOF {
				return nil
			}
			if e != nil {
				return e
			}
		}
	}
	if !info.Mode().IsRegular() {
		if info.Mode()&os.ModeSymlink != 0 {
			return nil // Installed and checked by stageForkSnapshot after the real tree.
		}
		return fmt.Errorf("unsupported working file: %s", name)
	}
	return copyTaskFile(ctx, src, dst, name, info)
}

// Callers select a regular file and own publication of the private destination.
func copyTaskFile(ctx context.Context, src, dst *os.Root, name string, info os.FileInfo) error {
	in, err := src.OpenFile(name, taskFileReadFlags, 0)
	if err != nil {
		return err
	}
	defer in.Close()
	opened, err := in.Stat()
	if err != nil {
		return err
	}
	if !sameTaskFile(info, opened) {
		return fmt.Errorf("working file changed while opening: %s", name)
	}
	if !singleForkFileLink(in, opened) {
		return fmt.Errorf("working file must not be hard linked: %s", name)
	}
	out, err := dst.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600|info.Mode().Perm()&0100)
	if err != nil {
		return err
	}
	defer out.Close()
	buf := make([]byte, 64*1024)
	var total int64
	for {
		if err = ctx.Err(); err != nil {
			return err
		}
		n, e := in.Read(buf)
		if n > 0 {
			if int64(n) > info.Size()-total {
				return fmt.Errorf("working file grew while copying: %s", name)
			}
			w, writeErr := out.Write(buf[:n])
			total += int64(w)
			if writeErr != nil {
				return writeErr
			}
			if w != n {
				return io.ErrShortWrite
			}
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			return e
		}
	}
	after, err := in.Stat()
	if err != nil {
		return err
	}
	if total != info.Size() || !sameTaskFile(info, after) || !singleForkFileLink(in, after) {
		return fmt.Errorf("working file changed while copying: %s", name)
	}
	return out.Close()
}
