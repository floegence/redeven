package environmentcenter

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func TestConnectorSpendIsUniqueAfterConcurrentCommitAndRestart(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "center")
	const origin = "https://center.example.test"
	center, err := Open(dir, origin)
	if err != nil {
		t.Fatal(err)
	}
	defer center.Close()
	spend := connectorSpend{LookupKey: randomID(), ExpiresAtUnixMS: time.Now().Add(time.Minute).UnixMilli()}
	start := make(chan struct{})
	results := make(chan error, 2)
	for range 2 {
		go func() { <-start; results <- center.commitConnectorSpend(t.Context(), spend) }()
	}
	close(start)
	accepted := 0
	for range 2 {
		switch err := <-results; {
		case err == nil:
			accepted++
		case !errors.Is(err, ErrDenied):
			t.Fatalf("unexpected spend error: %v", err)
		}
	}
	if accepted != 1 {
		t.Fatalf("accepted %d duplicate grants", accepted)
	}
	if err := center.Close(); err != nil {
		t.Fatal(err)
	}
	opened, err := Open(dir, origin)
	if err != nil {
		t.Fatal(err)
	}
	defer opened.Close()
	if !errors.Is(opened.commitConnectorSpend(t.Context(), spend), ErrDenied) {
		t.Fatal("restart made a spent credential available")
	}
}

func TestConnectorSpendRequiresMatchingDurableReceipt(t *testing.T) {
	for _, mode := range []string{"confirmed", "denied", "receipt lost", "response lost"} {
		t.Run(mode, func(t *testing.T) {
			center, err := Open(filepath.Join(t.TempDir(), "center"), "https://center.example.test")
			if err != nil {
				t.Fatal(err)
			}
			defer center.Close()
			ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
			defer cancel()
			spends := newLeaseSpends(ctx)
			lease := randomID()
			worker := &connectorWorker{leases: map[string]*connectorLease{lease: {spends: spends}}}
			requested := connectorSpend{LookupKey: randomID(), ExpiresAtUnixMS: time.Now().Add(time.Minute).UnixMilli()}
			completed := make(chan error, 1)
			go func() { completed <- spends.commit(ctx, requested) }()
			var event connectorSpendEvent
			select {
			case event = <-spends.events:
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
			if spends.acknowledge(randomID()) {
				t.Fatal("unrelated receipt accepted")
			}
			persisted := make(chan struct{})
			var acknowledgments atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				acknowledgments.Add(1)
				select {
				case <-persisted:
				default:
					t.Error("receipt emitted before a durable commit")
				}
				if mode == "receipt lost" {
					panic(http.ErrAbortHandler)
				}
				request := r.WithContext(context.WithValue(r.Context(), ownerKey{}, true))
				if mode == "response lost" {
					response := httptest.NewRecorder()
					worker.ServeHTTP(response, request)
					if response.Code != http.StatusNoContent {
						t.Errorf("worker rejected the durable receipt: %d", response.Code)
					}
					panic(http.ErrAbortHandler)
				}
				worker.ServeHTTP(w, request)
			}))
			defer server.Close()
			transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				return (&net.Dialer{}).DialContext(ctx, "tcp", server.Listener.Addr().String())
			}}
			defer transport.CloseIdleConnections()
			owner := workerConnection{spend: func(ctx context.Context, observed connectorSpend) error {
				if observed != requested {
					t.Fatalf("spend identity changed in transit: %+v", observed)
				}
				if mode == "denied" {
					return ErrDenied
				}
				if err := center.commitConnectorSpend(ctx, observed); err != nil {
					return err
				}
				close(persisted)
				return nil
			}}
			var wire bytes.Buffer
			if err := json.NewEncoder(&wire).Encode(event); err != nil {
				t.Fatal(err)
			}
			owner.processSpends(ctx, transport, bufio.NewReader(&wire), lease)
			workerReceived := mode == "confirmed" || mode == "response lost"
			if !workerReceived {
				cancel()
			}
			if err := <-completed; (err == nil) != workerReceived {
				t.Fatalf("%s: SDK spend callback returned %v", mode, err)
			}
			if spends.acknowledge(event.ID) {
				t.Fatal("receipt replay accepted")
			}
			if mode == "denied" {
				if acknowledgments.Load() != 0 {
					t.Fatal("sent a receipt for a denied spend")
				}
				return
			}
			event.ID = randomID()
			if err := json.NewEncoder(&wire).Encode(event); err != nil {
				t.Fatal(err)
			}
			owner.processSpends(t.Context(), transport, bufio.NewReader(&wire), randomID())
			if got := acknowledgments.Load(); got != 1 {
				t.Fatalf("sent %d receipts for a credential across generations", got)
			}
		})
	}
}
