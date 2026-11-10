package marketstats

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"math/rand/v2"
	"mime"
	"net/http"
	"sync"
	"time"
)

type Reporter struct {
	Store     *Store
	Path      string
	Client    *http.Client
	Origin    string
	Collect   func(context.Context, *Store) error
	mu        sync.Mutex
	ownsStore bool
	cancel    context.CancelFunc
	done      chan struct{}
	once      sync.Once
}

func (r *Reporter) Flush(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	r.mu.Lock()
	defer r.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	if r.Store == nil {
		store, err := Open(r.Path)
		if err != nil {
			return err
		}
		r.Store = store
		r.ownsStore = true
	}
	if r.Collect != nil {
		if err := r.Collect(ctx, r.Store); err != nil {
			return err
		}
	}
	events, err := r.Store.pending(ctx)
	if err != nil {
		return err
	}
	base, err := endpoint(r.Origin)
	if err != nil {
		return err
	}
	for _, e := range events {
		raw, _ := json.Marshal(e)
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, base, bytes.NewReader(raw))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		res, err := clientFor(r.Client).Do(req)
		if err != nil {
			return err
		}
		body, err := io.ReadAll(io.LimitReader(res.Body, 2049))
		res.Body.Close()
		if err != nil || len(body) > 2048 {
			return errors.New("invalid statistics receipt")
		}
		state := "sent"
		switch res.StatusCode {
		case 200:
			var receipt struct {
				Accepted bool `json:"accepted"`
			}
			if json.Unmarshal(body, &receipt) != nil || !receipt.Accepted {
				return errors.New("invalid statistics acknowledgement")
			}
		case 422:
			var problem struct {
				Code   string `json:"code"`
				Status int    `json:"status"`
			}
			media, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
			if media != "application/problem+json" || json.Unmarshal(body, &problem) != nil || problem.Status != 422 || problem.Code != "before_statistics_coverage" {
				return errors.New("statistics delivery deferred")
			}
			state = "excluded"
		case 404:
			// Discovery can lag a valid source installation. Keep the immutable
			// receipt for a later pass, without starving other published items.
			if err := r.Store.deferUnknown(ctx, e.EventID); err != nil {
				return err
			}
			continue
		default:
			return errors.New("statistics delivery deferred")
		}
		if err := r.Store.settle(ctx, e.EventID, state); err != nil {
			return err
		}
	}
	return nil
}
func (r *Reporter) Start() {
	r.once.Do(func() {
		ctx, cancel := context.WithCancel(context.Background())
		r.cancel = cancel
		r.done = make(chan struct{})
		go func() {
			defer close(r.done)
			delay := time.Duration(0)
			for {
				timer := time.NewTimer(delay + time.Duration(rand.IntN(15000))*time.Millisecond)
				select {
				case <-ctx.Done():
					timer.Stop()
					return
				case <-timer.C:
				}
				if err := r.Flush(ctx); err != nil {
					delay = min(max(delay*2, time.Minute), 15*time.Minute)
				} else {
					delay = time.Minute
				}
			}
		}()
	})
}
func (r *Reporter) Close() error {
	if r == nil {
		return nil
	}
	if r.cancel != nil {
		r.cancel()
		<-r.done
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.ownsStore {
		return r.Store.Close()
	}
	return nil
}
