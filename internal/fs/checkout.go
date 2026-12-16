package fs

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"unicode"

	"github.com/floegence/redeven/internal/filesystemscope"
)

var (
	ErrCheckoutExists      = errors.New("checkout destination already exists")
	ErrCheckoutDenied      = errors.New("checkout directory unavailable")
	ErrCheckoutFailed      = errors.New("git checkout failed")
	ErrCheckoutUnconfirmed = errors.New("checkout published but registration unconfirmed")
)

func (s *Service) CheckoutTarget(parent, folder string) (string, error) {
	if strings.TrimSpace(parent) == "" || validateArchiveDestinationName(folder) != nil || len(folder) > 255 || strings.EqualFold(folder, ".git") || strings.IndexFunc(folder, unicode.IsControl) >= 0 || strings.Contains(folder, ":") {
		return "", os.ErrInvalid
	}
	dir, err := s.scope.Resolve(parent, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true, ForWrite: true})
	if err != nil || !dir.Permissions.Read {
		return "", ErrCheckoutDenied
	}
	for path := dir.RealAbs; path != filepath.Dir(path); path = filepath.Dir(path) {
		if strings.EqualFold(filepath.Base(path), ".git") {
			return "", ErrCheckoutDenied
		}
	}
	target := filepath.Join(dir.RealAbs, folder)
	resolved, err := s.scope.ResolveTarget(target, filesystemscope.ResolveOptions{ForWrite: true})
	if err != nil || !resolved.Permissions.Read || resolved.RealAbs != target {
		return "", ErrCheckoutDenied
	}
	return target, nil
}

func (s *Service) CloneCheckout(ctx context.Context, remote, target string, register func(publish func() error) error) error {
	git, ok := s.coordinator.(interface {
		CloneHTTPS(context.Context, string, string) error
	})
	if !ok || register == nil {
		return ErrCheckoutFailed
	}
	parent := filepath.Dir(target)
	check := func() error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if path, err := s.CheckoutTarget(parent, filepath.Base(target)); err != nil || path != target {
			return ErrCheckoutDenied
		}
		if _, err := os.Lstat(target); !errors.Is(err, os.ErrNotExist) {
			return ErrCheckoutExists
		}
		return nil
	}
	if err := check(); err != nil {
		return err
	}
	dir, err := os.Lstat(parent)
	if err != nil || !dir.IsDir() {
		return ErrCheckoutDenied
	}
	staging, err := os.MkdirTemp(parent, ".redeven-clone-")
	if err != nil {
		return ErrCheckoutDenied
	}
	stage, err := os.Lstat(staging)
	if err != nil || !stage.IsDir() {
		return ErrCheckoutDenied
	}
	same := func(path string, initial os.FileInfo) bool {
		current, err := os.Lstat(path)
		return err == nil && os.SameFile(initial, current)
	}
	owned := func() bool { return same(parent, dir) && same(staging, stage) }
	defer func() {
		if owned() {
			_ = os.RemoveAll(staging)
		}
	}()
	if !owned() {
		return ErrCheckoutDenied
	}
	if err := git.CloneHTTPS(ctx, staging, remote); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return ErrCheckoutFailed
	}
	checkout := filepath.Join(staging, "checkout")
	tree, err := os.Lstat(checkout)
	if err != nil || !tree.IsDir() {
		return ErrCheckoutFailed
	}
	published := false
	err = s.coordinateMutation(ctx, filesystemWriteEffect(target), func() error {
		return register(func() error {
			if err := check(); err != nil {
				return err
			}
			if !owned() || !same(checkout, tree) {
				return ErrCheckoutDenied
			}
			if err := renameNoReplace(checkout, target); err != nil {
				if errors.Is(err, errArchiveDestinationExists) {
					return ErrCheckoutExists
				}
				return ErrCheckoutDenied
			}
			published = true
			return nil
		})
	})
	if published && err != nil {
		return ErrCheckoutUnconfirmed
	}
	return err
}
