package ai

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/session"
)

type FlowerDeliveredFile struct {
	deliveredFile
	Status string `json:"status"`
}
type FlowerWorkingFile struct {
	Path string `json:"path"`
	Name string `json:"name"`
	Size int64  `json:"size"`
}

type FlowerTaskFiles struct {
	Working          []FlowerWorkingFile   `json:"working"`
	WorkingTruncated bool                  `json:"working_truncated"`
	Files            []FlowerDeliveredFile `json:"files"`
	NextCursor       string                `json:"next_cursor,omitempty"`
	WorkingPath      string                `json:"working_path"`
	WorkingBytes     int64                 `json:"working_bytes"`
	WorkingFiles     int                   `json:"working_files"`
	CanClean         bool                  `json:"can_clean"`
	StateInWorkspace bool                  `json:"state_in_workspace"`
}

// Task files are queried from canonical tool results, never a second artifact ledger.
func (s *Service) GetTaskFiles(ctx context.Context, meta *session.Meta, threadID, cursor string) (FlowerTaskFiles, error) {
	out, err := s.deliveredTaskFiles(ctx, meta, threadID, cursor)
	if err != nil {
		return out, err
	}
	return s.withWorkingFiles(ctx, meta, threadID, out)
}

func (s *Service) deliveredTaskFiles(ctx context.Context, meta *session.Meta, threadID, cursor string) (FlowerTaskFiles, error) {
	out := FlowerTaskFiles{Files: []FlowerDeliveredFile{}, Working: []FlowerWorkingFile{}}
	scope, err := s.ownedThreadQueryScope(ctx, meta, threadID)
	if err != nil {
		return out, err
	}
	reader, ok := s.threadRuntime.(flruntime.ThreadQueryReader)
	if !ok {
		return out, errors.New("canonical file results unavailable")
	}
	page, err := reader.Query(ctx, scope, threadquery.QueryInput{Object: threadquery.ToolCalls, Filter: threadquery.Filter{ThreadIDs: []identity.ThreadID{identity.ThreadID(threadID)}, ToolNames: []string{"file_present"}, Statuses: []string{"success"}, ToolKinds: []string{"local"}}, Sort: threadquery.Sort{Key: "time", Descending: true}, Limit: 50, Cursor: cursor})
	if err != nil {
		return out, err
	}
	for _, record := range page.Records {
		var content strings.Builder
		input := threadquery.ReadInput{Ref: record.Ref}
		for {
			scope, err = s.ownedThreadQueryScope(ctx, meta, threadID)
			if err != nil {
				return out, err
			}
			part, e := reader.Read(ctx, scope, input)
			if e != nil {
				return out, e
			}
			if part.Record.ToolCallID != record.ToolCallID || part.Record.RunID != record.RunID || part.Record.ThreadID != record.ThreadID {
				return out, errors.New("file result identity changed")
			}
			for _, chunk := range part.Chunks {
				if chunk.Field == "result" {
					if chunk.Offset != content.Len() || content.Len()+len(chunk.Text) > 32768 {
						return out, errors.New("invalid file result")
					}
					content.WriteString(chunk.Text)
				}
			}
			if part.NextCursor == "" {
				break
			}
			input.Cursor = part.NextCursor
		}
		var result struct {
			Status string        `json:"status"`
			Data   deliveredFile `json:"data"`
		}
		if json.Unmarshal([]byte(content.String()), &result) != nil || result.Status != "success" || result.Data.FilePath == "" {
			return out, errors.New("invalid canonical file delivery")
		}
		if result.Data.ThreadID == "" || result.Data.RunID != record.RunID.String() || result.Data.TurnID != record.TurnID.String() {
			return out, errors.New("canonical delivery identity mismatch")
		}
		file := FlowerDeliveredFile{deliveredFile: result.Data, Status: "available"}
		// Inspect actual destination against current policy; history grants no file access.
		handle, resolvedPath, e := s.openDeliveredTaskFile(ctx, meta, threadID, file.FilePath)
		if e == nil {
			file.FilePath = resolvedPath
		}

		var info os.FileInfo
		if e == nil {
			info, e = handle.Stat()
			_ = handle.Close()
		}

		switch {
		case errors.Is(e, os.ErrNotExist):
			file.Status = "missing"
		case e != nil || !info.Mode().IsRegular():
			file.Status = "unavailable"
		case info.Size() != file.Size || info.ModTime().UnixNano() != file.ModifiedNS:
			file.Status = "changed"
		}

		out.Files = append(out.Files, file)
	}
	out.NextCursor = page.NextCursor
	return out, nil
}

func (s *Service) withWorkingFiles(ctx context.Context, meta *session.Meta, threadID string, out FlowerTaskFiles) (FlowerTaskFiles, error) {
	scope, err := s.ownedThreadQueryScope(ctx, meta, threadID)
	if err != nil {
		return out, err
	}
	space, err := taskFiles(s.stateDir, threadID)
	if err != nil {
		return out, err
	}
	stateReal, err := filepath.EvalSymlinks(s.stateDir)
	if err != nil {
		return out, err
	}
	space.Root = filepath.Join(stateReal, "task-files", threadID)
	out.WorkingPath = space.Root
	root, e := openTaskFileRoot(s.stateDir, threadID, false)
	if e == nil {
		defer root.Close()
		if err = scanTaskWorkingFiles(ctx, root, space.Root, &out); err != nil {
			return out, err
		}
	} else if !errors.Is(e, os.ErrNotExist) {
		return out, e
	}

	current, _, err := readFlowerHistory(ctx, s.threadRuntime, scope, flruntime.ThreadWindowInput{ThreadID: identity.ThreadID(threadID), Limit: 1, PreviewBytes: 128, ActivityFields: true})
	if err != nil {
		return out, err
	}
	settings, err := s.threadSettingsForRead(ctx, meta, threadID)
	if err != nil {
		return out, err
	}
	if settings != nil {
		out.CanClean = meta.CanWrite && meta.CanExecute && !canonicalThreadBusy(current) && !s.taskFilesBusy(meta.EndpointID, threadID)
		cwd, e := s.executionProjectDir(ctx, meta, settings)
		if e == nil {
			if realCwd, e := filepath.EvalSymlinks(cwd); e == nil {
				out.StateInWorkspace = taskPathWithin(stateReal, realCwd)
			}
		}
	}
	return out, nil
}

// Read directory entries in fixed batches; a huge single directory must not
// allocate or enumerate its entire contents before the visible limit applies.
func scanTaskWorkingFiles(ctx context.Context, root *os.Root, absolute string, out *FlowerTaskFiles) error {
	pending := []string{"."}
	visited := 0
	for len(pending) > 0 {
		name := pending[len(pending)-1]
		pending = pending[:len(pending)-1]
		directory, err := root.Open(name)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		for {
			if err = ctx.Err(); err != nil {
				directory.Close()
				return err
			}
			entries, readErr := directory.ReadDir(128)
			for _, entry := range entries {
				if name == "." && (entry.Name() == taskForkSourceFile || entry.Name() == threadWorkspaceOwnerFile) {
					continue
				}
				visited++
				if visited > 10000 {
					out.WorkingTruncated = true
					directory.Close()
					return nil
				}
				path := filepath.Join(name, entry.Name())
				if entry.IsDir() {
					pending = append(pending, path)
					continue
				}
				if !entry.Type().IsRegular() {
					continue
				}
				info, e := entry.Info()
				if errors.Is(e, os.ErrNotExist) {
					continue
				}
				if e != nil {
					directory.Close()
					return e
				}
				out.WorkingBytes += info.Size()
				out.WorkingFiles++
				if len(out.Working) < 200 {
					out.Working = append(out.Working, FlowerWorkingFile{Path: filepath.Join(absolute, path), Name: filepath.ToSlash(path), Size: info.Size()})
				} else {
					out.WorkingTruncated = true
				}
			}
			if readErr == io.EOF {
				break
			}
			if readErr != nil {
				directory.Close()
				return readErr
			}
		}
		directory.Close()
	}
	return nil
}

func (s *Service) taskFilesBusy(endpoint, thread string) bool {
	s.taskFiles.mu.Lock()
	defer s.taskFiles.mu.Unlock()
	return s.taskFilesBusyLocked(endpoint, thread)
}
func (s *Service) taskFilesBusyLocked(endpoint, thread string) bool {
	if s.taskFiles.active[thread] > 0 || s.taskFiles.frozen[thread] != nil {
		return true
	}
	return s.taskFilesProcessesBusy(endpoint, thread)
}
func (s *Service) taskFilesProcessesBusy(endpoint, thread string) bool {
	manager := s.terminalProcessManager()
	if manager == nil {
		return false
	}
	manager.mu.Lock()
	defer manager.mu.Unlock()
	for _, p := range manager.processes {
		p.mu.Lock()
		busy := p.catalogEndpointID == endpoint && p.threadID == thread && !p.reaped
		p.mu.Unlock()
		if busy {
			return true
		}
	}
	return false
}
func (s *Service) CleanTaskFiles(ctx context.Context, meta *session.Meta, threadID string) error {
	if err := requireRWX(meta); err != nil {
		return err
	}
	settings, err := s.threadSettingsForRead(ctx, meta, threadID)
	if err != nil {
		return err
	}
	if settings == nil {
		return flruntime.ErrThreadNotFound
	}
	s.taskFiles.mu.Lock()
	defer s.taskFiles.mu.Unlock()
	current, err := s.threadRuntime.View(ctx, identity.ThreadID(threadID))
	if err != nil {
		return err
	}
	if canonicalThreadBusy(current) || s.taskFilesBusyLocked(meta.EndpointID, threadID) {
		return ErrThreadBusy
	}
	root, err := openTaskFileRoot(s.stateDir, threadID, false)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer root.Close()
	if err := forEachTaskWorkingFile(ctx, root, root.RemoveAll); err != nil {
		return err
	}
	// Keep the established cwd available after explicit cleanup.
	if err := root.Mkdir("scratch", 0700); err != nil {
		return err
	}
	return nil
}

// OpenTaskFile reauthorizes each read and pins the owned root before opening bytes.
func (s *Service) OpenTaskFile(ctx context.Context, meta *session.Meta, threadID, path string, working bool) (*os.File, error) {
	if _, err := s.ownedThreadQueryScope(ctx, meta, threadID); err != nil {
		return nil, err
	}
	if !filepath.IsAbs(path) {
		return nil, filesystemscope.ErrPathOutsideScope
	}
	if working {
		settings, err := s.threadSettingsForRead(ctx, meta, threadID)
		if err != nil {
			return nil, err
		}
		if settings != nil && settings.WorkspaceReady {
			if _, err := existingTaskFiles(s.stateDir, threadID); err != nil {
				return nil, err
			}
		}
		release, err := s.taskFiles.acquire(ctx, threadID)
		if err != nil {
			return nil, err
		}
		defer release()
		state, err := filepath.EvalSymlinks(s.stateDir)
		if err != nil {
			return nil, err
		}
		space, err := taskFiles(state, threadID)
		if err != nil {
			return nil, err
		}
		rel, err := filepath.Rel(space.Root, filepath.Clean(path))
		if err != nil || !taskPathWithin(filepath.Clean(path), space.Root) {
			return nil, filesystemscope.ErrPathOutsideScope
		}
		root, err := openTaskFileRoot(s.stateDir, threadID, false)
		if err != nil {
			return nil, err
		}
		defer root.Close()
		return root.Open(rel)
	}
	file, _, err := s.openDeliveredTaskFile(ctx, meta, threadID, path)
	return file, err
}

// Callers establish canonical thread-read authority before opening a delivery.
func (s *Service) openDeliveredTaskFile(ctx context.Context, meta *session.Meta, threadID, path string) (*os.File, string, error) {
	if file, resolved, managed, err := openAutomationOutput(ctx, s.automation, meta, threadID, path); managed || err != nil {
		return file, resolved, err
	}
	r := &run{agentHomeDir: s.agentHomeDir, workingDir: s.agentHomeDir, scope: s.scope}
	scope, err := r.runPathScope()
	if err != nil {
		return nil, "", err
	}
	resolved, err := scope.Registry.Resolve(path, filesystemscope.ResolveOptions{RequireExisting: true})
	if err != nil {
		return nil, "", err
	}
	state, err := filepath.EvalSymlinks(s.stateDir)
	if err != nil {
		return nil, "", err
	}
	if taskPathWithin(resolved.RealAbs, state) {
		return nil, "", filesystemscope.ErrPathOutsideScope
	}
	file, err := scope.Registry.OpenRead(resolved.RealAbs)
	return file, resolved.RealAbs, err
}

// Deleting a conversation releases only its owned disposable tree after writers settle.
func (s *Service) deleteTaskFiles(ctx context.Context, endpoint, thread string) error {
	// Canonical deletion has settled; finish owned terminal processes before
	// removing their working files, including a force-deleted active conversation.
	if manager := s.terminalProcessManager(); manager != nil {
		manager.mu.Lock()
		var processes []*terminalProcess
		for _, p := range manager.processes {
			p.mu.Lock()
			match := p.catalogEndpointID == endpoint && p.threadID == thread
			p.mu.Unlock()
			if match {
				processes = append(processes, p)
			}
		}
		manager.mu.Unlock()
		for _, p := range processes {
			if _, err := p.Terminate(ctx); err != nil {
				return err
			}
		}
	}
	if err := s.taskFiles.waitIdle(ctx, thread); err != nil {
		return err
	}
	s.taskFiles.mu.Lock()
	defer s.taskFiles.mu.Unlock()
	if s.taskFilesBusyLocked(endpoint, thread) {
		return ErrThreadBusy
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if !taskFileComponent(thread) {
		return errors.New("invalid task identity")
	}
	root, err := openTaskFileRoot(s.stateDir, thread, false)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer root.Close()
	parent, err := openTaskFilesParent(s.stateDir, false)
	if err != nil {
		return err
	}
	defer parent.Close()
	return parent.RemoveAll(thread)
}
