package appserver

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/threadreadstate"
)

type aiThreadView struct {
	ai.ThreadView
	ReadStatus ai.FlowerThreadReadView `json:"read_status"`
}

type aiListThreadsView struct {
	Threads    []aiThreadView `json:"threads"`
	NextCursor string         `json:"next_cursor,omitempty"`
}

type aiThreadEnvelope struct {
	ClientRequestID string       `json:"client_request_id,omitempty"`
	Thread          aiThreadView `json:"thread"`
}

type aiFlowerThreadDetailEnvelope struct {
	ComputerEvidence *ai.FlowerComputerEvidence `json:"-"`
	Window           *ai.FlowerHistoryWindow    `json:"window,omitempty"`
	ClientRequestID  string                     `json:"client_request_id,omitempty"`
	Thread           aiThreadView               `json:"thread"`
	Current          flruntime.ThreadView       `json:"current"`
}

func (e aiFlowerThreadDetailEnvelope) MarshalJSON() ([]byte, error) {
	current, err := ai.MarshalFlowerWindowCurrent(e.Current, time.Now(), e.Window, e.ComputerEvidence)
	if err != nil {
		return nil, err
	}
	type wire aiFlowerThreadDetailEnvelope
	return json.Marshal(struct {
		wire
		Current json.RawMessage `json:"current"`
	}{wire(e), current})
}

func (g *Server) buildAIListThreadsView(
	ctx context.Context,
	meta *session.Meta,
	out *ai.ListThreadsResponse,
) (*aiListThreadsView, error) {
	if out == nil {
		return &aiListThreadsView{}, nil
	}
	records, err := g.flowerReadRecords(ctx, meta, out.Threads)
	if err != nil {
		return nil, err
	}
	view := &aiListThreadsView{
		Threads:    make([]aiThreadView, 0, len(out.Threads)),
		NextCursor: strings.TrimSpace(out.NextCursor),
	}
	for _, thread := range out.Threads {
		view.Threads = append(view.Threads, buildAIThreadView(thread, records[strings.TrimSpace(thread.ThreadID)]))
	}
	return view, nil
}

func (g *Server) buildAIThreadEnvelope(
	ctx context.Context,
	meta *session.Meta,
	thread *ai.ThreadView,
) (*aiThreadEnvelope, error) {
	if thread == nil {
		return nil, nil
	}
	records, err := g.flowerReadRecords(ctx, meta, []ai.ThreadView{*thread})
	if err != nil {
		return nil, err
	}
	view := buildAIThreadView(*thread, records[strings.TrimSpace(thread.ThreadID)])
	return &aiThreadEnvelope{Thread: view}, nil
}

func (g *Server) buildAIFlowerThreadDetailEnvelope(
	ctx context.Context,
	meta *session.Meta,
	detail *ai.FlowerThreadDetail,
) (*aiFlowerThreadDetailEnvelope, error) {
	if detail == nil {
		return nil, nil
	}
	records, err := g.flowerReadRecords(ctx, meta, []ai.ThreadView{detail.Thread})
	if err != nil {
		return nil, err
	}
	return &aiFlowerThreadDetailEnvelope{
		ComputerEvidence: detail.ComputerEvidence,
		Window:           detail.Window,
		Thread:           buildAIThreadView(detail.Thread, records[strings.TrimSpace(detail.Thread.ThreadID)]),
		Current:          detail.Current,
	}, nil
}

func (g *Server) flowerReadRecords(
	ctx context.Context,
	meta *session.Meta,
	threads []ai.ThreadView,
) (map[string]threadreadstate.Record, error) {
	if len(threads) == 0 {
		return map[string]threadreadstate.Record{}, nil
	}
	service := aiServiceFromContext(ctx)
	if g == nil || service == nil || service.ThreadReadState() == nil || meta == nil {
		return nil, ErrAIServiceUnavailable
	}
	return service.FlowerReadRecords(ctx, meta, threads)
}

func buildAIThreadView(thread ai.ThreadView, record threadreadstate.Record) aiThreadView {
	return aiThreadView{
		ThreadView: thread,
		ReadStatus: ai.FlowerReadStatus(thread.FlowerActivity.ActivityRevision, record.LastSeenActivityRevision),
	}
}
