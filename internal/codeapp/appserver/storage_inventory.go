package appserver

import (
	"net/http"

	"github.com/floegence/redeven/internal/storagecontract"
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
	// IMPORTANT: One cancellable scan at a time bounds filesystem pressure.
	// Never return an arbitrary time/entry-limited prefix as storage statistics.
	if !g.storageScanMu.TryLock() {
		writeJSON(w, http.StatusTooManyRequests, apiResp{OK: false, Error: "Storage inspection is already running"})
		return
	}
	defer g.storageScanMu.Unlock()
	entries := storagecontract.Inventory(r.Context(), g.stateDir)
	if r.Context().Err() != nil {
		writeJSON(w, http.StatusRequestTimeout, apiResp{OK: false, Error: "Storage inspection canceled"})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"entries": entries}})
}
