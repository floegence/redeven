package appserver

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/ai"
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
		{`{"thread_id":"foreign"}`, http.StatusBadRequest, ""},
		{valid + ` {}`, http.StatusBadRequest, ""},
		{`null`, http.StatusBadRequest, ""},
		{strings.Repeat(" ", 8192) + valid, http.StatusBadRequest, ""},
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
		if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil || response.Code != entry.status || envelope.ErrorCode != entry.code || envelope.OK || (calls == 1) != (entry.code != "") {
			t.Errorf("status=%d error=%s calls=%d err=%v", response.Code, envelope.ErrorCode, calls, err)
		}
	}
}
