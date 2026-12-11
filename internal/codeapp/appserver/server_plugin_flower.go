package appserver

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

func (g *Server) handlePluginFlowerSelection(w http.ResponseWriter, r *http.Request, service *ai.Service, meta *session.Meta) {
	var result any
	var err error
	switch r.Method {
	case http.MethodGet:
		q := r.URL.Query()
		if q.Has("installation") || len(q["app_instance_id"]) != 1 {
			writeJSON(w, http.StatusBadRequest, apiResp{Error: "expected one app_instance_id"})
			return
		}
		result, err = service.PluginSelectionCandidates(r.Context(), meta, ai.PluginFlowerConfigurationScope{Installation: q.Get("app_instance_id"), BindingID: q.Get("binding_id")}, q.Get("query"), q.Get("cursor"))
	case http.MethodPut, http.MethodDelete:
		var review ai.PluginSelectionReview
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		d.DisallowUnknownFields()
		if d.Decode(&review) != nil || d.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, 400, apiResp{Error: "invalid selection"})
			return
		}
		err = service.ReviewPluginSelection(r.Context(), meta, review, r.Method == http.MethodDelete)
		result = map[string]bool{"reviewed": err == nil}
	default:
		writeJSON(w, 405, apiResp{Error: "method not allowed"})
		return
	}
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, pluginflower.ErrUnavailable) {
			status = http.StatusNotFound
		}
		if errors.Is(err, pluginflower.ErrConflict) {
			status = http.StatusConflict
		}
		writeJSON(w, status, apiResp{Error: err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: result})
}

func (g *Server) handlePluginFlowerComputer(w http.ResponseWriter, r *http.Request, service *ai.Service, meta *session.Meta) {
	if r.Method != http.MethodPost {
		writeJSON(w, 405, apiResp{OK: false, Error: "method not allowed"})
		return
	}
	var input ai.PluginFlowerComputerRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(&struct{}{}) != io.EOF {
		writeJSON(w, 400, apiResp{OK: false, Error: "invalid computer configuration"})
		return
	}
	result, err := service.ConfigurePluginFlowerComputer(r.Context(), meta, input)
	if err != nil {
		writeJSON(w, 400, apiResp{OK: false, Error: err.Error()})
		return
	}
	writeJSON(w, 200, apiResp{OK: true, Data: result})
}

func (g *Server) handlePluginFlowerApproval(w http.ResponseWriter, r *http.Request, service *ai.Service, meta *session.Meta) {
	decode := func(out any) bool {
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
		d.DisallowUnknownFields()
		return d.Decode(out) == nil && d.Decode(&struct{}{}) == io.EOF
	}
	var result any
	var err error
	switch r.Method {
	case http.MethodPost:
		var input ai.PluginFlowerApprovalRequest
		if !decode(&input) {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid Flower approval selection"})
			return
		}
		result, err = service.PreparePluginFlowerApproval(r.Context(), meta, input)
	case http.MethodPut:
		var input ai.PluginFlowerApprovalDecision
		if !decode(&input) {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid Flower approval review"})
			return
		}
		err = service.AuthorizePluginFlowerApproval(r.Context(), meta, input)
		if err == nil {
			result = map[string]bool{"reviewed": true}
		}
	default:
		writeJSON(w, http.StatusMethodNotAllowed, apiResp{OK: false, Error: "method not allowed"})
		return
	}
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, pluginflower.ErrConflict) {
			status = http.StatusConflict
		}
		if errors.Is(err, pluginflower.ErrUnavailable) {
			status = http.StatusNotFound
		}
		writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: result})
}

func (g *Server) handlePluginFlowerConfiguration(w http.ResponseWriter, r *http.Request, service *ai.Service, meta *session.Meta) {
	var result any
	var err error
	switch r.Method {
	case http.MethodPost:
		var input ai.PluginFlowerMCPConfigurationRequest
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&input) != nil || decoder.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid Flower MCP catalog request"})
			return
		}
		result, err = service.ReadPluginFlowerMCPConfiguration(r.Context(), meta, input)
	case http.MethodGet:
		query := r.URL.Query()
		if query.Has("installation") || len(query["app_instance_id"]) != 1 {
			writeJSON(w, http.StatusBadRequest, apiResp{Error: "expected one app_instance_id"})
			return
		}
		result, err = service.GetPluginFlowerConfiguration(r.Context(), meta, ai.PluginFlowerConfigurationScope{Installation: query.Get("app_instance_id"), BindingID: query.Get("binding_id"), ConversationID: query.Get("conversation_id")})
	case http.MethodPut:
		var patch ai.PluginFlowerConfigurationPatch
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&patch) != nil || decoder.Decode(&struct{}{}) != io.EOF {
			writeJSON(w, http.StatusBadRequest, apiResp{OK: false, Error: "invalid Flower configuration"})
			return
		}
		result, err = service.UpdatePluginFlowerConfiguration(r.Context(), meta, patch)
		if err != nil {
			g.appendAudit(meta, "plugin_flower_configure", "failure", map[string]any{"binding_id": patch.BindingID, "area": patch.Area}, err)
		} else {
			g.appendAudit(meta, "plugin_flower_configure", "success", map[string]any{"binding_id": patch.BindingID, "area": patch.Area}, nil)
		}
	default:
		writeJSON(w, http.StatusMethodNotAllowed, apiResp{OK: false, Error: "method not allowed"})
		return
	}
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, pluginflower.ErrConflict) {
			status = http.StatusConflict
		}
		if errors.Is(err, pluginflower.ErrUnavailable) {
			status = http.StatusNotFound
		}
		writeJSON(w, status, apiResp{OK: false, Error: err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: result})
}
