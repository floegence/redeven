package environmentcenter

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/gatewaymembership"
)

type connectorSpend struct {
	LookupKey       string
	ExpiresAtUnixMS int64
}

type connectorSpendFunc func(context.Context, connectorSpend) error

func (c *Center) commitConnectorSpend(ctx context.Context, spend connectorSpend) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	now := c.now()
	next := c.state
	history, err := next.ConnectorSpends.WithSpend(spend.LookupKey, spend.ExpiresAtUnixMS, now)
	if errors.Is(err, gatewaymembership.ErrCapacity) {
		return ErrBusy
	}
	if err != nil {
		return ErrDenied
	}
	next.ConnectorSpends = history
	if err := c.saveLocked(next); err != nil {
		return err
	}
	if checked := c.now(); checked.Before(now) || checked.UnixMilli() >= spend.ExpiresAtUnixMS {
		return ErrDenied
	}
	return ctx.Err()
}

type connectorSpendEvent struct {
	ID string
	connectorSpend
}

type connectorSpendReceipt struct{ ID string }

type leaseSpends struct {
	life    context.Context
	events  chan connectorSpendEvent
	mu      sync.Mutex
	pending string
	receipt chan struct{}
}

func newLeaseSpends(ctx context.Context) *leaseSpends {
	return &leaseSpends{life: ctx, events: make(chan connectorSpendEvent)}
}

func (s *leaseSpends) commit(ctx context.Context, spend connectorSpend) error {
	event := connectorSpendEvent{ID: randomID(), connectorSpend: spend}
	receipt := make(chan struct{})
	s.mu.Lock()
	if s.pending != "" {
		s.mu.Unlock()
		return ErrBusy
	}
	s.pending, s.receipt = event.ID, receipt
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		s.pending, s.receipt = "", nil
		s.mu.Unlock()
	}()
	select {
	case s.events <- event:
	case <-ctx.Done():
		return ctx.Err()
	case <-s.life.Done():
		return s.life.Err()
	}
	select {
	case <-receipt:
		if s.life.Err() != nil || time.Now().UnixMilli() >= spend.ExpiresAtUnixMS {
			return ErrDenied
		}
		return ctx.Err()
	case <-ctx.Done():
		return ctx.Err()
	case <-s.life.Done():
		return s.life.Err()
	}
}

func (s *leaseSpends) acknowledge(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pending != id || s.receipt == nil {
		return false
	}
	close(s.receipt)
	s.receipt = nil
	return true
}

func validControlID(id string) bool {
	raw, err := base64.RawURLEncoding.Strict().DecodeString(id)
	return err == nil && len(raw) == 32 && base64.RawURLEncoding.EncodeToString(raw) == id
}

func readConnectorFrame(reader *bufio.Reader, target any) error {
	frame, err := reader.ReadSlice('\n')
	if err != nil {
		return err
	}
	return json.Unmarshal(frame, target)
}

func (c *workerConnection) processSpends(ctx context.Context, transport *http.Transport, reader *bufio.Reader, lease string) {
	control := transport.Clone()
	defer control.CloseIdleConnections()
	for {
		var event connectorSpendEvent
		if readConnectorFrame(reader, &event) != nil || !validControlID(event.ID) || c.spend(ctx, event.connectorSpend) != nil {
			return
		}
		body, err := json.Marshal(connectorSpendReceipt{ID: event.ID})
		if err != nil {
			return
		}
		deadline, cancel := context.WithTimeout(ctx, 5*time.Second)
		request, err := http.NewRequestWithContext(deadline, http.MethodPost, "http://connector/v2/spent/"+lease, bytes.NewReader(body))
		if err != nil {
			cancel()
			return
		}
		request.Header.Set("Content-Type", "application/json")
		response, err := control.RoundTrip(request)
		if err == nil {
			_ = response.Body.Close()
		}
		cancel()
		if err != nil || response.StatusCode != http.StatusNoContent {
			return
		}
	}
}
