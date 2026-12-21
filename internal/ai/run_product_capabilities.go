package ai

import (
	"context"
	"errors"
	"strings"

	"github.com/floegence/redeven/internal/ai/threadstore"
)

// runProductCapabilities contains product-owned catalog and resource access
// only. Floret owns turn, interaction, effect and child-thread lifecycle.
type runProductCapabilities struct {
	workspaceLifetime        context.Context
	workspaceSettled         <-chan struct{}
	requireWorkspaceSession  func(context.Context) error
	currentSettings          func(context.Context) (*threadstore.ThreadSettings, error)
	requireAuthorityWritable func(context.Context) error
	getThreadOwnedUpload     func(context.Context, string) (*threadstore.UploadRecord, error)
}

func bindRootRunProductCapabilities(store *threadstore.Store, endpointID string, threadID string, bind runScopeBinder) (runProductCapabilities, error) {
	if store == nil {
		return runProductCapabilities{}, errors.New("run product store is unavailable")
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return runProductCapabilities{}, errors.New("run product authority identity is incomplete")
	}
	return runProductCapabilities{
		currentSettings: func(ctx context.Context) (*threadstore.ThreadSettings, error) {
			ctx, err := bind.apply(ctx)
			if err != nil {
				return nil, err
			}
			return store.GetThreadSettings(ctx, endpointID, threadID)
		},
		requireAuthorityWritable: func(ctx context.Context) error {
			ctx, err := bind.apply(ctx)
			if err != nil {
				return err
			}
			return store.RequireThreadSettingsWritable(ctx, endpointID, threadID)
		},
		getThreadOwnedUpload: func(ctx context.Context, uploadID string) (*threadstore.UploadRecord, error) {
			ctx, err := bind.apply(ctx)
			if err != nil {
				return nil, err
			}
			return store.GetCatalogThreadUpload(ctx, endpointID, threadID, strings.TrimSpace(uploadID))
		},
	}, nil
}

func (c runProductCapabilities) currentThreadSettings(ctx context.Context) (*threadstore.ThreadSettings, error) {
	if c.currentSettings == nil {
		return nil, errors.New("thread settings capability is unavailable")
	}
	return c.currentSettings(ctx)
}

func (c runProductCapabilities) loadThreadOwnedUpload(ctx context.Context, uploadID string) (*threadstore.UploadRecord, error) {
	if c.getThreadOwnedUpload == nil {
		return nil, errors.New("thread upload read capability is unavailable")
	}
	return c.getThreadOwnedUpload(ctx, uploadID)
}
