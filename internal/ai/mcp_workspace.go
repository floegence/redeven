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

	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// A nil workspace on a retained stdio connection means that its historical
// launch directory was never recorded. Only an explicit edit can resolve it.
type MCPWorkspace struct {
	Mode string `json:"mode"`
	Path string `json:"path,omitempty"`
}

var errMCPWorkspaceRequired = errors.New("MCP_WORKSPACE_REQUIRED")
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
			return nil, errMCPWorkspaceRequired
		}
		path := m.workspacePath(input)
		if input.Workspace.Mode == "managed" {
			// Check every managed ancestor without following a placement alias.
			for p := path; ; p = filepath.Dir(p) {
				info, err := os.Lstat(p)
				if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
					return nil, errMCPWorkspaceUnavailable
				}
				if p == filepath.Dir(m.path) {
					break
				}
			}
			marker := filepath.Join(path, ".mcp-owner")
			info, err := os.Lstat(marker)
			if err != nil || !info.Mode().IsRegular() || info.Size() != int64(len(input.ID)) {
				return nil, errMCPWorkspaceUnavailable
			}
			data, err := os.ReadFile(marker)
			if err != nil || string(data) != input.ID {
				return nil, errMCPWorkspaceUnavailable
			}
		} else {
			resolved, err := m.canonicalExternalMCPDirectory(path)
			if err != nil || resolved != filepath.Clean(path) {
				return nil, errMCPWorkspaceUnavailable
			}
			path = resolved
		}
		canonical, err := filepath.EvalSymlinks(path)
		if err != nil {
			return nil, errMCPWorkspaceUnavailable
		}
		input.cwd = canonical
	}
	return connectMCP(ctx, input, options...)
}

func mcpWorkspaceRequired(record mcpServerRecord) bool {
	return record.Transport == "stdio" && record.pluginID == "" && record.nativeConnect == nil && record.Workspace == nil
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
		path = resolved
	}
	canonical, err := filepath.EvalSymlinks(path)
	if err != nil {
		return "", errMCPWorkspaceUnavailable
	}
	info, err := os.Stat(canonical)
	if err != nil || !info.IsDir() {
		return "", errMCPWorkspaceUnavailable
	}
	return canonical, nil
}
