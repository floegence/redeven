package ai

import (
	"context"
	"github.com/floegence/redeven/internal/directoryfavorites"
	"slices"

	"github.com/floegence/redeven/internal/filesystemscope"
	runtimefs "github.com/floegence/redeven/internal/fs"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

func (c pluginClientScope) workspaceScope(ctx context.Context) (*filesystemscope.Registry, error) {
	if c.meta == nil || !c.meta.CanRead {
		return nil, pluginflower.ErrUnavailable
	}
	binding, err := c.service.pluginFlower.Get(ctx, c.owner, c.bindingID)
	if err != nil {
		return nil, err
	}
	profile, err := pluginflower.DecodeProfile(binding.Profile)
	if err != nil {
		return nil, err
	}
	grants, err := pluginflower.DecodeGrants(binding.Grants, profile)
	if err != nil {
		return nil, err
	}
	if !slices.Contains(grants.HostTools, "file_read") {
		return nil, pluginflower.ErrUnavailable
	}
	c.service.mu.Lock()
	scope := c.service.scope
	c.service.mu.Unlock()
	if scope == nil {
		return nil, pluginflower.ErrUnavailable
	}
	return scope, nil
}

func init() {
	pluginFlowerClientOperations["workspace.directory.create"] = pluginOperation("write", func(ctx context.Context, c pluginClientScope, in struct {
		Path string `json:"path"`
	}) (pluginEmpty, error) {
		if err := requireRWX(c.meta); err != nil {
			return pluginEmpty{}, err
		}
		scope, err := c.workspaceScope(ctx)
		if err != nil {
			return pluginEmpty{}, err
		}
		binding, err := c.service.pluginFlower.Get(ctx, c.owner, c.bindingID)
		if err != nil {
			return pluginEmpty{}, err
		}
		profile, err := pluginflower.DecodeProfile(binding.Profile)
		if err != nil {
			return pluginEmpty{}, err
		}
		grants, err := pluginflower.DecodeGrants(binding.Grants, profile)
		if err != nil {
			return pluginEmpty{}, err
		}
		if grants.PermissionType != "full_access" || !slices.Contains(grants.HostTools, "file_write") {
			return pluginEmpty{}, pluginflower.ErrUnavailable
		}
		_, err = runtimefs.NewServiceWithCoordinator(scope, c.service.filesystemMutationCoordinator).CreateDirectory(ctx, in.Path, false)
		return pluginEmpty{}, err
	})
	pluginFlowerClientOperations["workspace.favorites"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, _ pluginEmpty) (directoryfavorites.Snapshot, error) {
		if _, err := c.workspaceScope(ctx); err != nil {
			return directoryfavorites.Snapshot{}, err
		}
		return c.service.pluginFlower.DirectoryFavorites(ctx, c.owner, c.bindingID)
	})
	pluginFlowerClientOperations["workspace.favorite.set"] = pluginOperation("write", func(ctx context.Context, c pluginClientScope, in struct {
		Path     string `json:"path"`
		Favorite bool   `json:"favorite"`
	}) (directoryfavorites.Snapshot, error) {
		scope, err := c.workspaceScope(ctx)
		if err != nil {
			return directoryfavorites.Snapshot{}, err
		}
		if in.Favorite {
			if _, err := scope.Resolve(in.Path, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true}); err != nil {
				return directoryfavorites.Snapshot{}, err
			}
		}
		return c.service.pluginFlower.SetDirectoryFavorite(ctx, c.owner, c.bindingID, in.Path, in.Favorite)
	})
	pluginFlowerClientOperations["workspace.context"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, _ pluginEmpty) (*runtimefs.PathContextResponse, error) {
		scope, err := c.workspaceScope(ctx)
		if err != nil {
			return nil, err
		}
		return runtimefs.NewServiceWithScope(scope).PathContext(), nil
	})
	pluginFlowerClientOperations["workspace.list"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, in struct {
		Path       string `json:"path"`
		ShowHidden bool   `json:"show_hidden"`
	}) (*runtimefs.ListResponse, error) {
		scope, err := c.workspaceScope(ctx)
		if err != nil {
			return nil, err
		}
		return runtimefs.NewServiceWithScope(scope).ListDirectory(in.Path, in.ShowHidden)
	})
	pluginFlowerClientOperations["workspace.file.read"] = pluginOperation("read", func(ctx context.Context, c pluginClientScope, in struct {
		Path   string `json:"path"`
		Offset int64  `json:"offset"`
	}) (FlowerFileChunk, error) {
		scope, err := c.workspaceScope(ctx)
		if err != nil {
			return FlowerFileChunk{}, err
		}
		file, err := scope.OpenRead(in.Path)
		if err != nil {
			return FlowerFileChunk{}, err
		}
		defer file.Close()
		return ReadFlowerFileChunk(file, in.Offset)
	})
	pluginFlowerClientOperations["reference.resolve"] = pluginThreadOperation("read", func(s *Service, ctx context.Context, meta *session.Meta, id string, in FlowerCanonicalReferenceOpenRequest) (struct {
		Kind  string `json:"kind"`
		Label string `json:"label"`
		Path  string `json:"path"`
	}, error) {
		var out struct {
			Kind  string `json:"kind"`
			Label string `json:"label"`
			Path  string `json:"path"`
		}
		scope, ok := pluginScope(ctx)
		if !ok {
			return out, pluginflower.ErrUnavailable
		}
		if _, err := (pluginClientScope{service: s, meta: meta, owner: scope.Owner, bindingID: scope.BindingID}).workspaceScope(ctx); err != nil {
			return out, err
		}
		in.ThreadID = id
		target, err := s.ResolveFlowerCanonicalReferenceOpenTarget(ctx, meta, in)
		out.Kind, out.Label, out.Path = target.Kind, target.Label, target.Path
		return out, err
	})
}
