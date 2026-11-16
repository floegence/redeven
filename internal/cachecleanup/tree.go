// Package cachecleanup provides rooted traversal for disposable data selected by
// its live owner. It accepts no product requests or client-selected paths.
package cachecleanup

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

var ErrUnsafe = errors.New("cache location changed or contains unsupported entries")

type Result struct {
	Bytes int64 `json:"bytes"`
	Files int64 `json:"files"`
}

// Open pins a directory and rejects links in every component below the trusted
// owner root. The caller owns admission against writers and process startup.
func Open(root *os.Root, relative string) (*os.Root, error) {
	if !filepath.IsLocal(relative) {
		return nil, ErrUnsafe
	}
	current, err := root.OpenRoot(".")
	if err != nil {
		return nil, err
	}
	for _, name := range strings.Split(filepath.Clean(relative), string(filepath.Separator)) {
		if name == "." {
			continue
		}
		info, e := current.Lstat(name)
		if e != nil {
			current.Close()
			return nil, e
		}
		if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			current.Close()
			return nil, ErrUnsafe
		}
		next, e := current.OpenRoot(name)
		if e == nil {
			var opened os.FileInfo
			opened, e = next.Stat(".")
			if e == nil && !os.SameFile(info, opened) {
				e = ErrUnsafe
			}
		}
		current.Close()
		if e != nil {
			if next != nil {
				next.Close()
			}
			return nil, e
		}
		current = next
	}
	return current, nil
}

// Inspect and Clear never follow links, accept special files, or delete the
// cache root. Clear first validates the whole selected tree; a later failure
// returns confirmed removals and the error, never a success for partial work.
func Inspect(ctx context.Context, root *os.Root) (Result, error) { return walk(ctx, root, false) }
func Clear(ctx context.Context, root *os.Root) (Result, error) {
	if _, err := Inspect(ctx, root); err != nil {
		return Result{}, err
	}
	return walk(ctx, root, true)
}
func walk(ctx context.Context, root *os.Root, remove bool) (result Result, err error) {
	directory, err := root.Open(".")
	if err != nil {
		return result, err
	}
	defer directory.Close()
	for {
		if err = ctx.Err(); err != nil {
			return result, err
		}
		entries, readErr := directory.Readdir(128)
		for _, info := range entries {
			if err = ctx.Err(); err != nil {
				return result, err
			}
			name := info.Name()
			if info.IsDir() {
				child, e := Open(root, name)
				if e != nil {
					return result, e
				}
				part, e := walk(ctx, child, remove)
				child.Close()
				result.Bytes += part.Bytes
				result.Files += part.Files
				if e != nil {
					return result, e
				}
				if remove {
					current, e := root.Lstat(name)
					if e != nil || !os.SameFile(info, current) {
						return result, ErrUnsafe
					}
					if e = root.Remove(name); e != nil {
						return result, e
					}
				}
			} else {
				if !info.Mode().IsRegular() {
					return result, ErrUnsafe
				}
				if remove {
					current, e := root.Lstat(name)
					if e != nil || !os.SameFile(info, current) || !current.Mode().IsRegular() {
						return result, ErrUnsafe
					}
					if e = root.Remove(name); e != nil {
						return result, e
					}
				}
				result.Bytes += info.Size()
				result.Files++
			}
		}
		if readErr == io.EOF {
			return result, nil
		}
		if readErr != nil {
			return result, readErr
		}
	}
}
