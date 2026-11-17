package ai

import (
	"context"
	"os"
	"path/filepath"

	"github.com/floegence/redeven/internal/browserbridge"
	"github.com/floegence/redeven/internal/storagecontract"
)

func (s *Service) MCPStorageLocations(after, environment string) (storagecontract.BindingPage, error) {
	catalog, err := s.ListMCPServers()
	if err != nil {
		return storagecontract.BindingPage{}, err
	}
	values := []storagecontract.Binding{}
	for _, item := range catalog.Servers {
		if item.PluginID == "" && storagecontract.External(item.WorkingDirectory, environment) {
			values = append(values, storagecontract.Binding{ID: item.ID, Owner: "mcp", Path: item.WorkingDirectory, Role: "project", Backup: "external"})
		}
	}
	return storagecontract.PageBindings(values, after, 50), nil
}

// Browser discovery is the same bounded OS installation inventory used by setup.
// Existing registered placement is reported without staging or rewriting it.
func (r *ComputerUseRuntime) ExtensionStorageLocations(ctx context.Context, after string) (storagecontract.BindingPage, error) {
	out := []storagecontract.Binding{}
	r.mu.RLock()
	managed, ok := r.executors["browser-main"].(*PlaywrightTargetExecutor)
	profile := ""
	if ok {
		profile = managed.ProfileDir
	}
	r.mu.RUnlock()
	if profile == "" {
		return storagecontract.PageBindings(out, after, 50), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return storagecontract.BindingPage{}, err
	}
	installations, err := browserbridge.Installations()
	if err != nil {
		return storagecontract.BindingPage{}, err
	}
	for _, installation := range installations {
		if err := ctx.Err(); err != nil {
			return storagecontract.BindingPage{}, err
		}
		setup := computerExtensionLocation(home, profile, installation)
		for _, location := range []struct{ role, path string }{{"browser_extension", setup.ExtensionPath}, {"browser_registration", filepath.Join(installation.ManifestDirectory, setup.NativeHost+".json")}} {
			if _, err := os.Lstat(location.path); os.IsNotExist(err) {
				continue
			} else if err != nil {
				return storagecontract.BindingPage{}, err
			}
			out = append(out, storagecontract.Binding{ID: installation.ID + ":" + location.role, Owner: "computer", Path: location.path, Role: location.role, Backup: "external"})
		}
	}
	return storagecontract.PageBindings(out, after, 50), nil
}

func (s *Service) SkillStorageLocations(after, environment string) (storagecontract.BindingPage, error) {
	catalog, err := s.ListSkillsCatalog()
	if err != nil {
		return storagecontract.BindingPage{}, err
	}
	values := []storagecontract.Binding{}
	for _, item := range catalog.Skills {
		if storagecontract.External(item.Path, environment) {
			values = append(values, storagecontract.Binding{ID: item.Path, Owner: "skills", Path: filepath.Dir(item.Path), Role: "project", Backup: "external"})
		}
	}
	return storagecontract.PageBindings(values, after, 50), nil
}
