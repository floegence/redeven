package appserver

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/diagnostics"
	"github.com/floegence/redeven/internal/session"
)

func writeFlowerReadingError(w http.ResponseWriter, status int, code string, message string) {
	if writer, ok := w.(*diagnostics.StatusWriter); ok {
		writer.ErrorCode = code
	}
	writeJSON(w, status, apiResp{Error: message, ErrorCode: code})
}

func serveFlowerNodeRead[Input, Result any](w http.ResponseWriter, r *http.Request, meta *session.Meta, id string, read func(context.Context, *session.Meta, string, Input) (Result, error)) {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10))
	decoder.DisallowUnknownFields()
	var input *Input
	if err := decoder.Decode(&input); err != nil || input == nil || decoder.Decode(new(any)) != io.EOF {
		writeFlowerReadingError(w, http.StatusBadRequest, "flower_reading_invalid_request", "invalid reading request")
		return
	}
	value, err := read(r.Context(), meta, id, *input)
	if err != nil {
		status := aiThreadActionHTTPStatus(err)
		code := "flower_reading_failed"
		switch {
		case errors.Is(err, threadquery.ErrCursorInvalid):
			status, code = http.StatusConflict, "flower_reading_cursor_invalid"
		case errors.Is(err, threadquery.ErrRecordUnavailable):
			status, code = http.StatusNotFound, "flower_reading_node_unavailable"
		case errors.Is(err, context.Canceled):
			code = "flower_reading_cancelled"
		case errors.Is(err, context.DeadlineExceeded):
			code = "flower_reading_deadline_exceeded"
		case errors.Is(err, threadquery.ErrInvalidQuery):
			code = "flower_reading_invalid_query"
		}
		writeFlowerReadingError(w, status, code, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, apiResp{OK: true, Data: value})
}

func serveFlowerBodyRead(w http.ResponseWriter, r *http.Request, meta *session.Meta, id string, read func(context.Context, *session.Meta, string, ai.FlowerHistoryBodyRequest) (ai.FlowerHistoryBodyChunk, error)) {
	serveFlowerNodeRead(w, r, meta, id, func(ctx context.Context, meta *session.Meta, id string, body ai.FlowerHistoryBodyRequest) (ai.FlowerHistoryBodyChunk, error) {
		if body.ItemID == "" {
			return ai.FlowerHistoryBodyChunk{}, threadquery.ErrInvalidQuery
		}
		chunk, err := read(ctx, meta, id, body)
		if writer, enabled := w.(*diagnostics.StatusWriter); enabled && (err != nil || chunk.SourceChanged) {
			// Never record locators, message text, or the request payload.
			metrics := map[string]int64{"offset_bytes": int64(body.OffsetBytes), "through_bytes": int64(body.ThroughBytes)}
			if pin := body.Reading; pin != nil {
				metrics["generation"], metrics["revision"] = pin.Generation, pin.Revision
				if pin.Parent.Kind == flruntime.ThreadReadingProcess {
					metrics["process"] = 1
				}
			}
			if chunk.SourceChanged {
				metrics["source_changed"] = 1
			}
			writer.ReadMetrics = metrics
		}
		return chunk, err
	})
}
