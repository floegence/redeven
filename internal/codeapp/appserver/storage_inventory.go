package appserver

import (
	"net/http"

	"github.com/floegence/redeven/internal/storagecontract"
	"github.com/shirou/gopsutil/v4/disk"
)

func (g *Server) handleStorageInventory(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if _, ok := g.requirePermission(w, r, requiredPermissionAdmin); !ok {
		return
	}
	if g.stateDir == "" || g.stateDir == "." {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "Storage is unavailable"})
		return
	}
	if r.Context().Err() != nil {
		writeJSON(w, http.StatusRequestTimeout, apiResp{OK: false, Error: "Storage inspection canceled"})
		return
	}
	device := r.URL.Query().Get("scope") == "device"
	if device && g.stateRoot == "" {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{OK: false, Error: "Device storage is unavailable"})
		return
	}
	g.storageMu.Lock()
	if g.storageInspector == nil {
		g.storageInspector = storagecontract.NewInspector(g.stateDir)
	}
	inspector := g.storageInspector
	if device {
		if g.deviceStorageInspector == nil {
			g.deviceStorageInspector = storagecontract.NewDeviceInspector(g.stateRoot, g.stateDir)
		}
		inspector = g.deviceStorageInspector
	}
	snapshot := inspector.Read(r.URL.Query().Get("refresh") == "1")
	g.storageMu.Unlock()
	// Filesystem capacity is an OS counter, separate from logical file sizes.
	// It must never be inferred by adding the selected environment locations.
	var volume any
	if usage, err := disk.UsageWithContext(r.Context(), g.stateDir); err == nil {
		volume = map[string]uint64{"total": usage.Total, "free": usage.Free, "used": usage.Used}
	}
	if r.Context().Err() != nil {
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: struct {
		storagecontract.Snapshot
		Volume any `json:"volume"`
	}{snapshot, volume}})
}
