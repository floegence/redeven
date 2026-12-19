package storagecontract

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// IMPORTANT: Complete each location without an entry or time cutoff. Bound
// memory with directory batches and honor cancellation throughout. It never
// opens databases, follows symlinks, changes permissions or grants deletion.
// Cleanup belongs to each live owner, never a generic RemoveAll endpoint.
// Part describes an immediate child, measured during the same traversal.
type Part struct {
	Name  string `json:"name"`
	Kind  string `json:"kind"`
	Bytes int64  `json:"bytes"`
	Files int64  `json:"files"`
}

type Entry struct {
	SampledAt    int64    `json:"sampled_at"`
	Files        int64    `json:"files"`
	Directories  int64    `json:"directories"`
	Parts        []Part   `json:"parts"`
	OtherBytes   int64    `json:"other_bytes"`
	OtherCount   int      `json:"other_count"`
	ID           string   `json:"id"`
	Path         string   `json:"path"`
	RelatedPaths []string `json:"related_paths,omitempty"`
	Kind         string   `json:"kind"`
	Backup       string   `json:"backup"`
	Bytes        int64    `json:"bytes"`
	Complete     bool     `json:"complete"`
	Present      bool     `json:"present"`
}

// Locations are the placement declaration used by both constructors and the
// inspector. Owners keep their formats and lifecycle; paths grant no access.
var locations = []struct{ id, path, kind, backup string }{
	{"configuration", "config.json", "identity", "environment"},
	{"credentials", "secrets.json", "identity", "environment"},
	{"flower", "ai", "persistent", "environment"},
	{"flower_media", "computer/keyframes", "persistent", "environment"},
	{"apps", "apps/plugins", "persistent", "environment"},
	{"skills", SkillsRelative, "persistent", "environment"},
	{"computer", "computer", "mixed", "environment"},
	{"task_files", "task-files", "working", "environment"},
	{"services", "apps/managed-web-services", "persistent", "environment"},
	{"service_registry", "apps/portforward", "persistent", "environment"},
	{"code", "apps/code", "persistent", "environment"},
	{"automation", "apps/automation", "persistent", "environment"},
	{"tessiven", "apps/tessiven", "persistent", "environment"},
	{"workbench", "apps/workbench", "persistent", "environment"},
	{"personal-ui", "apps/personal-ui", "persistent", "environment"},
	{"terminal", "apps/terminal", "persistent", "environment"},
	{"favorites", "apps/filesystem", "persistent", "environment"},
	{"documents", "apps/documents", "persistent", "environment"},
	{"projects", "apps/projects", "persistent", "environment"},
	{"read_state", "apps/appserver", "persistent", "environment"},
	{"app_drafts", "apps/plugin-creation", "persistent", "environment"},
	{"snapshots", "flower-maintenance", "recovery", "environment"},
	{"cache", "cache", "cache", "rebuildable"},
	{"runtime", "runtime", "mixed", "environment"},
	{"audit", "audit", "logs", "environment"},
	{"diagnostics", "diagnostics", "logs", "optional"},
	{"containers", "apps/containers", "persistent", "environment"},
	{"access", "access-auth.sqlite", "identity", "environment"},
	{"access_identity", "access-identity.key", "identity", "environment"},
	{"tls", "local-ui-tls", "identity", "environment"},
	{"web_entry", "web-entry", "identity", "environment"},
	{"gateway", "gateway", "identity", "environment"},
}

func LocationPath(stateDir, id string) string {
	for _, spec := range locations {
		if spec.id == id {
			return filepath.Join(stateDir, filepath.FromSlash(spec.path))
		}
	}
	panic("undeclared storage location: " + id)
}

func Entries(stateDir string) []Entry {
	out := make([]Entry, 0, len(locations))
	for _, spec := range locations {
		entry := Entry{ID: spec.id, Path: LocationPath(stateDir, spec.id), Kind: spec.kind, Backup: spec.backup}
		if spec.id == "access" {
			for _, name := range []string{"access-auth.key", "access-auth.sqlite-wal", "access-auth.sqlite-shm", "access-auth.sqlite-journal"} {
				entry.RelatedPaths = append(entry.RelatedPaths, filepath.Join(stateDir, name))
			}
		}
		out = append(out, entry)
	}
	return out
}

func Inventory(ctx context.Context, stateDir string) []Entry {
	entries := Entries(stateDir)
	Inspect(ctx, stateDir, func(index int, entry Entry) { entries[index] = entry })
	return entries
}

// Inspect publishes only finished locations. A slow location never withholds
// earlier measurements; cancellation never publishes an unfinished location.
func Inspect(ctx context.Context, stateDir string, publish func(int, Entry)) {
	InspectEntries(ctx, stateDir, Entries(stateDir), nil, publish)
}

func InspectEntries(ctx context.Context, stateDir string, entries []Entry, excluded []string, publish func(int, Entry)) {
	// Declared nested locations belong exclusively to their own measurement.
	// Physical placement must not duplicate a product owner's bytes or scan.
	locations := make(map[string]struct{}, len(entries))
	for _, entry := range entries {
		for _, path := range append([]string{entry.Path}, entry.RelatedPaths...) {
			if relative, err := filepath.Rel(stateDir, path); err == nil {
				locations[filepath.Clean(relative)] = struct{}{}
			}
		}
	}
	for _, path := range excluded {
		if relative, err := filepath.Rel(stateDir, path); err == nil {
			locations[relative] = struct{}{}
		}
	}
	root, err := os.OpenRoot(stateDir)
	if err == nil {
		defer root.Close()
	}
	for i, entry := range entries {
		if ctx.Err() != nil {
			return
		}
		if err == nil {
			relative, relErr := filepath.Rel(stateDir, entry.Path)
			if relErr == nil {
				measure(ctx, root, filepath.ToSlash(relative), &entry, locations)
				for _, path := range entry.RelatedPaths {
					part := Entry{}
					relative, relErr := filepath.Rel(stateDir, path)
					if relErr == nil {
						measure(ctx, root, filepath.ToSlash(relative), &part, locations)
					}
					entry.Complete = entry.Complete && part.Complete
					entry.Present = entry.Present || part.Present
					entry.Bytes += part.Bytes
					entry.Files += part.Files
					entry.Directories += part.Directories
				}
				if !entry.Complete {
					entry.Bytes = 0
					entry.Files = 0
					entry.Directories = 0
					entry.Parts = nil
				}
			}
		}
		if ctx.Err() != nil {
			return
		}
		entry.SampledAt = time.Now().UnixMilli()
		publish(i, entry)
	}
}

func measure(ctx context.Context, root *os.Root, relative string, entry *Entry, locations map[string]struct{}) {
	cursor := ""
	for _, part := range strings.Split(relative, "/") {
		cursor = filepath.Join(cursor, part)
		info, err := root.Lstat(cursor)
		if errors.Is(err, os.ErrNotExist) {
			entry.Complete = true
			return
		}
		if err != nil || info.Mode()&os.ModeSymlink != 0 {
			return
		}
	}
	info, err := root.Lstat(relative)
	if errors.Is(err, os.ErrNotExist) {
		entry.Complete = true
		return
	}
	if err != nil {
		return
	}
	entry.Present = true
	if info.Mode()&os.ModeSymlink != 0 {
		return
	}
	entry.Complete = true
	var walk func(string, os.FileInfo, int)
	walk = func(name string, info os.FileInfo, depth int) {
		if ctx.Err() != nil {
			entry.Complete = false
			return
		}
		// Count a nested link's own bytes, never the target. Dependency links
		// are ordinary directory entries and do not make a full scan partial.
		if info.Mode().IsRegular() || info.Mode()&os.ModeSymlink != 0 {
			entry.Bytes += info.Size()
			entry.Files++
			return
		}
		if !info.IsDir() {
			return
		}
		if depth > 0 {
			entry.Directories++
		}
		directory, err := root.Open(name)
		if err != nil {
			entry.Complete = false
			return
		}
		defer directory.Close()
		opened, err := directory.Stat()
		if err != nil || !os.SameFile(info, opened) {
			entry.Complete = false
			return
		}
		for {
			if ctx.Err() != nil {
				entry.Complete = false
				return
			}
			// Readdir stats relative to the already opened directory. Avoid
			// resolving every ancestor again through Root.Lstat for every file.
			children, err := directory.Readdir(128)
			for _, child := range children {
				if ctx.Err() != nil {
					entry.Complete = false
					return
				}
				childPath := filepath.Join(name, child.Name())
				if _, separatelyOwned := locations[childPath]; separatelyOwned {
					continue
				}
				beforeBytes, beforeFiles := entry.Bytes, entry.Files
				walk(childPath, child, depth+1)
				if depth == 0 {
					kind := "file"
					if child.IsDir() {
						kind = "directory"
					} else if child.Mode()&os.ModeSymlink != 0 {
						kind = "symlink"
					}
					entry.Parts = append(entry.Parts, Part{Name: child.Name(), Kind: kind, Bytes: entry.Bytes - beforeBytes, Files: entry.Files - beforeFiles})
					sort.Slice(entry.Parts, func(i, j int) bool {
						if entry.Parts[i].Bytes == entry.Parts[j].Bytes {
							return entry.Parts[i].Name < entry.Parts[j].Name
						}
						return entry.Parts[i].Bytes > entry.Parts[j].Bytes
					})
					if len(entry.Parts) > 12 {
						entry.OtherBytes += entry.Parts[12].Bytes
						entry.OtherCount++
						entry.Parts = entry.Parts[:12]
					}
				}
			}
			if err == io.EOF {
				return
			}
			if err != nil {
				entry.Complete = false
				return
			}
		}
	}
	walk(relative, info, 0)
	// An unreadable or changing location is unavailable, never a displayed
	// lower-bound number that could be mistaken for completed accounting.
	if !entry.Complete {
		entry.Bytes = 0
		entry.Files = 0
		entry.Directories = 0
		entry.Parts = nil
		entry.OtherBytes = 0
		entry.OtherCount = 0
	}
}
