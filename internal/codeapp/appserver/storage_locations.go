package appserver

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/storagecontract"
)

func (g *Server) handleStorageLocations(w http.ResponseWriter, r *http.Request, acquire func() *ai.Service) {
	w.Header().Set("Cache-Control", "no-store")
	meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
	if !ok {
		return
	}
	source, cursor := r.URL.Query().Get("source"), r.URL.Query().Get("cursor")
	if len(cursor) > 4096 {
		writeJSON(w, 400, apiResp{OK: false, Error: "Invalid cursor"})
		return
	}
	page := storagecontract.BindingPage{Entries: []storagecontract.Binding{}}
	var err error
	switch source {
	case "workflows", "publications", "runs":
		if g.automation == nil {
			writeJSON(w, 503, apiResp{OK: false, Error: "Automation unavailable"})
			return
		}
		owner, ownerErr := automation.OwnerFromSession(meta)
		if ownerErr != nil {
			writeJSON(w, 403, apiResp{OK: false, Error: "Access denied"})
			return
		}
		page, err = g.automation.StorageLocations(r.Context(), owner, source, cursor, g.stateDir)
	case "services":
		owner, ok := g.managed.(interface {
			StorageLocations(context.Context, string, string) (storagecontract.BindingPage, error)
		})
		if !ok {
			writeJSON(w, 503, apiResp{OK: false, Error: "Service storage unavailable"})
			return
		}
		page, err = owner.StorageLocations(r.Context(), cursor, g.stateDir)
	case "mcp", "skills":
		service := acquire()
		if !g.requireAIService(w, service) {
			return
		}
		if source == "mcp" {
			page, err = service.MCPStorageLocations(cursor, g.stateDir)
		} else {
			page, err = service.SkillStorageLocations(cursor, g.stateDir)
		}
	case "browser":
		if g.browserRuntime == nil {
			writeJSON(w, 503, apiResp{OK: false, Error: "Browser storage unavailable"})
			return
		}
		page, err = g.browserRuntime.ExtensionStorageLocations(r.Context(), cursor)
	case "installation":
		var executable string
		executable, err = os.Executable()
		if err == nil {
			values := []storagecontract.Binding{{ID: "runtime", Owner: "installations", Path: filepath.Dir(executable), Role: "installation", Backup: "optional"}}
			// The executable may be an activated symlink; report both observed locations.
			if real, resolveErr := filepath.EvalSymlinks(executable); resolveErr == nil && filepath.Dir(real) != filepath.Dir(executable) {
				values = append(values, storagecontract.Binding{ID: "runtime_target", Owner: "installations", Path: filepath.Dir(real), Role: "installation", Backup: "optional"})
			}
			page = storagecontract.PageBindings(values, cursor, 50)
		}
	default:
		writeJSON(w, 400, apiResp{OK: false, Error: "Unknown storage owner"})
		return
	}
	if err != nil {
		writeJSON(w, 503, apiResp{OK: false, Error: "Storage locations unavailable"})
		return
	}
	if r.Context().Err() != nil {
		return
	}
	// Never return arbitrary client paths, credentials or record contents.
	for _, value := range page.Entries {
		if strings.ContainsRune(value.Path, 0) {
			writeJSON(w, 503, apiResp{OK: false, Error: "Invalid stored location"})
			return
		}
	}
	writeJSON(w, 200, apiResp{OK: true, Data: page})
}
