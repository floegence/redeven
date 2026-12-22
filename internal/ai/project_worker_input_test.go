package ai

import (
	"sync/atomic"
	"testing"

	"github.com/floegence/redeven/internal/projects"
)

func TestProjectWorkerInputReport(t *testing.T) {
	var target atomic.Pointer[workerInputNeeded]
	data := map[string]any{"reason": "No destination supplied", "missing": []string{"path"}, "effect_state": "no_change", "approve": true}
	if err := recordWorkerInput(&target, data); err != projects.ErrInvalid || target.Load() != nil {
		t.Fatal("accepted authorization", err)
	}
	delete(data, "approve")
	if err := recordWorkerInput(&target, data); err != nil {
		t.Fatal(err)
	}
	if err := recordWorkerInput(&target, data); err != projects.ErrConflict {
		t.Fatal("replaced report", err)
	}
	if got := target.Load(); got.Disposition != "needs_input" || got.Missing[0] != "path" {
		t.Fatal(got)
	}
}
