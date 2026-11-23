package appserver

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
	"github.com/floegence/redeven/internal/terminal"
)

func (g *Server) handleTerminalColorsAPI(w http.ResponseWriter, r *http.Request) bool {
	if r.URL.Path != "/_redeven_proxy/api/terminal/colors" {
		return false
	}
	meta, ok := g.requirePermission(w, r, requiredPermissionRead)
	if !ok {
		return true
	}
	if r.Method != http.MethodPost {
		writeJSON(w, 405, apiResp{Error: "method not allowed"})
		return true
	}
	manager, ok := g.term.(interface {
		UpdateTerminalColors(*session.Meta, string, string, uint64, uint64, string, string) error
	})
	if !ok {
		writeJSON(w, 501, apiResp{Error: "terminal colors unavailable"})
		return true
	}
	var body struct {
		SessionID    string `json:"session_id"`
		ConnectionID string `json:"connection_id"`
		Generation   uint64 `json:"transport_generation"`
		Epoch        uint64 `json:"controller_epoch"`
		Foreground   string `json:"foreground"`
		Background   string `json:"background"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&body) != nil || decoder.Decode(&struct{}{}) != io.EOF || body.SessionID == "" || body.ConnectionID == "" || body.Generation == 0 || body.Epoch == 0 {
		writeJSON(w, 400, apiResp{Error: "invalid terminal color update"})
		return true
	}
	if err := manager.UpdateTerminalColors(meta, body.SessionID, body.ConnectionID, body.Generation, body.Epoch, body.Foreground, body.Background); err != nil {
		status := 500
		var rpc *sessionrpc.Error
		if errors.As(err, &rpc) {
			status = int(rpc.Code)
		} else if errors.Is(err, terminal.ErrSessionNotFound) {
			status = 404
		}
		writeJSON(w, status, apiResp{Error: "terminal color update rejected"})
		return true
	}
	writeJSON(w, 200, apiResp{OK: true})
	return true
}
