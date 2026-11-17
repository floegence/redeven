package storagecontract

import (
	"context"
	"path/filepath"
	"slices"
)

// Device entries never include an Environment's tree, even with custom placement.
// Desktop userData and custom installations are reported by their local owner.
func DeviceEntries(root string) []Entry {
	out := []Entry{}
	for _, spec := range []struct{ id, path, kind, backup string }{
		{"catalog", "catalog", "identity", "device"},
		{"shared", "shared", "mixed", "device"},
		{"device_cache", "cache", "cache", "rebuildable"},
		{"installations", "bin", "mixed", "optional"},
		{"tools", "tools", "cache", "rebuildable"},
		{"gateways", "gateways", "identity", "device"},
		{"maintenance", "maintenance", "persistent", "device"},
		{"device_runtime", "runtime", "mixed", "device"},
	} {
		out = append(out, Entry{ID: spec.id, Path: filepath.Join(root, spec.path), Kind: spec.kind, Backup: spec.backup})
	}
	return out
}
func NewDeviceInspector(root, environment string) *Inspector {
	entries := slices.DeleteFunc(DeviceEntries(root), func(entry Entry) bool { return !External(entry.Path, environment) })
	return &Inspector{stateDir: root, snapshot: Snapshot{Entries: entries}, inspect: func(ctx context.Context, root string, publish func(int, Entry)) {
		InspectEntries(ctx, root, entries, []string{environment}, publish)
	}}
}
