package appserver

import (
	"errors"
	"net/http"
	"strings"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/cachecleanup"
	"github.com/floegence/redeven/internal/storagecontract"
)

type storageTask struct {
	storagecontract.Entry
	TessivenCanvasID string `json:"tessiven_canvas_id,omitempty"`
	CanClean         bool   `json:"can_clean"`
	Title            string `json:"title"`
	Available        bool   `json:"available"`
}

func (g *Server) handleStorageTasks(w http.ResponseWriter, r *http.Request, service *ai.Service) {
	w.Header().Set("Cache-Control", "no-store")
	meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
	if !ok {
		return
	}
	page, err := storagecontract.TaskFilesPage(r.Context(), g.stateDir, r.URL.Query().Get("cursor"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "storage_tasks_unavailable"})
		return
	}
	entries := make([]storageTask, 0, len(page.Entries))
	for _, entry := range page.Entries {
		info, err := service.StorageThreadInfo(r.Context(), meta, entry.ID)
		entries = append(entries, storageTask{Entry: entry, TessivenCanvasID: info.TessivenCanvasID, Title: info.Title, CanClean: info.CanClean, Available: err == nil})
	}
	if r.Context().Err() != nil {
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: struct {
		Entries    []storageTask `json:"entries"`
		NextCursor string        `json:"next_cursor"`
	}{entries, page.NextCursor}})
}

type storageCache struct {
	ID    string `json:"id"`
	Owner string `json:"owner"`
	Name  string `json:"name"`
	State string `json:"state"`
	Bytes int64  `json:"bytes"`
	Files int64  `json:"files"`
}

func (g *Server) handleStorageCaches(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	meta, ok := g.requirePermission(w, r, requiredPermissionAdmin)
	if !ok {
		return
	}
	if !meta.CanRead || r.Method != http.MethodGet && (!meta.CanWrite || !meta.CanExecute) {
		writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "permission denied"})
		return
	}
	g.sourceIconsOnce.Do(func() { g.sourceIcons = newFlowerIconCache(g.stateDir) })
	if r.Method == http.MethodGet {
		result, err := g.sourceIcons.cacheContents(r.Context(), false)
		icon := storageCache{ID: "source-icons", Owner: "cache", State: "ready", Bytes: result.Bytes, Files: result.Files}
		if err != nil {
			icon.State, icon.Bytes, icon.Files = "unavailable", 0, 0
		}
		entries := []storageCache{icon}
		if g.browserRuntime != nil {
			caches, err := g.browserRuntime.BrowserCaches(r.Context(), meta)
			if err != nil {
				entries = append(entries, storageCache{ID: "browser", Owner: "computer", State: "unavailable"})
			} else {
				for _, item := range caches {
					entries = append(entries, storageCache{ID: "browser:" + item.ID, Owner: "computer", Name: item.Name, State: item.State, Bytes: item.Bytes, Files: item.Files})
				}
			}
		} else {
			entries = append(entries, storageCache{ID: "browser", Owner: "computer", State: "unavailable"})
		}
		if r.Context().Err() != nil {
			return
		}
		writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]any{"entries": entries}})
		return
	}
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var input struct {
		ID string `json:"id"`
	}
	if !decodeBrowserRequest(w, r, 1024, &input) {
		return
	}
	var result cachecleanup.Result
	var err error
	switch {
	case input.ID == "source-icons":
		result, err = g.sourceIcons.cacheContents(r.Context(), true)
	case strings.HasPrefix(input.ID, "browser:") && g.browserRuntime != nil:
		result, err = g.browserRuntime.ClearBrowserCache(r.Context(), meta, strings.TrimPrefix(input.ID, "browser:"))
	default:
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "unknown cache"})
		return
	}
	// Partial removals also invalidate statistics. No uncertain request replays.
	g.storageMu.Lock()
	if g.storageInspector != nil {
		g.storageInspector.Invalidate()
	}
	g.storageMu.Unlock()
	status := "success"
	if err != nil {
		status = "failed"
	}
	g.appendAudit(meta, "storage_cache_clear", status, map[string]any{"cache_id": input.ID, "removed_files": result.Files, "removed_bytes": result.Bytes}, nil)
	if err != nil {
		code := "STORAGE_CLEANUP_FAILED"
		if ai.IsManagedBrowserInUse(err) || errors.Is(err, errSourceIconsBusy) {
			code = "STORAGE_CACHE_IN_USE"
		}
		writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "cache cleanup did not complete", ErrorCode: code, Data: result})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: result})
}
