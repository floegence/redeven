package appserver

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/session"
)

func serveFlowerNodeRead[Input, Result any](w http.ResponseWriter, r *http.Request, meta *session.Meta, id string, read func(context.Context, *session.Meta, string, Input) (Result, error)) {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10))
	decoder.DisallowUnknownFields()
	var input *Input
	if err := decoder.Decode(&input); err != nil || input == nil || decoder.Decode(new(any)) != io.EOF {
		writeJSON(w, http.StatusBadRequest, apiResp{Error: "invalid reading request"})
		return
	}
	value, err := read(r.Context(), meta, id, *input)
	if err != nil {
		status := aiThreadActionHTTPStatus(err)
		result := apiResp{Error: err.Error()}
		switch {
		case errors.Is(err, threadquery.ErrCursorInvalid):
			status, result.ErrorCode = http.StatusConflict, "flower_reading_cursor_invalid"
		case errors.Is(err, threadquery.ErrRecordUnavailable):
			status, result.ErrorCode = http.StatusNotFound, "flower_reading_node_unavailable"
		}
		writeJSON(w, status, result)
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: value})
}
