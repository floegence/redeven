package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"runtime"
	"slices"
	"testing"
	"time"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/automation"
)

type fixtureUsageReader map[identity.ThreadID]flruntime.ThreadUsageSummary

func (r fixtureUsageReader) ReadThreadUsage(_ context.Context, scope threadquery.Scope) (map[identity.ThreadID]flruntime.ThreadUsageSummary, error) {
	if len(scope.ThreadIDs) > 128 || len(scope.ThreadIDs) == 0 || scope.Authority == "" {
		return nil, threadquery.ErrInvalidQuery
	}
	out := map[identity.ThreadID]flruntime.ThreadUsageSummary{}
	for _, id := range scope.ThreadIDs {
		out[id] = r[id]
	}
	return out, nil
}
func usageFixture(input, read, write, window int64) flruntime.ThreadUsageSummary {
	return flruntime.ThreadUsageSummary{Totals: &flruntime.ThreadTokenUsageTotals{InputTokens: input - read - write, CacheReadTokens: read, CacheWriteTokens: write, OutputTokens: 7}, Coverage: observation.UsageCoverage{Provider: "model-provider", Model: "flash", Samples: 1, RequestInput: input, CacheCoveredInput: input, CacheHits: read, Peak: observation.UsagePeak{InputTokens: input, WindowTokens: window}}}
}
func TestAutomationUsageCoverage(t *testing.T) {
	r := fixtureUsageReader{"a": usageFixture(900, 810, 20, 2000), "b": usageFixture(100, 0, 0, 150)}
	a := automation.UsageBinding{RunID: "run", NodeID: "parallel", ItemID: "one", AttemptID: "a1", ThreadID: "a", Number: 1, State: "failed"}
	b := a
	b.ThreadID = "b"
	b.AttemptID = "b1"
	b.ItemID = "two"
	b.State = "completed"
	sum := func(bindings ...automation.UsageBinding) *AutomationUsage {
		u := &AutomationUsage{}
		if err := aggregateUsage(t.Context(), r, bindings, map[string]*AutomationUsage{"run": u}, true); err != nil {
			t.Fatal(err)
		}
		u.page("input", 0)
		return u
	}
	u := sum(a, b, b)
	if u.Input != 1000 || u.Read != 810 || u.Ordinary != 170 || u.Write != 20 || u.Output != 14 || u.CachePartial || u.Total != 2 || u.Retries != 0 || u.Peak.Input != 100 || u.Peak.Window != 150 {
		t.Fatal(u)
	}
	u.page("miss", 0)
	if u.Max != 100 || u.Steps[0].ItemID != "two" {
		t.Fatal(u)
	}
	retry := a
	retry.ThreadID = "c"
	retry.AttemptID = "a2"
	retry.Number = 2
	retry.State = "completed"
	r["c"] = usageFixture(10, 5, 0, 100)
	u = sum(a, b, b, retry)
	if u.Total != 2 || u.Retries != 1 || u.Input != 1010 || len(u.Steps[0].Attempts) != 2 || u.Steps[0].Attempts[0].State != "failed" {
		t.Fatal(u)
	}
	missing := r["b"]
	missing.Coverage.MissingCache = true
	missing.Coverage.CacheCoveredInput = 0
	r["b"] = missing
	u = sum(a, b)
	if !u.CachePartial || u.Covered != 900 || u.Hits != 810 || u.Partial || u.metric("miss") != -1 {
		t.Fatal(u)
	}
	missing.Coverage = observation.UsageCoverage{}
	r["b"] = missing
	u = sum(b)
	if !u.Partial || !u.PeakPartial || !u.OutputPartial || u.Input != 100 || u.Peak != nil {
		t.Fatal(u)
	}
	missing.Coverage = observation.UsageCoverage{Samples: 1, ExecutionInput: 100}
	r["b"] = missing
	u = sum(a, b)
	if u.Input != 900 || u.Execution != 100 || !u.CachePartial {
		t.Fatal(u)
	}
	b.ThreadID = ""
	u = sum(b)
	if u.Recorded || !u.Partial || u.Total != 1 {
		t.Fatal(u)
	}
}
func TestAutomationUsageOverflow(t *testing.T) {
	values := fixtureUsageReader{"a": usageFixture(math.MaxInt64, 0, 0, 1), "b": usageFixture(1, 0, 0, 1)}
	rows := []automation.UsageBinding{{RunID: "run", ThreadID: "a"}, {RunID: "run", ThreadID: "b"}}
	if err := aggregateUsage(t.Context(), values, rows, map[string]*AutomationUsage{"run": {}}, true); err == nil {
		t.Fatal("published a wrapped counter")
	}
}

func TestAutomationUsageBoundedPage(t *testing.T) {
	const n = 9981
	r := fixtureUsageReader{}
	var bindings []automation.UsageBinding
	for i := range n {
		id := fmt.Sprint(i)
		r[identity.ThreadID(id)] = usageFixture(10, 1, 0, 100)
		bindings = append(bindings, automation.UsageBinding{RunID: "run", NodeID: id, AttemptID: id, ThreadID: id})
	}
	var samples []time.Duration
	var m1, m2 runtime.MemStats
	runtime.ReadMemStats(&m1)
	size := 0
	for range 20 {
		start := time.Now()
		u := &AutomationUsage{}
		if err := aggregateUsage(t.Context(), r, bindings, map[string]*AutomationUsage{"run": u}, true); err != nil {
			t.Fatal(err)
		}
		u.page("input", 50)
		raw, err := json.Marshal(u)
		if err != nil {
			t.Fatal(err)
		}
		size = len(raw)
		samples = append(samples, time.Since(start))
		if u.Total != n || u.Input != n*10 || len(u.Steps) != 50 || u.Steps[0].NodeID != "50" || u.Max != 10 {
			t.Fatal(u)
		}
	}
	runtime.ReadMemStats(&m2)
	slices.Sort(samples)
	t.Logf("synthetic summaries=%d rows=50 p95=%v allocated_bytes_per_sample=%d json_bytes=%d", n, samples[18], (m2.TotalAlloc-m1.TotalAlloc)/20, size)
}
