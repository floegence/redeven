package appserver

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/ai/agentplugins"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

func (g *Server) handleExtensionOperation(w http.ResponseWriter, r *http.Request, svc *ai.Service, meta *session.Meta, verb string) {
	route, local := localUIRouteFromRequest(r)
	if meta == nil || meta.FloeApp != localFloeAppAgent || (local && (route.kind != localUIRouteEnv || route.pluginChannelID != "" || meta.ChannelID != LocalUIChannelID)) {
		writeJSON(w, http.StatusForbidden, apiResp{Error: "extension_entry_denied"})
		return
	}
	cfg, err := config.Load(g.configPath)
	if err != nil || cfg.LocalEnvironmentPublicID == "" {
		writeJSON(w, http.StatusServiceUnavailable, apiResp{Error: "extension_target_unavailable"})
		return
	}
	target, current := cfg.SessionRuntimeID(meta)
	if !current || (local && !meta.LocalAppSession) {
		writeJSON(w, http.StatusForbidden, apiResp{Error: "extension_entry_denied"})
		return
	}
	if r.Header.Get("X-Redeven-Extension-Target") == "" || r.Header.Get("X-Redeven-Extension-Target") != target {
		writeJSON(w, http.StatusConflict, apiResp{Error: "extension_target_mismatch"})
		return
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 96<<10))
	d.UseNumber()
	var args map[string]any
	if d.Decode(&args) != nil || d.Decode(new(any)) != io.EOF {
		writeJSON(w, http.StatusBadRequest, apiResp{Error: "invalid_extension_input"})
		return
	}
	tool := "extension_" + verb
	out, e := svc.ExtensionOperation(r.Context(), meta, tool, args)
	if e != nil {
		status := http.StatusBadRequest
		if errors.Is(e, agentplugins.ErrConflict) || errors.Is(e, agentplugins.ErrBusy) {
			status = http.StatusConflict
		}
		if e.Error() == "management_permission_required" || e.Error() == "process_permission_required" {
			status = http.StatusForbidden
		}
		g.appendAudit(meta, tool, "failure", nil, errors.New("extension operation failed"))
		writeJSON(w, status, apiResp{Error: e.Error()})
		return
	}
	out["target"] = target
	g.appendAudit(meta, tool, "success", map[string]any{"action": out["action"], "target": target}, nil)
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: out})
}
