package appserver

import (
	"encoding/json"
	"io"
	"net/http"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/sandbox"
)

func handleSandboxNetwork(w http.ResponseWriter, r *http.Request, service *ai.Service) error {
	w.Header().Set("Cache-Control", "no-store")
	var data any
	var err error
	switch r.Method {
	case http.MethodGet:
		data, err = service.SandboxNetwork()
	case http.MethodPut, http.MethodPost:
		var change sandbox.NetworkChange
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&change) != nil || decoder.Decode(&struct{}{}) != io.EOF {
			err = sandbox.InvalidConfig
		} else if r.Method == http.MethodPut {
			data, err = service.SaveSandboxNetwork(r.Context(), change)
		} else {
			data, err = service.TestSandboxNetwork(r.Context(), change)
		}
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
		return nil
	}
	if err != nil {
		status := http.StatusBadRequest
		if err == sandbox.Changed {
			status = http.StatusConflict
		}
		if err == sandbox.Unavailable {
			status = http.StatusServiceUnavailable
		}
		writeJSON(w, status, apiResp{OK: false, Error: err.Error(), ErrorCode: err.Error()})
		return err
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: data})
	return nil
}
