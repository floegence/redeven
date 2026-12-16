package ai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf8"

	aitools "github.com/floegence/redeven/internal/ai/tools"
)

// taskFileSpace owns disposable working files, never final user files.
type taskFileSpace struct{ Root, Scratch string }
type taskFileManager struct {
	mu      sync.Mutex
	active  map[string]int
	frozen  map[string]chan struct{}
	changed chan struct{}
}

// acquire orders filesystem work against fork preparation without blocking other threads.
func (m *taskFileManager) acquire(ctx context.Context, id string) (func(), error) {
	if m == nil {
		return func() {}, ctx.Err()
	}
	for {
		m.mu.Lock()
		if err := ctx.Err(); err != nil {
			m.mu.Unlock()
			return nil, err
		}
		if done := m.frozen[id]; done != nil {
			m.mu.Unlock()
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-done:
				continue
			}
		}
		if m.active == nil {
			m.active = map[string]int{}
		}
		if m.changed == nil {
			m.changed = make(chan struct{})
		}
		m.active[id]++
		m.mu.Unlock()
		var once sync.Once
		return func() {
			once.Do(func() {
				m.mu.Lock()
				m.active[id]--
				if m.active[id] == 0 {
					delete(m.active, id)
				}
				close(m.changed)
				m.changed = make(chan struct{})
				m.mu.Unlock()
			})
		}, nil
	}
}

// freeze waits for admitted filesystem effects, then excludes new effects and cleanup.
func (m *taskFileManager) freeze(ctx context.Context, id string) (func(), error) {
	return m.reserve(ctx, id, true)
}

// Deletion must exclude fork publication, but Floret's Delete is what cancels
// active execution. Waiting for its file leases first could wait on the run itself.
func (m *taskFileManager) reserveDeletion(ctx context.Context, id string) (func(), error) {
	return m.reserve(ctx, id, false)
}

func (m *taskFileManager) reserve(ctx context.Context, id string, requireIdle bool) (func(), error) {
	for {
		m.mu.Lock()
		if err := ctx.Err(); err != nil {
			m.mu.Unlock()
			return nil, err
		}
		if m.changed == nil {
			m.changed = make(chan struct{})
		}
		if (!requireIdle || m.active[id] == 0) && m.frozen[id] == nil {
			release := m.freezeLocked(id)
			m.mu.Unlock()
			return release, nil
		}
		changed := m.changed
		m.mu.Unlock()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-changed:
		}
	}
}

// Side copies and recovery sweeps must not wait for a running tool.
func (m *taskFileManager) tryFreeze(id string) (func(), bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.active[id] != 0 || m.frozen[id] != nil {
		return nil, false
	}
	return m.freezeLocked(id), true
}
func (m *taskFileManager) freezeLocked(id string) func() {
	if m.frozen == nil {
		m.frozen = map[string]chan struct{}{}
	}
	if m.changed == nil {
		m.changed = make(chan struct{})
	}
	done := make(chan struct{})
	m.frozen[id] = done
	var once sync.Once
	return func() {
		once.Do(func() {
			m.mu.Lock()
			defer m.mu.Unlock()
			delete(m.frozen, id)
			close(done)
			close(m.changed)
			m.changed = make(chan struct{})
		})
	}
}

func (m *taskFileManager) waitIdle(ctx context.Context, id string) error {
	for {
		m.mu.Lock()
		count, changed := m.active[id], m.changed
		frozen := m.frozen[id] != nil
		m.mu.Unlock()
		if count == 0 && !frozen {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-changed:
		}
	}
}
func taskFileComponent(s string) bool {
	return s != "" && s != "." && s != ".." && !strings.ContainsAny(s, "/\\\x00") && strings.TrimSpace(s) == s
}
func taskFiles(state, thread string) (taskFileSpace, error) {
	if state == "" || !taskFileComponent(thread) {
		return taskFileSpace{}, errors.New("task file identity unavailable")
	}
	root := filepath.Join(state, "task-files", thread)
	return taskFileSpace{Root: root, Scratch: filepath.Join(root, "scratch")}, nil
}

func openTaskFilesParent(state string, create bool) (*os.Root, error) {
	base, err := os.OpenRoot(state)
	if err != nil {
		return nil, err
	}
	defer base.Close()
	return openTaskDirectory(base, "task-files", create)
}

// openTaskFileRoot keeps every operation anchored to runtime state.
func openTaskFileRoot(state, thread string, create bool) (*os.Root, error) {
	if _, err := taskFiles(state, thread); err != nil {
		return nil, err
	}
	base, err := openTaskFilesParent(state, create)
	if err != nil {
		return nil, err
	}
	defer func() {
		if base != nil {
			_ = base.Close()
		}
	}()
	for _, name := range []string{thread} {
		child, err := openTaskDirectory(base, name, create)
		if err != nil {
			return nil, err
		}
		base.Close()
		base = child
	}
	child, err := openTaskDirectory(base, "scratch", create)
	if err != nil && (create || !errors.Is(err, os.ErrNotExist)) {
		return nil, err
	}
	if child != nil {
		child.Close()
	}
	result := base
	base = nil
	return result, nil
}

// Visit working entries in bounded batches, preserving thread ownership metadata.
func forEachTaskWorkingFile(ctx context.Context, root *os.Root, visit func(string) error) error {
	dir, err := root.Open(".")
	if err != nil {
		return err
	}
	defer dir.Close()
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		entries, readErr := dir.ReadDir(128)
		for _, entry := range entries {
			if err := ctx.Err(); err != nil {
				return err
			}
			if entry.Name() == taskForkSourceFile || entry.Name() == threadWorkspaceOwnerFile {
				continue
			}
			if err := visit(entry.Name()); err != nil {
				return err
			}
		}
		if readErr == io.EOF {
			return nil
		}
		if readErr != nil {
			return readErr
		}
	}
}

func openTaskDirectory(base *os.Root, name string, create bool) (*os.Root, error) {
	if !taskFileComponent(name) {
		return nil, errors.New("invalid task directory")
	}
	info, err := base.Lstat(name)
	if create && errors.Is(err, os.ErrNotExist) {
		if err = base.Mkdir(name, 0700); err != nil && !errors.Is(err, os.ErrExist) {
			return nil, err
		}
		info, err = base.Lstat(name)
	}
	if err != nil {
		return nil, err
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, errors.New("task directory must not be a symbolic link")
	}
	child, err := base.OpenRoot(name)
	if err != nil {
		return nil, err
	}
	opened, err := child.Stat(".")
	if err != nil || !os.SameFile(info, opened) {
		child.Close()
		return nil, errors.New("task directory changed while opening")
	}
	return child, nil
}

func prepareTaskFiles(state, thread string) (taskFileSpace, error) {
	root, err := openTaskFileRoot(state, thread, true)
	if err != nil {
		return taskFileSpace{}, err
	}
	defer root.Close()
	realState, err := filepath.EvalSymlinks(state)
	if err != nil {
		return taskFileSpace{}, err
	}
	return taskFiles(realState, thread)
}

func existingTaskFiles(state, thread string) (taskFileSpace, error) {
	root, err := openTaskFileRoot(state, thread, false)
	if err != nil {
		return taskFileSpace{}, fmt.Errorf("%w: %w", ErrThreadWorkspaceUnavailable, err)
	}
	defer root.Close()
	if err := verifyThreadWorkspaceOwner(root, thread); err != nil {
		return taskFileSpace{}, fmt.Errorf("%w: %w", ErrThreadWorkspaceUnavailable, err)
	}
	dir, err := openTaskDirectory(root, "scratch", false)
	if err != nil {
		return taskFileSpace{}, fmt.Errorf("%w: %w", ErrThreadWorkspaceUnavailable, err)
	}
	dir.Close()
	realState, err := filepath.EvalSymlinks(state)
	if err != nil {
		return taskFileSpace{}, err
	}
	return taskFiles(realState, thread)
}

func (r *run) prepareTaskFiles() (taskFileSpace, error) {
	return r.prepareTaskFilesContext(context.Background())
}
func (r *run) prepareTaskFilesContext(ctx context.Context) (taskFileSpace, error) {
	release, err := r.taskFiles.acquire(ctx, r.threadID)
	if err != nil {
		return taskFileSpace{}, err
	}
	defer release()
	state, err := filepath.EvalSymlinks(r.stateDir)
	if err != nil {
		return taskFileSpace{}, err
	}
	space, err := taskFiles(state, r.threadID)
	if err != nil {
		return taskFileSpace{}, err
	}
	if r.taskFiles != nil || filepath.Clean(r.workingDir) == space.Scratch {
		return existingTaskFiles(r.stateDir, r.threadID)
	}
	return prepareTaskFiles(r.stateDir, r.threadID)
}
func taskPathWithin(path, root string) bool {
	rel, err := filepath.Rel(root, path)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}
func (r *run) taskEnvironment(env []string) ([]string, error) {
	if r.stateDir == "" || r.threadID == "" {
		return env, nil
	}
	space, err := r.prepareTaskFiles()
	if err != nil {
		return nil, err
	}
	// Preserve OS temp conventions (notably short Unix socket paths). Long-lived
	// task intermediates use explicit scratch; HOME and tool caches stay unchanged.
	out := make([]string, 0, len(env)+1)
	for _, entry := range env {
		k, _, _ := strings.Cut(entry, "=")
		switch k {
		case "FLOWER_SCRATCH_DIR", "FLOWER_STAGING_DIR", "FLOWER_OUTPUT_DIR":
		default:
			out = append(out, entry)
		}
	}
	out = append(out, "FLOWER_SCRATCH_DIR="+space.Scratch)
	return out, nil
}

type deliveredFile struct {
	AutomationRunID string `json:"automation_run_id,omitempty"`
	RunPath         string `json:"run_path,omitempty"`
	FilePath        string `json:"file_path"`
	Name            string `json:"name"`
	Title           string `json:"title"`
	MIME            string `json:"mime"`
	Size            int64  `json:"size"`
	ModifiedNS      int64  `json:"modified_ns"`
	SHA256          string `json:"sha256"`
	EndpointID      string `json:"endpoint_id"`
	ThreadID        string `json:"thread_id"`
	RunID           string `json:"run_id"`
	TurnID          string `json:"turn_id"`
}

func deliveryPathError(reason, message, location string) *aitools.ToolError {
	return &aitools.ToolError{Code: aitools.ErrorCodeInvalidPath, Message: message, Meta: map[string]any{"reason": reason, "required_location": location}}
}

func (r *run) presentFile(ctx context.Context, path, title string) (deliveredFile, error) {
	var out deliveredFile
	scope, err := r.runPathScope()
	if err != nil {
		return out, err
	}
	path, err = scope.ResolveExistingPath(path)
	if err != nil {
		return out, err
	}
	f, managedPath, managed, err := openAutomationOutput(ctx, r.host.automation, r.sessionMeta, r.host.authorityThreadID, path)
	if err != nil {
		return out, err
	}
	if managed {
		path = managedPath
	} else {
		if r.stateDir != "" {
			state, err := filepath.EvalSymlinks(r.stateDir)
			if err != nil {
				return out, err
			}
			if taskPathWithin(path, state) {
				space, err := taskFiles(state, r.threadID)
				if err == nil && taskPathWithin(path, space.Scratch) {
					return out, deliveryPathError("scratch_not_deliverable", "This file is in temporary task scratch. Present an existing final file in an authorized location outside application state.", "authorized_external_path")
				}
				return out, deliveryPathError("state_not_deliverable", "This file is in application state. Present an existing final file in an authorized location outside application state.", "authorized_external_path")
			}
		}
		f, err = scope.Registry.OpenRead(path)
		if err != nil {
			return out, err
		}
	}
	defer f.Close()
	before, err := f.Stat()
	if err != nil {
		return out, err
	}
	if !before.Mode().IsRegular() {
		return out, errors.New("deliverable must be a regular file")
	}
	hash := sha256.New()
	buf := make([]byte, 64*1024)
	var size int64
	var prefix []byte
	for {
		if err = ctx.Err(); err != nil {
			return out, err
		}
		n, e := f.Read(buf)
		if n > 0 {
			if prefix == nil {
				prefix = append([]byte{}, buf[:min(n, 512)]...)
			}
			_, _ = hash.Write(buf[:n])
			size += int64(n)
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			return out, e
		}
	}
	after, err := f.Stat()
	if err != nil {
		return out, err
	}
	currentFile, currentErr := scope.Registry.OpenRead(path)
	var current os.FileInfo
	if currentErr == nil {
		current, currentErr = currentFile.Stat()
		_ = currentFile.Close()
	}
	if currentErr != nil || !os.SameFile(before, current) || !current.ModTime().Equal(after.ModTime()) || before.Size() != size || after.Size() != size || !before.ModTime().Equal(after.ModTime()) {
		return out, errors.New("file changed while verifying delivery")
	}
	run, thread, turn := r.floretCanonicalIdentity()
	if run == "" || thread == "" || turn == "" {
		return out, errors.New("canonical delivery identity unavailable")
	}
	title = strings.TrimSpace(title)
	if title == "" {
		title = filepath.Base(path)
	}
	if utf8.RuneCountInString(title) > 240 {
		return out, fmt.Errorf("file title exceeds 240 characters")
	}
	delivery := deliveredFile{FilePath: path, Name: filepath.Base(path), Title: title, MIME: taskFileMIME(path, prefix), Size: size, ModifiedNS: after.ModTime().UnixNano(), SHA256: hex.EncodeToString(hash.Sum(nil)), EndpointID: r.endpointID, ThreadID: thread, RunID: run, TurnID: turn}
	if managed {
		current, _, err := boundAutomationRun(ctx, r.host.automation, r.sessionMeta, r.host.authorityThreadID)
		if err != nil {
			return out, err
		}
		delivery.AutomationRunID = current.ID
		delivery.RunPath, _ = current.FileRelativePath(path)
	}
	return delivery, nil
}

func taskFileMIME(path string, prefix []byte) string {
	if kind := mime.TypeByExtension(filepath.Ext(path)); kind != "" {
		return kind
	}
	return http.DetectContentType(prefix)
}
