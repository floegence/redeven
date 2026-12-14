package ai

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/floegence/redeven/internal/pathutil"
	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Ordinary stdio servers persist an explicit managed or external workspace.
type MCPWorkspace struct {
	Sandbox bool   `json:"sandbox,omitempty"`
	Mode    string `json:"mode"`
	Path    string `json:"path,omitempty"`
}

var errMCPWorkspaceUnavailable = errors.New("MCP_WORKSPACE_UNAVAILABLE")

func validateMCPWorkspace(input MCPServerInput) error {
	w := input.Workspace
	if w == nil {
		return nil
	}
	if input.Transport != "stdio" || (w.Mode != "managed" && w.Mode != "directory") ||
		(w.Mode == "managed" && w.Path != "") ||
		(w.Mode == "directory" && (!filepath.IsAbs(w.Path) || strings.ContainsRune(w.Path, 0))) {
		return errors.New("invalid MCP working directory configuration")
	}
	return nil
}

func (m *mcpManager) workspacePath(input MCPServerInput) string {
	if input.Workspace == nil {
		return ""
	}
	if input.Workspace.Mode == "directory" {
		return input.Workspace.Path
	}
	return storagecontract.MCPWorkRoot(filepath.Dir(filepath.Dir(m.path)), input.ID)
}

// Only an explicit configuration save prepares a new managed workspace.
// Connection, restart and content reads only verify it; loss never creates an
// empty replacement for a server's persistent files.
func (m *mcpManager) prepareMCPWorkspace(input MCPServerInput) error {
	if input.Transport != "stdio" || input.Workspace == nil || input.Workspace.Mode != "managed" {
		return nil
	}
	root, err := os.OpenRoot(filepath.Dir(m.path))
	if err != nil {
		return err
	}
	defer root.Close()
	if info, err := os.Lstat(filepath.Dir(m.path)); err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return errMCPWorkspaceUnavailable
	}
	cursor := ""
	for _, part := range []string{"mcp", "servers", input.ID, "work"} {
		cursor = filepath.Join(cursor, part)
		if err := root.Mkdir(cursor, 0700); err != nil && !errors.Is(err, os.ErrExist) {
			return err
		}
		info, err := root.Lstat(cursor)
		if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return errMCPWorkspaceUnavailable
		}
	}
	marker := filepath.Join(cursor, ".mcp-owner")
	if data, err := root.ReadFile(marker); err == nil {
		info, statErr := root.Lstat(marker)
		if statErr != nil || !info.Mode().IsRegular() || string(data) != input.ID {
			return errMCPWorkspaceUnavailable
		}
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return errMCPWorkspaceUnavailable
	}
	directory, err := root.Open(cursor)
	if err != nil {
		return err
	}
	entries, readErr := directory.ReadDir(1)
	directory.Close()
	if len(entries) != 0 || (readErr != nil && !errors.Is(readErr, io.EOF)) {
		return errMCPWorkspaceUnavailable
	}
	temporaryPath := filepath.Join(cursor, ".owner-"+rand.Text())
	temporary, err := root.OpenFile(temporaryPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer root.Remove(temporaryPath)
	_, writeErr := temporary.WriteString(input.ID)
	if err := errors.Join(writeErr, temporary.Sync(), temporary.Close()); err != nil {
		return err
	}
	if err := root.Link(temporaryPath, marker); err != nil && !errors.Is(err, os.ErrExist) {
		return err
	}
	data, err := root.ReadFile(marker)
	if err != nil || string(data) != input.ID {
		return errMCPWorkspaceUnavailable
	}
	return nil
}

func (m *mcpManager) connect(ctx context.Context, input MCPServerInput, options ...*mcp.ClientOptions) (*mcp.ClientSession, error) {
	if input.Transport == "stdio" && input.cwd == "" {
		if input.Workspace == nil {
			return nil, errMCPWorkspaceUnavailable
		}
		path := m.workspacePath(input)
		if input.Workspace.Mode == "managed" {
			if !mcpIDPattern.MatchString(input.ID) {
				return nil, errMCPWorkspaceUnavailable
			}
			base := filepath.Dir(m.path)
			physicalParent, err := filepath.EvalSymlinks(filepath.Dir(base))
			if err != nil {
				return nil, errMCPWorkspaceUnavailable
			}
			relative, err := filepath.Rel(base, path)
			if err != nil || !filepath.IsLocal(relative) || relative == "." {
				return nil, errMCPWorkspaceUnavailable
			}
			path = filepath.Join(physicalParent, filepath.Base(base), relative)
			root, err := pathutil.OpenCanonicalDirectory(path, false)
			if err != nil {
				return nil, errMCPWorkspaceUnavailable
			}
			defer root.Close()
			const marker = ".mcp-owner"
			info, err := root.Lstat(marker)
			if err != nil || !info.Mode().IsRegular() || info.Size() != int64(len(input.ID)) {
				return nil, errMCPWorkspaceUnavailable
			}
			file, err := root.Open(marker)
			if err != nil {
				return nil, errMCPWorkspaceUnavailable
			}
			defer file.Close()
			opened, err := file.Stat()
			if err != nil || !os.SameFile(info, opened) {
				return nil, errMCPWorkspaceUnavailable
			}
			data, err := io.ReadAll(io.LimitReader(file, int64(len(input.ID)+1)))
			if err != nil || string(data) != input.ID {
				return nil, errMCPWorkspaceUnavailable
			}
		} else {
			resolved, err := m.canonicalExternalMCPDirectory(path)
			if err != nil || resolved != filepath.Clean(path) {
				return nil, errMCPWorkspaceUnavailable
			}
			if input.Workspace.Sandbox && !m.sandboxDirectoryAllowed(resolved) {
				return nil, errMCPWorkspaceUnavailable
			}
			path = resolved
		}
		input.cwd = path
	}
	return connectMCP(ctx, input, options...)
}

func cloneMCPWorkspace(value *MCPWorkspace) *MCPWorkspace {
	if value == nil {
		return nil
	}
	copy := *value
	return &copy
}

// A directory choice freezes its canonical path. Replacing any saved ancestor
// with an alias must not silently retarget subsequent invocations.
func (m *mcpManager) canonicalExternalMCPDirectory(path string) (string, error) {
	if m.resolveWorkspace != nil {
		resolved, err := m.resolveWorkspace(path)
		if err != nil {
			return "", fmt.Errorf("%w: %v", errMCPWorkspaceUnavailable, err)
		}
		return resolved, nil
	}
	canonical, err := filepath.EvalSymlinks(path)
	if err != nil {
		return "", errMCPWorkspaceUnavailable
	}
	root, err := pathutil.OpenCanonicalDirectory(canonical, false)
	if err != nil {
		return "", errMCPWorkspaceUnavailable
	}
	root.Close()
	return canonical, nil
}

func (m *mcpManager) sandboxDirectoryAllowed(path string) bool {
	if m.sandboxDirectory != nil {
		return m.sandboxDirectory(path)
	}
	state, err := filepath.EvalSymlinks(filepath.Dir(filepath.Dir(m.path)))
	home, _ := os.UserHomeDir()
	return err == nil && safeWorkspaceDirectory(path, state, home)
}

func (server mcpServerRecord) sandboxed() bool {
	return server.Transport == "stdio" && server.Workspace != nil && server.Workspace.Sandbox && server.pluginID == "" && server.nativeConnect == nil
}
