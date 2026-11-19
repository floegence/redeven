package agent

import (
	"context"
	"errors"
	"log/slog"
	"maps"
	"sync"
	"time"

	flowersec "github.com/floegence/flowersec/flowersec-go/v5"
)

type localStreamDiagnostics struct {
	mu       sync.Mutex
	log      *slog.Logger
	channel  string
	failures map[string]int
	opened   map[string]int
	returned map[string]int
	active   int
	timer    *time.Timer
	closed   bool
}

func (d *localStreamDiagnostics) failure(stage string, err error) {
	if d.log == nil || err == nil {
		return
	}
	code := "unspecified"
	var sessionErr *flowersec.SessionError
	switch {
	case errors.As(err, &sessionErr):
		code = string(sessionErr.Code())
	case errors.Is(err, context.Canceled):
		code = "canceled"
	case errors.Is(err, context.DeadlineExceeded):
		code = "timeout"
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.closed {
		return
	}
	if d.failures == nil {
		d.failures = make(map[string]int)
	}
	d.failures[stage+":"+code]++
	if d.timer == nil {
		d.timer = time.AfterFunc(time.Minute, func() { d.flush(false) })
	}
}

func (d *localStreamDiagnostics) observe(kind string, handler flowersec.StreamHandler) flowersec.StreamHandler {
	return func(ctx context.Context, incoming flowersec.IncomingStream) error {
		d.mu.Lock()
		if d.opened == nil {
			d.opened = make(map[string]int)
			d.returned = make(map[string]int)
		}
		d.opened[kind]++
		d.active++
		d.mu.Unlock()
		defer func() { d.mu.Lock(); d.active--; d.mu.Unlock() }()
		err := handler(ctx, incoming)
		if err != nil {
			d.failure(kind, err)
		} else {
			d.mu.Lock()
			d.returned[kind]++
			d.mu.Unlock()
		}
		return err
	}
}

func (d *localStreamDiagnostics) flush(closeSession bool) {
	d.mu.Lock()
	if closeSession {
		d.closed = true
	}
	if d.timer != nil {
		d.timer.Stop()
		d.timer = nil
	}
	counts := d.failures
	d.failures = nil
	opened, returned, active := maps.Clone(d.opened), maps.Clone(d.returned), d.active
	d.mu.Unlock()
	if len(counts) > 0 {
		d.log.Warn("local agent stream failures", "channel_id", d.channel, "errors_since_report", counts, "observed_handler_opens_total", opened, "observed_handler_returns_ok_total", returned, "observed_handlers_active", active)
	}
}
