package storagecontract

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/floegence/redeven/internal/cachecleanup"
)

const TaskPageSize = 20

type TaskPage struct {
	Entries    []Entry `json:"entries"`
	NextCursor string  `json:"next_cursor"`
}

// TaskFilesPage bounds retained names and measurements to one explicit page.
// Summary reads remain snapshot-only. A cursor is a lexical child identity,
// never a path; opaque staging entries are not presented as conversations.
func TaskFilesPage(ctx context.Context, stateDir, cursor string) (TaskPage, error) {
	out := TaskPage{Entries: []Entry{}}
	if cursor != "" && !taskDirectoryName(cursor) {
		return out, errors.New("invalid cursor")
	}
	root, err := os.OpenRoot(stateDir)
	if err != nil {
		return out, err
	}
	defer root.Close()
	tasks, err := cachecleanup.Open(root, "task-files")
	if errors.Is(err, os.ErrNotExist) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	defer tasks.Close()
	directory, err := tasks.Open(".")
	if err != nil {
		return out, err
	}
	defer directory.Close()
	names := []string{}
	for {
		if err := ctx.Err(); err != nil {
			return out, err
		}
		entries, err := directory.ReadDir(128)
		for _, entry := range entries {
			name := entry.Name()
			if !entry.IsDir() || !taskDirectoryName(name) || name <= cursor {
				continue
			}
			names = append(names, name)
			sort.Strings(names)
			if len(names) > TaskPageSize+1 {
				names = names[:TaskPageSize+1]
			}
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return out, err
		}
	}
	if len(names) > TaskPageSize {
		names = names[:TaskPageSize]
		out.NextCursor = names[len(names)-1]
	}
	for _, name := range names {
		if err := ctx.Err(); err != nil {
			return out, err
		}
		entry := Entry{ID: name, Path: filepath.Join(stateDir, "task-files", name), Kind: "working"}
		measure(ctx, tasks, name, &entry, nil)
		out.Entries = append(out.Entries, entry)
	}
	return out, ctx.Err()
}
func taskDirectoryName(name string) bool {
	return name != "" && len(name) <= 200 && !strings.HasPrefix(name, ".") && !strings.ContainsAny(name, "/\\") && filepath.IsLocal(name)
}
