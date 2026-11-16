package ai

import (
	"context"
	"errors"
	"os"
	"path/filepath"

	"github.com/floegence/redeven/internal/cachecleanup"
	"github.com/floegence/redeven/internal/session"
)

// Only Chromium's regenerable caches belong here. Cookies, history, site data,
// sessions, downloads, extension state and retained screenshots are excluded.
var browserCachePaths = []string{"Default/Cache", "Default/Code Cache", "Default/GPUCache", "ShaderCache", "GrShaderCache", "GraphiteDawnCache", "DawnGraphiteCache"}

type BrowserCache struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	State string `json:"state"`
	Bytes int64  `json:"bytes"`
	Files int64  `json:"files"`
}

func (r *ComputerUseRuntime) BrowserCaches(ctx context.Context, meta *session.Meta) ([]BrowserCache, error) {
	if err := requireRead(meta); err != nil {
		return nil, err
	}
	if err := r.connectMu.LockContext(ctx); err != nil {
		return nil, err
	}
	profiles, err := r.managedProfilesLocked()
	if err != nil {
		r.connectMu.Unlock()
		return nil, err
	}
	resources, err := r.managedResources()
	live := make(map[string]bool, len(r.managedProfiles))
	for id, profile := range r.managedProfiles {
		live[id] = profile != nil
	}
	r.connectMu.Unlock()
	if err != nil {
		return nil, err
	}
	// Measurements do not hold connection admission. Cleanup rechecks ownership
	// under that lock; opening statistics must never delay browser startup.
	parent, err := openBrowserProfiles(resources.ProfileDir)
	if errors.Is(err, os.ErrNotExist) {
		return []BrowserCache{}, nil
	}
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	out := make([]BrowserCache, 0, len(profiles))
	for _, profile := range profiles {
		item := BrowserCache{ID: profile.ID, Name: profile.Name, State: "ready"}
		if live[profile.ID] {
			item.State = "in_use"
		}
		root, err := cachecleanup.Open(parent, profile.ID)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			item.State = "unavailable"
		} else {
			if _, e := root.Lstat(".flower-browser-process.json"); !errors.Is(e, os.ErrNotExist) {
				item.State = "in_use"
			}
			result, e := browserCacheContents(ctx, root, false)
			root.Close()
			if e != nil {
				item.State = "unavailable"
			} else {
				item.Bytes, item.Files = result.Bytes, result.Files
			}
		}
		out = append(out, item)
	}
	return out, ctx.Err()
}

func (r *ComputerUseRuntime) ClearBrowserCache(ctx context.Context, meta *session.Meta, id string) (cachecleanup.Result, error) {
	if err := requireRWX(meta); err != nil {
		return cachecleanup.Result{}, err
	}
	if err := r.connectMu.LockContext(ctx); err != nil {
		return cachecleanup.Result{}, err
	}
	defer r.connectMu.Unlock()
	profiles, err := r.managedProfilesLocked()
	if err != nil {
		return cachecleanup.Result{}, err
	}
	known := false
	for _, profile := range profiles {
		if profile.ID == id {
			known = true
		}
	}
	if !known {
		return cachecleanup.Result{}, errors.New("unknown managed profile")
	}
	if r.managedProfiles[id] != nil {
		return cachecleanup.Result{}, errManagedBrowserInUse
	}
	resources, err := r.managedResources()
	if err != nil {
		return cachecleanup.Result{}, err
	}
	parent, err := openBrowserProfiles(resources.ProfileDir)
	if err != nil {
		return cachecleanup.Result{}, err
	}
	defer parent.Close()
	root, err := cachecleanup.Open(parent, id)
	if err != nil {
		return cachecleanup.Result{}, err
	}
	defer root.Close()
	release, err := lockBrowserCache(root)
	if err != nil {
		return cachecleanup.Result{}, err
	}
	defer release()
	// A process receipt is unresolved ownership, even if this runtime has not
	// attached it. Only the existing lifecycle owner may recover that process.
	if _, err := root.Lstat(".flower-browser-process.json"); !errors.Is(err, os.ErrNotExist) {
		return cachecleanup.Result{}, errManagedBrowserInUse
	}
	return browserCacheContents(ctx, root, true)
}

func browserCacheContents(ctx context.Context, root *os.Root, clear bool) (result cachecleanup.Result, err error) {
	var roots []*os.Root
	defer func() {
		for _, root := range roots {
			root.Close()
		}
	}()
	for _, path := range browserCachePaths {
		cache, e := cachecleanup.Open(root, path)
		if errors.Is(e, os.ErrNotExist) {
			continue
		}
		if e != nil {
			return result, e
		}
		roots = append(roots, cache)
		part, e := cachecleanup.Inspect(ctx, cache)
		if e != nil {
			return cachecleanup.Result{}, e
		}
		if !clear {
			result.Bytes += part.Bytes
			result.Files += part.Files
		}
	}
	if clear {
		for _, cache := range roots {
			part, e := cachecleanup.Clear(ctx, cache)
			result.Bytes += part.Bytes
			result.Files += part.Files
			if e != nil {
				return result, e
			}
		}
	}
	return result, nil
}

func openBrowserProfiles(directory string) (*os.Root, error) {
	parent, err := os.OpenRoot(filepath.Dir(filepath.Dir(directory)))
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	return cachecleanup.Open(parent, filepath.Join(filepath.Base(filepath.Dir(directory)), filepath.Base(directory)))
}
