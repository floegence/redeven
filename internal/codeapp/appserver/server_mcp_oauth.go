package appserver

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
)

func (g *Server) handleMCPOAuth(w http.ResponseWriter, r *http.Request, service *ai.Service, meta *session.Meta) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, apiResp{OK: false, Error: "method not allowed"})
		return
	}
	if meta.LocalHostAccess == "" {
		writeJSON(w, http.StatusForbidden, apiResp{OK: false, Error: "MCP sign-in is available only on this device.", ErrorCode: "mcp_local_only"})
		return
	}
	var input ai.MCPOAuthRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(&struct{}{}) != io.EOF {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid MCP sign-in request"})
		return
	}
	action := strings.TrimPrefix(r.URL.Path, "/_redeven_proxy/api/ai/mcp/oauth/")
	status, err := service.MCPOAuth(r.Context(), meta, action, input)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: status})
}
