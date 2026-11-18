package automation

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

type snapshotBudget struct {
	bytes   int64
	entries int
}
type directoryEntry struct {
	Path      string `json:"path"`
	Directory bool   `json:"directory,omitempty"`
	Data      []byte `json:"data,omitempty"`
}

// Pin each opened child to the selected tree and check its own Environment
// access. Never dereference links or open devices while capturing inputs.
func (s *Store) directorySnapshot(ctx context.Context, source string, budget *snapshotBudget) ([]byte, error) {
	file, err := s.openReference(source)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	entries := []directoryEntry{}
	var walk func(*os.File, string, int) error
	walk = func(dir *os.File, prefix string, depth int) error {
		if depth > 48 {
			return fmt.Errorf("directory input too deep: %w", ErrInvalid)
		}
		for {
			if err := ctx.Err(); err != nil {
				return err
			}
			batch, err := dir.ReadDir(64)
			if err == io.EOF {
				return nil
			}
			if err != nil {
				return err
			}
			for _, item := range batch {
				budget.entries--
				if budget.entries < 0 {
					return fmt.Errorf("directory input has too many entries: %w", ErrInvalid)
				}
				rel := filepath.Join(prefix, item.Name())
				info, err := item.Info()
				if err != nil {
					return err
				}
				if !info.IsDir() && !info.Mode().IsRegular() {
					return fmt.Errorf("directory input contains a link or special file: %s: %w", rel, ErrInvalid)
				}
				child, err := s.openReference(filepath.Join(source, rel))
				if err != nil {
					return err
				}
				err = func() error {
					defer child.Close()
					actual, err := child.Stat()
					if err != nil || !os.SameFile(actual, info) {
						return ErrConflict
					}
					entry := directoryEntry{Path: filepath.ToSlash(rel), Directory: info.IsDir()}
					if info.IsDir() {
						entries = append(entries, entry)
						return walk(child, rel, depth+1)
					}
					limit := min(budget.bytes, int64(2<<20))
					if actual.Size() > limit {
						return fmt.Errorf("directory input exceeds capture limit: %w", ErrInvalid)
					}
					entry.Data, err = io.ReadAll(io.LimitReader(child, limit+1))
					if err != nil {
						return err
					}
					if int64(len(entry.Data)) > limit {
						return ErrInvalid
					}
					budget.bytes -= int64(len(entry.Data))
					entries = append(entries, entry)
					return nil
				}()
				if err != nil {
					return err
				}
			}
		}
	}
	if err = walk(file, "", 0); err != nil {
		return nil, err
	}
	slices.SortFunc(entries, func(a, b directoryEntry) int { return strings.Compare(a.Path, b.Path) })
	return json.Marshal(entries)
}

func restoreDirectoryInput(root *os.Root, dest string, data []byte) error {
	var entries []directoryEntry
	if err := json.Unmarshal(data, &entries); err != nil {
		return err
	}
	if err := root.RemoveAll(dest); err != nil {
		return err
	}
	if err := root.Mkdir(dest, 0700); err != nil {
		return err
	}
	tree, err := root.OpenRoot(dest)
	if err != nil {
		return err
	}
	defer tree.Close()
	for _, e := range entries {
		p := filepath.FromSlash(e.Path)
		if !filepath.IsLocal(p) || p == "." {
			return ErrInvalid
		}
		if e.Directory {
			err = tree.MkdirAll(p, 0700)
		} else {
			err = tree.WriteFile(p, e.Data, 0600)
		}
		if err != nil {
			return err
		}
	}
	return nil
}
