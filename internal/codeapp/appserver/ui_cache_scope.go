package appserver

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/floegence/redeven/internal/session"
)

// uiCacheScope identifies presentation data only. It never grants request authority.
func uiCacheScope(meta *session.Meta) string {
	owner := meta.PersonalOwner()
	if strings.TrimSpace(owner.User) == "" || strings.TrimSpace(owner.Environment) == "" {
		return ""
	}
	identity, _ := json.Marshal([]string{"redeven-ui-cache-v2", owner.Environment, owner.Namespace, owner.User})
	digest := sha256.Sum256(identity)
	return hex.EncodeToString(digest[:])
}

func (g *Server) handleUICacheScope(w http.ResponseWriter, r *http.Request) {
	meta, ok := g.requirePermission(w, r, requiredPermissionRead)
	if !ok {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	scope := uiCacheScope(meta)
	if scope == "" {
		writeJSON(w, http.StatusUnauthorized, apiResp{OK: false, Error: "cache identity unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: map[string]string{"scope_id": scope}})
}
