package storagecontract

import (
	"context"
	"sync"
	"time"
)

const freshness = 5 * time.Minute

type Snapshot struct {
	Entries   []Entry `json:"entries"`
	Scanning  bool    `json:"scanning"`
	Completed int     `json:"completed"`
	SampledAt int64   `json:"sampled_at"`
}

// Inspector owns one ephemeral snapshot for one server environment. Reads never
// wait for filesystem traversal, and simultaneous refreshes share the same scan.
// It stores no database contents and never writes into an upstream-owned root.
type Inspector struct {
	mu          sync.Mutex
	stateDir    string
	snapshot    Snapshot
	cancel      context.CancelFunc
	done        chan struct{}
	closed      bool
	invalidated bool
	inspect     func(context.Context, string, func(int, Entry))
}

func NewInspector(stateDir string) *Inspector {
	return &Inspector{stateDir: stateDir, snapshot: Snapshot{Entries: Entries(stateDir)}, inspect: Inspect}
}

func (s *Inspector) Read(refresh bool) Snapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.closed && !s.snapshot.Scanning && (refresh || s.invalidated || s.snapshot.SampledAt == 0 || time.Since(time.UnixMilli(s.snapshot.SampledAt)) >= freshness) {
		ctx, cancel := context.WithCancel(context.Background())
		s.cancel = cancel
		s.done = make(chan struct{})
		s.invalidated = false
		s.snapshot.Scanning = true
		s.snapshot.Completed = 0
		go s.run(ctx, s.done)
	}
	out := s.snapshot
	out.Entries = append([]Entry(nil), s.snapshot.Entries...)
	return out
}

func (s *Inspector) run(ctx context.Context, done chan struct{}) {
	defer close(done)
	// IMPORTANT: One cancellable scan at a time bounds filesystem pressure.
	// No time/entry cutoff may turn an arbitrary prefix into measured statistics.
	s.inspect(ctx, s.stateDir, func(index int, entry Entry) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if ctx.Err() != nil {
			return
		}
		s.snapshot.Entries[index] = entry
		s.snapshot.Completed++
	})
	s.mu.Lock()
	defer s.mu.Unlock()
	s.snapshot.Scanning = false
	if ctx.Err() == nil {
		s.snapshot.SampledAt = time.Now().UnixMilli()
	}
}

func (s *Inspector) Close() {
	s.mu.Lock()
	s.closed = true
	if s.cancel != nil {
		s.cancel()
	}
	done := s.done
	s.mu.Unlock()
	if done != nil {
		<-done
	}
}

// Invalidate marks measurements stale even when a scan was already active.
// The next read after that scan starts a fresh pass; cleanup cannot coalesce
// into an older traversal and leave pre-cleanup statistics marked fresh.
func (s *Inspector) Invalidate() { s.mu.Lock(); s.invalidated = true; s.mu.Unlock() }
