package ai

import (
	"cmp"
	"context"
	"maps"
	"math"
	"math/bits"
	"slices"
	"time"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/session"
)

type UsageWindow struct {
	Input    int64     `json:"input,string"`
	Window   int64     `json:"window,string"`
	At       time.Time `json:"at"`
	Step     string    `json:"step,omitempty"`
	Node     string    `json:"node,omitempty"`
	Attempt  int       `json:"attempt,omitempty"`
	Model    string    `json:"model,omitempty"`
	Provider string    `json:"provider,omitempty"`
}

type UsageCounts struct {
	Input         int64        `json:"input,string"`
	Ordinary      int64        `json:"ordinary,string"`
	Read          int64        `json:"read,string"`
	Write         int64        `json:"write,string"`
	Reasoning     int64        `json:"reasoning,string,omitempty"`
	Output        int64        `json:"output,string"`
	Covered       int64        `json:"covered,string"`
	Hits          int64        `json:"hits,string"`
	Execution     int64        `json:"execution,string"`
	Recorded      bool         `json:"recorded"`
	Partial       bool         `json:"partial,omitempty"`
	OutputPartial bool         `json:"output_partial,omitempty"`
	CachePartial  bool         `json:"cache_partial,omitempty"`
	PeakPartial   bool         `json:"peak_partial,omitempty"`
	Peak          *UsageWindow `json:"peak,omitempty"`
}

type UsageAttempt struct {
	UsageCounts
	ID        string       `json:"id"`
	Number    int          `json:"number"`
	State     string       `json:"state"`
	Model     string       `json:"model,omitempty"`
	Provider  string       `json:"provider,omitempty"`
	Mixed     bool         `json:"mixed,omitempty"`
	Confirmed *UsageWindow `json:"confirmed,omitempty"`
	Estimate  *UsageWindow `json:"estimate,omitempty"`
}

type UsageStep struct {
	UsageCounts
	ID       string         `json:"id"`
	ItemID   string         `json:"item_id,omitempty"`
	Label    string         `json:"label,omitempty"`
	NodeID   string         `json:"node_id"`
	Attempts []UsageAttempt `json:"attempts"`
}
type UsageBaseline struct {
	UsageCounts
	At      time.Time `json:"at"`
	Retries int       `json:"retries"`
}
type AutomationUsage struct {
	UsageCounts
	RunID    string         `json:"run_id"`
	At       time.Time      `json:"at"`
	Steps    []*UsageStep   `json:"steps"`
	Total    int            `json:"total"`
	Retries  int            `json:"retries"`
	Max      int64          `json:"max,string"`
	Previous *UsageBaseline `json:"previous,omitempty"`
}

func usageSample(s *flruntime.ThreadReadingUsage, measured bool) *UsageWindow {
	if s == nil || !s.Available || s.Measured != measured {
		return nil
	}
	return &UsageWindow{Input: s.Tokens, Window: s.WindowTokens, At: s.ObservedAt}
}
func attemptUsage(b automation.UsageBinding, s flruntime.ThreadUsageSummary) UsageAttempt {
	c := s.Coverage
	a := UsageAttempt{ID: b.AttemptID, Number: b.Number, State: b.State, Provider: c.Provider, Model: c.Model, Mixed: c.MixedModels, Confirmed: usageSample(s.Confirmed, true), Estimate: usageSample(s.Estimate, false)}
	t := s.Totals
	if t == nil {
		a.Partial = true
		a.OutputPartial = true
		a.PeakPartial = true
		a.CachePartial = true
		return a
	}
	a.Recorded = true
	a.Ordinary, a.Read, a.Write, a.Output = t.InputTokens, t.CacheReadTokens, t.CacheWriteTokens, t.OutputTokens
	a.Execution = c.ExecutionInput
	a.Reasoning = c.SeparateReasoningTokens
	// Never turn an execution-wide input into a comparable request. Legacy
	// totals remain visible as recorded counts, without an inferred ratio.
	if min(a.Ordinary, a.Read, a.Write, a.Output, a.Execution, a.Reasoning, c.CacheHits, c.CacheCoveredInput) < 0 || a.Ordinary > math.MaxInt64-a.Read || a.Ordinary+a.Read > math.MaxInt64-a.Write {
		return attemptUsage(b, flruntime.ThreadUsageSummary{})
	}
	a.Input = a.Ordinary + a.Read + a.Write - a.Execution
	if a.Input < 0 || c.CacheHits > c.CacheCoveredInput || c.CacheCoveredInput > a.Input || c.CacheHits > a.Read {
		return attemptUsage(b, flruntime.ThreadUsageSummary{})
	}
	a.Covered, a.Hits = c.CacheCoveredInput, c.CacheHits
	a.Partial = a.Partial || a.Execution != 0 || c.Samples == 0 || c.MissingInput || c.RequestInput != a.Input
	a.OutputPartial = c.Samples == 0 || c.MissingOutput
	a.CachePartial = a.Partial || c.MissingCache || c.CacheCoveredInput != a.Input || c.CacheHits != a.Read
	a.PeakPartial = a.Partial || c.MissingWindow || c.Peak.WindowTokens == 0
	if p := c.Peak; p.WindowTokens > 0 {
		a.Peak = &UsageWindow{Input: p.InputTokens, Window: p.WindowTokens, At: p.ObservedAt, Provider: p.Provider, Model: p.Model, Node: b.NodeID, Attempt: b.Number}
	}
	return a
}
func (u *UsageCounts) add(a UsageCounts) {
	u.Recorded = u.Recorded || a.Recorded
	u.Partial = u.Partial || a.Partial
	u.CachePartial = u.CachePartial || a.CachePartial
	u.OutputPartial = u.OutputPartial || a.OutputPartial
	u.PeakPartial = u.PeakPartial || a.PeakPartial
	u.Input += a.Input
	u.Ordinary += a.Ordinary
	u.Output += a.Output
	u.Reasoning += a.Reasoning
	u.Read += a.Read
	u.Write += a.Write
	u.Covered += a.Covered
	u.Hits += a.Hits
	u.Execution += a.Execution
	if a.Peak == nil {
		return
	}
	if u.Peak == nil {
		u.Peak = a.Peak
		return
	}
	hi, lo := bits.Mul64(uint64(a.Peak.Input), uint64(u.Peak.Window))
	ph, pl := bits.Mul64(uint64(u.Peak.Input), uint64(a.Peak.Window))
	if hi > ph || hi == ph && lo > pl {
		u.Peak = a.Peak
	}
}
func (u UsageCounts) metric(sort string) int64 {
	if !u.Recorded {
		return -1
	}
	if sort == "miss" {
		if u.CachePartial {
			return -1
		}
		return u.Input - u.Read
	}
	return u.Input
}
func (u *AutomationUsage) page(order string, offset int) {
	slices.SortStableFunc(u.Steps, func(a, b *UsageStep) int { return cmp.Compare(b.metric(order), a.metric(order)) })
	u.Total = len(u.Steps)
	if u.Total > 0 {
		u.Max = max(0, u.Steps[0].metric(order))
	}
	offset = min(offset, u.Total)
	u.Steps = u.Steps[offset:min(offset+50, u.Total)]
}
func (s *Service) readAutomationUsage(ctx context.Context, o automation.Owner, workflow string, ids []string, detail bool) (map[string]*AutomationUsage, error) {
	out := map[string]*AutomationUsage{}
	for _, id := range ids {
		out[id] = &AutomationUsage{RunID: id, Steps: []*UsageStep{}}
	}
	if len(ids) == 0 {
		return out, nil
	}
	bindings, err := s.automation.UsageBindings(ctx, o, workflow, ids)
	if err != nil {
		return nil, err
	}
	if len(bindings) != 0 {
		service, err := s.typedFloretRuntime()
		if err != nil {
			return nil, err
		}
		reader, ok := service.(flruntime.ThreadUsageReader)
		if !ok {
			return nil, automation.ErrUnknown
		}
		if err := aggregateUsage(ctx, reader, bindings, out, detail); err != nil {
			return nil, err
		}
	}
	now := time.Now().UTC()
	for _, u := range out {
		u.At = now
	}
	return out, nil
}
func aggregateUsage(ctx context.Context, reader flruntime.ThreadUsageReader, bindings []automation.UsageBinding, out map[string]*AutomationUsage, detail bool) error {
	steps := map[[3]string]*UsageStep{}
	seen := map[string]bool{}
	for batch := range slices.Chunk(bindings, 128) {
		scope := threadquery.Scope{Authority: "automation.work_threads"}
		for _, b := range batch {
			if b.ThreadID != "" && !seen[b.ThreadID] {
				scope.ThreadIDs = append(scope.ThreadIDs, identity.ThreadID(b.ThreadID))
			}
		}
		var values map[identity.ThreadID]flruntime.ThreadUsageSummary
		if len(scope.ThreadIDs) > 0 {
			var err error
			values, err = reader.ReadThreadUsage(ctx, scope)
			if err != nil {
				return err
			}
		}
		for _, b := range batch {
			if b.ThreadID != "" && seen[b.ThreadID] {
				continue
			}
			seen[b.ThreadID] = true
			a := attemptUsage(b, values[identity.ThreadID(b.ThreadID)])
			run := out[b.RunID]
			// A run bounds each of its nonnegative step subtotals. Never
			// publish a wrapped integer as a valid decimal count.
			run.add(a.UsageCounts)
			if min(run.Input, run.Ordinary, run.Read, run.Write, run.Output, run.Reasoning, run.Execution, run.Covered, run.Hits) < 0 {
				return automation.ErrUnknown
			}
			if !detail {
				continue
			}
			key := [3]string{b.RunID, b.NodeID, b.ItemID}
			step := steps[key]
			if step == nil {
				step = &UsageStep{ID: b.AttemptID, NodeID: b.NodeID, ItemID: b.ItemID, Label: b.Label}
				steps[key] = step
				run.Steps = append(run.Steps, step)
			} else {
				run.Retries++
			}
			if a.Peak != nil {
				a.Peak.Step = step.ID
			}
			step.add(a.UsageCounts)
			step.Attempts = append(step.Attempts, a)
		}
	}
	return nil
}
func usageModels(run *AutomationUsage) map[[3]string]bool {
	models := map[[3]string]bool{}
	for _, step := range run.Steps {
		for _, a := range step.Attempts {
			if a.Mixed || a.Model == "" || a.Provider == "" {
				return nil
			}
			models[[3]string{step.NodeID, a.Provider, a.Model}] = true
		}
	}
	return models
}
func (s *Service) AutomationRunUsage(ctx context.Context, meta *session.Meta, id, order string, offset int) (*AutomationUsage, error) {
	if s.automation == nil {
		return nil, automation.ErrNotFound
	}
	if (order != "" && order != "input" && order != "miss") || offset < 0 {
		return nil, automation.ErrInvalid
	}
	o, err := automationOwnerForContext(ctx, meta)
	if err != nil {
		return nil, err
	}
	workflow, prev, at, err := s.automation.UsageReference(ctx, o, id)
	if err != nil {
		return nil, err
	}
	ids := []string{id}
	if prev != "" {
		ids = append(ids, prev)
	}
	all, err := s.readAutomationUsage(ctx, o, workflow, ids, true)
	if err != nil {
		return nil, err
	}
	u := all[id]
	if p := all[prev]; p != nil && u.Recorded && p.Recorded && !p.Partial && !u.Partial {
		if m := usageModels(u); len(m) > 0 && maps.Equal(m, usageModels(p)) {
			u.Previous = &UsageBaseline{UsageCounts: p.UsageCounts, At: at, Retries: p.Retries}
		}
	}
	u.page(order, offset)
	return u, nil
}
func (s *Service) AutomationHistoryUsage(ctx context.Context, meta *session.Meta, workflow string, items []automation.RunSummary) error {
	if s.automation == nil {
		return automation.ErrNotFound
	}
	o, err := automationOwnerForContext(ctx, meta)
	if err != nil {
		return err
	}
	ids := make([]string, len(items))
	for i, item := range items {
		ids[i] = item.ID
	}
	all, err := s.readAutomationUsage(ctx, o, workflow, ids, false)
	if err != nil {
		return err
	}
	for i, id := range ids {
		u := all[id]
		if u.Recorded {
			items[i].Usage = &automation.HistoryUsage{Input: u.Input, Read: u.Read, Partial: u.Partial, CachePartial: u.CachePartial}
		}
	}
	return nil
}
