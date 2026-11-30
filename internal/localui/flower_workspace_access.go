package localui

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/floegence/redeven/internal/config"
)

func (s *runtimeControlServer) handleFlowerWorkspaceAccess(w http.ResponseWriter, r *http.Request) {
	if !s.require(w, r) {
		return
	}
	if r.Header.Get("Origin") != "" {
		writeRuntimeControlError(w, http.StatusForbidden, "RUNTIME_CONTROL_FORBIDDEN", "Workspace access requires trusted Runtime management.")
		return
	}
	var access config.FlowerWorkspaceAccess
	var err error
	switch r.Method {
	case http.MethodGet:
		access, err = s.agent.FlowerWorkspaceAccess()
	case http.MethodPost:
		var request config.FlowerAccessUpdate
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&request) != nil || decoder.Decode(new(any)) != io.EOF || request.ExpectedVersion == "" || request.Mode == "" {
			err = config.ErrFlowerAccessInvalid
		} else {
			access, err = s.agent.UpdateFlowerWorkspaceAccess(request)
		}
	default:
		writeRuntimeControlError(w, http.StatusMethodNotAllowed, "METHOD_NOT_ALLOWED", "Method not allowed.")
		return
	}
	switch {
	case err == nil:
		writeRuntimeControlJSON(w, http.StatusOK, runtimeControlEnvelope{OK: true, Data: access})
	case errors.Is(err, config.ErrFlowerAccessInvalid):
		writeRuntimeControlError(w, http.StatusBadRequest, "INVALID_REQUEST", "Invalid workspace access selection.")
	case errors.Is(err, config.ErrFlowerAccessConflict), errors.Is(err, config.ErrFlowerBindingUnavailable):
		writeRuntimeControlError(w, http.StatusConflict, "FLOWER_ACCESS_CHANGED", "Review the current Cloud binding and workspace access.")
	default:
		writeRuntimeControlError(w, http.StatusServiceUnavailable, "FLOWER_ACCESS_UNAVAILABLE", "Refresh to check the current workspace access.")
	}
}
