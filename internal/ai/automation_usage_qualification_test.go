package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/session"
)

// Observe only terminal numeric counters in this opt-in, serial test. Never
// record request bodies, response text, provider identifiers or credentials.
type usageAudit struct {
	mu                                   sync.Mutex
	transport                            http.RoundTripper
	requests, reports, cacheReports      int
	input, read, output, reasoning, peak int64
}
type auditStream struct {
	io.ReadCloser
	tail  []byte
	audit *usageAudit
}

func startUsageAudit(t *testing.T) *usageAudit {
	original := http.DefaultClient
	a := &usageAudit{transport: original.Transport}
	if a.transport == nil {
		a.transport = http.DefaultTransport
	}
	client := *original
	client.Transport = a
	http.DefaultClient = &client
	t.Cleanup(func() { http.DefaultClient = original })
	return a
}
func (a *usageAudit) RoundTrip(r *http.Request) (*http.Response, error) {
	res, err := a.transport.RoundTrip(r)
	if err == nil && strings.HasSuffix(r.URL.Path, "/responses") && r.URL.Hostname() == "api.deepseek.com" {
		a.mu.Lock()
		a.requests++
		a.mu.Unlock()
		res.Body = &auditStream{ReadCloser: res.Body, audit: a}
	}
	return res, err
}
func (s *auditStream) Read(p []byte) (int, error) {
	n, err := s.ReadCloser.Read(p)
	s.tail = append(s.tail, p[:n]...)
	for {
		line, rest, ok := bytes.Cut(s.tail, []byte("\n"))
		if !ok {
			break
		}
		s.tail = rest
		if !bytes.HasPrefix(line, []byte("data:")) || !bytes.Contains(line, []byte(`"usage"`)) {
			continue
		}
		var ev struct {
			Type     string
			Response struct {
				Usage *struct {
					Input   *int64 `json:"input_tokens"`
					Output  *int64 `json:"output_tokens"`
					Details struct {
						Read *int64 `json:"cached_tokens"`
					} `json:"input_tokens_details"`
					Extra struct {
						Reasoning int64 `json:"reasoning_tokens"`
					} `json:"output_tokens_details"`
				}
			}
		}
		if json.Unmarshal(line[5:], &ev) != nil || (ev.Type != "response.completed" && ev.Type != "response.incomplete") {
			continue
		}
		u := ev.Response.Usage
		if u == nil || u.Input == nil || u.Output == nil {
			continue
		}
		a := s.audit
		a.mu.Lock()
		a.reports++
		a.input += *u.Input
		a.output += *u.Output
		a.peak = max(a.peak, *u.Input)
		a.reasoning += u.Extra.Reasoning
		if u.Details.Read != nil {
			a.cacheReports++
			a.read += *u.Details.Read
		}
		a.mu.Unlock()
	}
	return n, err
}
func (a *usageAudit) verify(t *testing.T, ctx context.Context, svc *Service, meta *session.Meta, run automation.Run) *AutomationUsage {
	t.Helper()
	runtime, err := svc.typedFloretRuntime()
	if err != nil {
		t.Fatal(err)
	}
	scope := threadquery.Scope{Authority: "qualification"}
	for _, at := range run.Attempts {
		if at.ThreadID != "" {
			scope.ThreadIDs = append(scope.ThreadIDs, identity.ThreadID(at.ThreadID))
		}
	}
	summaries, err := runtime.(flruntime.ThreadUsageReader).ReadThreadUsage(ctx, scope)
	if err != nil {
		t.Fatal(err)
	}
	u, err := svc.AutomationRunUsage(ctx, meta, run.ID, "input", 0)
	if err != nil {
		t.Fatal(err)
	}
	var inputs, outputs, reasoning, hits, samples int64
	for _, at := range run.Attempts {
		if at.ThreadID == "" {
			continue
		}
		id := identity.ThreadID(at.ThreadID)
		v := summaries[id]
		view, err := svc.threadRuntime.View(ctx, id)
		if err != nil || v.Totals == nil || view.Context == nil || !reflect.DeepEqual(v.Totals, view.Context.UsageTotals) {
			t.Fatalf("thread %s totals differ, err=%v", at.NodeID, err)
		}
		c := v.Coverage
		found := false
		for _, step := range u.Steps {
			if step.NodeID == at.NodeID && step.ItemID == at.ItemID() && len(step.Attempts) == 1 {
				found = step.Attempts[0].ID == at.ID && reflect.DeepEqual(step.UsageCounts, step.Attempts[0].UsageCounts) && step.Input == c.RequestInput && step.Read == c.CacheHits && step.Reasoning == c.SeparateReasoningTokens && step.Output == v.Totals.OutputTokens && step.Input == v.Totals.InputTokens+v.Totals.CacheReadTokens+v.Totals.CacheWriteTokens && step.Peak != nil && step.Peak.Input == c.Peak.InputTokens
			}
		}
		if !found {
			t.Fatalf("unmatched %s %s coverage=%+v", at.NodeID, at.ItemID(), c)
		}
		inputs += c.RequestInput
		outputs += v.Totals.OutputTokens
		reasoning += c.SeparateReasoningTokens
		hits += c.CacheHits
		samples += int64(c.Samples)
	}
	history := []automation.RunSummary{{ID: run.ID}}
	if err := svc.AutomationHistoryUsage(ctx, meta, run.WorkflowID, history); err != nil {
		t.Fatal(err)
	}
	h := history[0].Usage
	if h == nil || h.Input != inputs || h.Read != hits || h.CachePartial || h.Partial {
		t.Fatalf("history mismatch %+v", h)
	}
	var durations []time.Duration
	for range 20 {
		start := time.Now()
		fresh, err := svc.AutomationRunUsage(ctx, meta, run.ID, "input", 0)
		durations = append(durations, time.Since(start))
		if err != nil || !reflect.DeepEqual(fresh.UsageCounts, u.UsageCounts) {
			t.Fatal("unstable read", err)
		}
	}
	slices.Sort(durations)
	a.mu.Lock()
	defer a.mu.Unlock()
	t.Logf("requests=%d reports=%d cacheReports=%d input=%d read=%d output=%d reasoning=%d peak=%d | samples=%d threads=%d steps=%d retries=%d input=%d hits=%d output=%d warm_p95=%v", a.requests, a.reports, a.cacheReports, a.input, a.read, a.output, a.reasoning, a.peak, samples, len(summaries), u.Total, u.Retries, inputs, hits, outputs, durations[18])
	if samples == 0 || a.requests != a.reports || a.reports != a.cacheReports || int64(a.reports) != samples || inputs != a.input || hits != a.read || outputs != a.output-a.reasoning || reasoning != a.reasoning || u.Reasoning != reasoning || u.Total != 6 || u.Retries != 0 || u.Peak == nil || u.Peak.Input != a.peak || u.Input != inputs || u.Read != hits || u.Output != outputs || u.CachePartial || u.Partial || u.OutputPartial {
		t.Fatalf("raw usage mismatch: %+v", u.UsageCounts)
	}
	return u
}
func saveUsageAudit(t *testing.T, u *AutomationUsage) {
	if dir := os.Getenv("FLOEGENCE_TEST_REPORTS"); dir != "" {
		raw, err := json.MarshalIndent(u, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "usage.json"), raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
}
