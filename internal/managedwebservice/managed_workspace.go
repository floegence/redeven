package managedwebservice

import (
	"crypto/rand"
	"errors"
	"io"
	"os"
	"path/filepath"

	"github.com/floegence/redeven/internal/filesystemscope"
	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

func (m *Manager) managedWorkspacePath(id string) string {
	if !managedWorkspaceIdentityPattern.MatchString(id) {
		return ""
	}
	return filepath.Join(m.stateDir, "instances", id, "workspace")
}

func (m *Manager) resolveServiceInstallWorkspace(path, id string) (filesystemscope.ResolvedPath, string, error) {
	if path != m.managedWorkspacePath(id) {
		if pathsOverlap(path, m.stateDir) {
			return filesystemscope.ResolvedPath{}, "", serviceError("WORKSPACE_UNAVAILABLE", "Choose a directory outside service-managed storage.", 400, false, nil)
		}
		return m.resolveInstallWorkspace(path)
	}
	service := &pfregistry.ManagedService{ServiceID: id, WorkspacePath: path, WorkspaceOwnership: workspaceOwnershipPending}
	prepared, err := m.prepareServiceWorkspace(service, workspaceAllowMissing)
	return prepared.resolved, workspaceOwnershipPending, err
}

// The canonical service record owns this exact instance path. Managed workspaces
// do not expand the user's filesystem scope or the generic deletion boundary.
func (m *Manager) prepareServiceWorkspace(service *pfregistry.ManagedService, mode workspacePreparationMode) (workspacePreparation, error) {
	if service.WorkspacePath != m.managedWorkspacePath(service.ServiceID) {
		return m.prepareWorkspace(service.WorkspacePath, mode)
	}
	unavailable := func(err error) (workspacePreparation, error) {
		return workspacePreparation{}, serviceError("WORKSPACE_UNAVAILABLE", "The managed workspace is unavailable or its identity changed.", 409, false, err)
	}
	path := service.WorkspacePath
	info, err := os.Lstat(m.stateDir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return unavailable(err)
	}
	root, err := os.OpenRoot(m.stateDir)
	if err != nil {
		return unavailable(err)
	}
	defer root.Close()
	resolved := filesystemscope.ResolvedPath{InputPath: path, LogicalAbs: path, RealAbs: path}
	relative := filepath.Join("instances", service.ServiceID, "workspace")
	create := mode == workspaceCreateIfMissing && service.WorkspaceOwnership == workspaceOwnershipPending
	cursor := ""
	for _, part := range []string{"instances", service.ServiceID, "workspace"} {
		cursor = filepath.Join(cursor, part)
		info, err := root.Lstat(cursor)
		if errors.Is(err, os.ErrNotExist) {
			if mode == workspaceAllowMissing {
				return workspacePreparation{resolved: resolved}, nil
			}
			if !create {
				return unavailable(err)
			}
			if err := root.Mkdir(cursor, 0700); err != nil && !errors.Is(err, os.ErrExist) {
				return unavailable(err)
			}
			info, err = root.Lstat(cursor)
		}
		if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return unavailable(err)
		}
	}
	marker := filepath.Join(relative, ".service-owner")
	if _, err := root.Lstat(marker); errors.Is(err, os.ErrNotExist) && create {
		// Only the admitted pending install can initialize an empty instance workspace.
		directory, err := root.Open(relative)
		if err != nil {
			return unavailable(err)
		}
		entries, readErr := directory.ReadDir(1)
		directory.Close()
		if len(entries) != 0 || (readErr != nil && !errors.Is(readErr, io.EOF)) {
			return unavailable(readErr)
		}
		temporary := filepath.Join(relative, ".owner-"+rand.Text())
		file, err := root.OpenFile(temporary, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return unavailable(err)
		}
		defer root.Remove(temporary)
		_, writeErr := file.WriteString(service.ServiceID)
		if err := errors.Join(writeErr, file.Sync(), file.Close()); err != nil {
			return unavailable(err)
		}
		if err := root.Link(temporary, marker); err != nil {
			return unavailable(err)
		}
	}
	info, err = root.Lstat(marker)
	if err != nil || !info.Mode().IsRegular() || info.Size() != int64(len(service.ServiceID)) {
		return unavailable(err)
	}
	raw, err := root.ReadFile(marker)
	if err != nil || string(raw) != service.ServiceID {
		return unavailable(err)
	}
	return workspacePreparation{resolved: resolved, exists: true, created: create}, nil
}
