package appserver

import (
	"context"
	"errors"
	"os"

	"github.com/floegence/redeven/internal/cachecleanup"
)

var errSourceIconsBusy = errors.New("source icons are being fetched")

func (c *flowerIconCache) cacheContents(ctx context.Context, remove bool) (cachecleanup.Result, error) {
	if remove {
		c.storageMu.Lock()
		defer c.storageMu.Unlock()
	} else {
		c.storageMu.RLock()
		defer c.storageMu.RUnlock()
	}
	if err := ctx.Err(); err != nil {
		return cachecleanup.Result{}, err
	}
	c.mu.Lock()
	busy := len(c.flights) > 0
	c.mu.Unlock()
	if remove && busy {
		return cachecleanup.Result{}, errSourceIconsBusy
	}
	// Pin the owner directory from the Environment root; do not accept a cache
	// symlink redirected toward credentials or another storage owner.
	base, err := os.OpenRoot(c.stateDir)
	if errors.Is(err, os.ErrNotExist) {
		if remove {
			c.mu.Lock()
			clear(c.icons)
			c.mu.Unlock()
		}
		return cachecleanup.Result{}, nil
	}
	if err != nil {
		return cachecleanup.Result{}, err
	}
	defer base.Close()
	root, err := cachecleanup.Open(base, "cache/flower-source-icons")
	if errors.Is(err, os.ErrNotExist) {
		if remove {
			c.mu.Lock()
			clear(c.icons)
			c.mu.Unlock()
		}
		return cachecleanup.Result{}, nil
	}
	if err != nil {
		return cachecleanup.Result{}, err
	}
	defer root.Close()
	if !remove {
		return cachecleanup.Inspect(ctx, root)
	}
	result, err := cachecleanup.Clear(ctx, root)
	if err == nil {
		c.mu.Lock()
		clear(c.icons)
		c.mu.Unlock()
	}
	return result, err
}
