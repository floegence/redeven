package appserver

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/diagnostics"
	"github.com/floegence/redeven/internal/session"
)

func TestFlowerNodeReadOwnsRouteAndClassifiesStaleCursors(t *testing.T) {
	const valid = `{"parent":{"kind":"","id":""},"limit":1,"direction":"before"}`
	for _, entry := range []struct {
		body   string
		status int
		code   string
	}{
		{valid, http.StatusConflict, "flower_reading_cursor_invalid"},
		{`{"thread_id":"foreign"}`, http.StatusBadRequest, "flower_reading_invalid_request"},
		{valid + ` {}`, http.StatusBadRequest, "flower_reading_invalid_request"},
		{`null`, http.StatusBadRequest, "flower_reading_invalid_request"},
		{strings.Repeat(" ", 8192) + valid, http.StatusBadRequest, "flower_reading_invalid_request"},
	} {
		request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(entry.body))
		response := httptest.NewRecorder()
		var calls int
		serveFlowerNodeRead(response, request, nil, "authorized", func(_ context.Context, _ *session.Meta, id string, input ai.FlowerNodePageInput) (bool, error) {
			calls++
			if id != "authorized" || input.Limit != 1 {
				t.Fatal("invalid request reached reader")
			}
			return false, threadquery.ErrCursorInvalid
		})
		var envelope apiResp
		if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil || response.Code != entry.status || envelope.ErrorCode != entry.code || envelope.OK || (calls == 1) != (entry.body == valid) {
			t.Errorf("status=%d error=%s calls=%d err=%v", response.Code, envelope.ErrorCode, calls, err)
		}
	}
}

func TestFlowerNodeReadIdentifiesFailureInDiagnostics(t *testing.T) {
	for _, test := range []struct {
		body string
		err  error
		code string
	}{
		{"{}", nil, ""},
		{"{", nil, "flower_reading_invalid_request"},
		{"{}", context.Canceled, "flower_reading_cancelled"},
		{"{}", context.DeadlineExceeded, "flower_reading_deadline_exceeded"},
		{"{}", threadquery.ErrInvalidQuery, "flower_reading_invalid_query"},
	} {
		request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(test.body))
		writer := diagnostics.NewStatusWriter(httptest.NewRecorder())
		serveFlowerNodeRead(writer, request, nil, "authorized", func(context.Context, *session.Meta, string, ai.FlowerNodePageInput) (bool, error) {
			return test.err == nil, test.err
		})
		if writer.ErrorCode != test.code {
			t.Errorf("got diagnostic %q, want %q", writer.ErrorCode, test.code)
		}
	}
}

func TestFlowerBodyReadDiagnostics(t *testing.T) {
	const body = `{"item_id":"private-item","reading":{"parent":{"kind":"process","id":"private-turn"},"generation":1,"revision":3},"through_bytes":6000,"offset_bytes":42}`
	for _, tc := range []struct {
		err     error
		retired bool
		status  int
		code    string
	}{
		{nil, false, 200, ""},
		{nil, true, 200, ""},
		{threadquery.ErrInvalidQuery, false, 400, "flower_reading_invalid_query"},
		{threadquery.ErrRecordUnavailable, false, 404, "flower_reading_node_unavailable"},
		{threadquery.ErrCursorInvalid, false, 409, "flower_reading_cursor_invalid"},
	} {
		writer := diagnostics.NewStatusWriter(httptest.NewRecorder())
		request := httptest.NewRequest(http.MethodPost, "/history-body", strings.NewReader(body))
		serveFlowerBodyRead(writer, request, nil, "authorized", func(context.Context, *session.Meta, string, ai.FlowerHistoryBodyRequest) (ai.FlowerHistoryBodyChunk, error) {
			return ai.FlowerHistoryBodyChunk{SourceChanged: tc.retired}, tc.err
		})
		var want map[string]int64
		if tc.err != nil || tc.retired {
			want = map[string]int64{"offset_bytes": 42, "through_bytes": 6000, "process": 1, "generation": 1, "revision": 3}
			if tc.retired {
				want["source_changed"] = 1
			}
		}
		if writer.StatusCode() != tc.status || writer.ErrorCode != tc.code || !reflect.DeepEqual(writer.ReadMetrics, want) {
			t.Errorf("unexpected diagnostic %d %q %+v", writer.StatusCode(), writer.ErrorCode, writer.ReadMetrics)
		}
	}
}
