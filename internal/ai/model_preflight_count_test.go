package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestResponsesPreflightUsesFrozenInput(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Method != "POST" || r.URL.Path != "/v1/responses/input_tokens" {
			t.Errorf("unexpected dispatch: %s %s", r.Method, r.URL.Path)
		}
		var fields map[string]json.RawMessage
		if err := json.NewDecoder(r.Body).Decode(&fields); err != nil {
			t.Error(err)
		}
		for _, k := range []string{"model", "instructions", "input", "tools", "reasoning", "text"} {
			if fields[k] == nil {
				t.Errorf("missing %s", k)
			}
		}
		if len(fields) != 6 {
			t.Errorf("wrong count fields: %v", fields)
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"object":"response.input_tokens","input_tokens":289000}`)
	}))
	defer server.Close()
	g, err := newProviderAdapter("openai", server.URL+"/v1", "synthetic", nil)
	if err != nil {
		t.Fatal(err)
	}
	p := g.(*openAIProvider)
	const body = `{"model":"gpt-4o","instructions":"frozen","input":[{"role":"user","content":"history"}],"tools":[{"type":"function","name":"lookup"}],"reasoning":{"effort":"high"},"text":{"format":{"type":"text"}},"max_output_tokens":128,"stream":true}`
	wire := &preparedModelWire{payload: []byte(body), fingerprint: "frozen", countInput: p.countResponsesInput}
	prepared := &preparedFloretModelRequest{transport: wire}
	n, ok := prepared.CountPreparedInput(t.Context())
	if !ok || n != 289000 || calls.Load() != 1 {
		t.Fatalf("count=%d ok=%v calls=%d", n, ok, calls.Load())
	}
	for _, raw := range []string{`{"model":"m","input":[],"previous_response_id":"hidden"}`, `{"model":"m","input":[],"unknown_context":true}`, `{"model":"m","input":[],"truncation":"auto"}`} {
		if _, ok := p.countResponsesInput(t.Context(), []byte(raw)); ok {
			t.Fatalf("incomplete input qualified: %s", raw)
		}
	}
	if err := wire.Close(); err != nil {
		t.Fatal(err)
	}
	if _, ok := prepared.CountPreparedInput(t.Context()); ok || calls.Load() != 1 {
		t.Fatal("unqualified count reached provider")
	}
}

func TestResponsesPreflightRejectsMissingEvidence(t *testing.T) {
	for _, body := range []string{`{"object":"response.input_tokens"}`, `{"object":"response","input_tokens":10}`, `{"object":"response.input_tokens","input_tokens":-1}`} {
		t.Run(body, func(t *testing.T) {
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				fmt.Fprint(w, body)
			}))
			defer s.Close()
			g, err := newProviderAdapter("openai", s.URL+"/v1", "test", nil)
			if err != nil {
				t.Fatal(err)
			}
			if _, ok := g.(*openAIProvider).countResponsesInput(t.Context(), []byte(`{"model":"m","input":[]}`)); ok {
				t.Fatal("accepted invalid count")
			}
		})
	}
}

func TestResponsesPreflightMatchesGenerationWire(t *testing.T) {
	counted, generated := make(chan map[string]json.RawMessage, 1), make(chan map[string]json.RawMessage, 1)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		var body map[string]json.RawMessage
		if err = json.Unmarshal(raw, &body); err != nil {
			t.Error(err)
		}
		switch r.URL.Path {
		case "/v1/responses/input_tokens":
			counted <- body
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, `{"object":"response.input_tokens","input_tokens":289000}`)
		case "/v1/responses":
			generated <- body
			writeOpenAIResponsesSSE(w, r, "gpt-4o", "resp_preflight", "ok")
		default:
			t.Errorf("unexpected path %s", r.URL.Path)
			http.NotFound(w, r)
		}
	}))
	defer s.Close()
	g, err := newProviderAdapter("openai", s.URL+"/v1", "test", nil)
	if err != nil {
		t.Fatal(err)
	}
	p := g.(*openAIProvider)
	req := ModelGatewayRequest{Model: "gpt-4o", Protocol: "openai-responses", Messages: []Message{{Role: "system", Content: []ContentPart{{Type: "text", Text: "test rules"}}}, {Role: "user", Content: []ContentPart{{Type: "text", Text: "old and new history"}}}}, Tools: []ToolDef{{Name: "lookup", InputSchema: json.RawMessage(`{"type":"object","properties":{}}`)}}}
	for _, official := range []bool{false, true} {
		p.officialOpenAI = official
		turn, err := p.prepareTurn(t.Context(), req)
		if err != nil {
			t.Fatal(err)
		}
		defer turn.Close()
		prepared := &preparedFloretModelRequest{transport: turn}
		n, ok := prepared.CountPreparedInput(t.Context())
		if !official {
			if ok || len(counted) != 0 {
				t.Fatal("unqualified endpoint counted")
			}
			continue
		}
		if !ok || n != 289000 {
			t.Fatalf("count=%d ok=%v", n, ok)
		}
		if _, err = turn.StreamTurn(t.Context(), nil); err != nil {
			t.Fatal(err)
		}
		c, b := <-counted, <-generated
		for _, key := range []string{"instructions", "model", "input", "tools"} {
			if c[key] == nil || !bytes.Equal(c[key], b[key]) {
				t.Fatalf("count and generation differ at %s", key)
			}
		}
	}
}

func TestDesktopPreparedCountDoesNotConsumeHandle(t *testing.T) {
	wire := &preparedModelWire{fingerprint: "frozen", countInput: func(context.Context, []byte) (int64, bool) { return 291000, true }}
	store := newDesktopModelSourcePreparedStore()
	record, err := store.add(&desktopModelSourcePreparedEntry{turn: wire})
	if err != nil || !record.CanCountInput {
		t.Fatalf("prepare: %+v %v", record, err)
	}
	op, _ := json.Marshal(desktopModelSourcePreparedOperation{Handle: record.Handle})
	e := &desktopModelSourceExecutor{}
	frame := DesktopModelSourceRPCFrame{Method: "ai.turn.prepared.count", Params: op}
	r, err := e.handlePrepared(t.Context(), frame, nil, store)
	if err != nil {
		t.Fatal(err)
	}
	c := r.(desktopPreparedCount)
	if c.Tokens == nil || *c.Tokens != 291000 || c.Fingerprint != record.Fingerprint || wire.consumed {
		t.Fatalf("count=%+v consumed=%v", c, wire.consumed)
	}
	frame.Method = "ai.turn.prepared.release"
	if _, err = e.handlePrepared(t.Context(), frame, nil, store); err != nil {
		t.Fatal(err)
	}
	frame.Method = "ai.turn.prepared.count"
	if _, err = e.handlePrepared(t.Context(), frame, nil, store); err == nil {
		t.Fatal("released handle counted")
	}
}
