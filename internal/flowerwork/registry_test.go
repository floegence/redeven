package flowerwork

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/session"
)

func TestBindingHasOneAuthoritativeOwner(t *testing.T) {
	r := New()
	a := func(kind string) Adapter {
		return AdapterFunc(func(_ context.Context, _ *session.Meta, thread string) (*Resolved, error) {
			return &Resolved{Binding: Binding{Kind: kind, ThreadID: thread}}, nil
		})
	}
	if err := r.Register("workflow", a("workflow")); err != nil {
		t.Fatal(err)
	}
	if err := r.Register("workflow", a("workflow")); err == nil {
		t.Fatal("duplicate accepted")
	}
	if _, err := r.Resolve(t.Context(), &session.Meta{}, "thread"); err != nil {
		t.Fatal(err)
	}
	if err := r.Register("plugin", a("plugin")); err != nil {
		t.Fatal(err)
	}
	if _, err := r.Resolve(t.Context(), &session.Meta{}, "thread"); !errors.Is(err, ErrUnavailable) {
		t.Fatal("ambiguous binding accepted", err)
	}
}
func TestFailedAdapterDoesNotDowngradeToOrdinaryWork(t *testing.T) {
	r := New()
	want := errors.New("owner storage unavailable")
	_ = r.Register("flow", AdapterFunc(func(context.Context, *session.Meta, string) (*Resolved, error) { return nil, want }))
	if _, err := r.Resolve(t.Context(), &session.Meta{}, "thread"); !errors.Is(err, want) {
		t.Fatal(err)
	}
}

func TestProfileExposesOnlyDeclaredToolSurface(t *testing.T) {
	profile := Profile{ToolNames: []string{"automation_read_context", "automation_submit_result"}}
	for _, name := range []string{"automation_read_definition", "automation_save_definition", "plugin_author_build", "terminal.exec"} {
		if profile.AllowsTool(name) {
			t.Fatal("undeclared tool", name)
		}
	}
	if !profile.AllowsTool("automation_read_context") {
		t.Fatal("declared tool missing")
	}
	author := Profile{ToolPrefixes: []string{"plugin_author_"}}
	if !author.AllowsTool("plugin_author_build") || author.AllowsTool("tessiven_save_canvas") {
		t.Fatal("namespace crossover")
	}
}

func TestResultContractPreservesDiscussionAndDomainValidation(t *testing.T) {
	discussion := ResultContract{Kind: "artifact"}
	if err := discussion.Validate(nil, func(json.RawMessage) error { return nil }); err != nil {
		t.Fatal(err)
	}
	required := ResultContract{Kind: "node-result", Required: true}
	if err := required.Validate(nil, nil); !errors.Is(err, ErrResultRequired) {
		t.Fatalf("missing result: %v", err)
	}
	invalid := errors.New("invalid domain result")
	calls := 0
	if err := required.Validate([]byte(`{}`), func(json.RawMessage) error { calls++; return invalid }); !errors.Is(err, invalid) || calls != 1 {
		t.Fatalf("domain validator: calls=%d err=%v", calls, err)
	}
}

func TestResultGuidanceDescribesDomainRequirements(t *testing.T) {
	optional := ResultContract{Kind: "artifact", SubmissionTool: "publish", Description: "Publication validates the package."}
	if got := optional.Guidance(); got != "Result contract: artifact. Submission tool: publish. Publication validates the package." {
		t.Fatalf("optional result acquired a task policy: %q", got)
	}
	required := optional
	required.Required = true
	if !strings.Contains(required.Guidance(), "A structured result is required before this work can succeed.") {
		t.Fatal("required publication contract disappeared")
	}
}

func TestBindingRejectsWrongKindAndThread(t *testing.T) {
	for _, binding := range []Binding{{Kind: "other", ThreadID: "thread"}, {Kind: "work", ThreadID: "other"}} {
		r := New()
		if err := r.Register("work", AdapterFunc(func(context.Context, *session.Meta, string) (*Resolved, error) {
			return &Resolved{Binding: binding}, nil
		})); err != nil {
			t.Fatal(err)
		}
		if _, err := r.Resolve(t.Context(), &session.Meta{}, "thread"); !errors.Is(err, ErrUnavailable) {
			t.Fatalf("wrong ownership: %v", err)
		}
	}
}
