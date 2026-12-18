package ai

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
)

func computerEvidenceFixture() (flruntime.ThreadView, flruntime.ThreadInteraction) {
	source := flruntime.ThreadItem{ID: "result", TurnID: "turn", RunID: "run", Kind: flruntime.ThreadItemTool,
		Activity: &observation.ActivityItem{ToolID: "blocked", ToolName: "computer_capture_screenshot", Status: observation.ActivityStatusError, Presentation: &fltools.ActivityPresentation{
			Renderer: fltools.ActivityRendererStructured, Label: "Capture the page",
			Chips:      []fltools.ActivityChip{{Kind: "computer_assistance", Value: "login"}},
			TargetRefs: []fltools.ActivityTargetRef{{Kind: "computer_control", ResourceRef: "target"}, {Kind: "computer_target", ResourceRef: "target"}},
		}}}
	interaction := flruntime.ThreadInteraction{ID: "ask", TurnID: "turn", RunID: "run", Kind: flruntime.ThreadInteractionInput, ToolCallID: "ask-login",
		Input: &flruntime.InputPresentation{ReasonCode: "missing_external_input", RequiredFromUser: []string{"ready"}, EvidenceRefs: []string{"blocked"}, Questions: []flruntime.InputQuestion{{ID: "ready", Prompt: "Complete sign-in on the page", Kind: "select", Options: []string{"Continue"}}}}}
	return flruntime.ThreadView{ThreadID: "thread", Items: []flruntime.ThreadItem{source}, Interactions: []flruntime.ThreadInteraction{interaction}}, interaction
}

func TestComputerInputEvidenceUsesOneCanonicalSource(t *testing.T) {
	for _, variant := range []string{"independent", "legacy", "missing", "partially-missing", "wrong-turn", "duplicate", "target-ambiguity", "stale", "words-only", "inspection"} {
		t.Run(variant, func(t *testing.T) {
			view, interaction := computerEvidenceFixture()
			switch variant {
			case "legacy":
				interaction.ID = "tool-input:result"
				interaction.ToolCallID = "blocked"
				interaction.Input.EvidenceRefs = nil
			case "missing":
				interaction.Input.EvidenceRefs = []string{"unavailable"}
			case "partially-missing":
				interaction.Input.EvidenceRefs = []string{"blocked", "missing"}
			case "wrong-turn":
				view.Items[0].TurnID = "other"
			case "duplicate":
				interaction.Input.EvidenceRefs = []string{"blocked", "blocked"}
			case "target-ambiguity":
				p := view.Items[0].Activity.Presentation
				p.TargetRefs = append(p.TargetRefs, fltools.ActivityTargetRef{Kind: "computer_control", ResourceRef: "other"})
			case "stale":
				next := view.Items[0]
				next.ID = "new"
				next.Activity = &observation.ActivityItem{ToolID: "next", ToolName: "computer_observe", Presentation: &fltools.ActivityPresentation{TargetRefs: []fltools.ActivityTargetRef{{Kind: "computer_target", ResourceRef: "target"}}}}
				view.Items = append(view.Items, next)
			case "words-only":
				interaction.Input.EvidenceRefs = nil
				interaction.Input.Summary = "computer_control target https://example.test"
			case "inspection":
				view.Items[0].Activity.Presentation.Chips[0].Value = "inspection"
			}
			evidence := resolveComputerInputEvidence(view, interaction)
			valid := variant == "independent" || variant == "legacy"
			if (evidence != nil) != valid {
				t.Fatalf("evidence=%+v valid=%t", evidence, valid)
			}
			if valid && (evidence.call.TargetID != "target" || evidence.call.ThreadID != "thread" || evidence.call.TurnID != "turn" || evidence.kind != "login") {
				t.Fatalf("lost canonical provenance: %+v", evidence)
			}
		})
	}
}

func TestDesktopSetupEvidenceRequiresCurrentExactBlockedCall(t *testing.T) {
	for _, variant := range []string{"current", "wrong-target", "duplicate", "stale", "wrong-turn"} {
		t.Run(variant, func(t *testing.T) {
			view, interaction := computerEvidenceFixture()
			presentation := view.Items[0].Activity.Presentation
			presentation.Chips[0].Value = "desktop_setup"
			presentation.TargetRefs = []fltools.ActivityTargetRef{{Kind: "computer_desktop_setup", ResourceRef: "xvfb-main"}, {Kind: "computer_target", ResourceRef: "xvfb-main"}}
			switch variant {
			case "wrong-target":
				presentation.TargetRefs[0].ResourceRef = "other"
			case "duplicate":
				presentation.TargetRefs = append(presentation.TargetRefs, presentation.TargetRefs[0])
			case "stale":
				view.Items = append(view.Items, flruntime.ThreadItem{TurnID: interaction.TurnID, Activity: &observation.ActivityItem{ToolName: "computer_observe", Presentation: &fltools.ActivityPresentation{TargetRefs: []fltools.ActivityTargetRef{{Kind: "computer_target", ResourceRef: "xvfb-main"}}}}})
			case "wrong-turn":
				view.Items[0].TurnID = "other"
			}
			evidence := resolveComputerInputEvidence(view, interaction)
			if (evidence != nil) != (variant == "current") {
				t.Fatalf("evidence = %+v", evidence)
			}
			if evidence != nil {
				if evidence.kind != "desktop_setup" || evidence.call.TargetID != "xvfb-main" {
					t.Fatalf("wrong evidence: %+v", evidence)
				}
				if _, control, err := computerControlCall(view, interaction); control || err != nil {
					t.Fatal("setup incorrectly acquired private control")
				}
			}
		})
	}
}

func TestComputerEvidenceProjectionPreservesIndependentQuestions(t *testing.T) {
	view, _ := computerEvidenceFixture()
	wire, err := flowerCurrentJSON(view)
	if err != nil {
		t.Fatal(err)
	}
	var decoded struct {
		Interactions []struct {
			ComputerAssistance *ComputerInputAssistance     `json:"computer_assistance"`
			Input              *flruntime.InputPresentation `json:"input"`
		} `json:"interactions"`
	}
	if err := json.Unmarshal(wire, &decoded); err != nil {
		t.Fatal(err)
	}
	if len(decoded.Interactions) != 1 || decoded.Interactions[0].ComputerAssistance == nil || decoded.Interactions[0].ComputerAssistance.ToolCallID != "blocked" || decoded.Interactions[0].Input.Questions[0].ID != "ready" || decoded.Interactions[0].Input.EvidenceRefs[0] != "blocked" {
		t.Fatalf("projection=%s", wire)
	}
}

func TestFlowerComputerEvidenceReadsOnlyBoundedSafetyFacts(t *testing.T) {
	for _, variant := range []string{"current", "superseded", "moving-path", "canceled", "ambiguous"} {
		t.Run(variant, func(t *testing.T) {
			full, interaction := computerEvidenceFixture()
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			if variant == "canceled" {
				cancel()
			}
			reads := 0
			scope := threadquery.Scope{Authority: "reader", ThreadIDs: []identity.ThreadID{full.ThreadID}}
			svc := Service{threadRuntime: computerLinkRuntime{read: func(ctx context.Context, actual threadquery.Scope, input flruntime.ThreadReadingToolLinkInput) (flruntime.ThreadReadingToolLinks, error) {
				if err := ctx.Err(); err != nil {
					return flruntime.ThreadReadingToolLinks{}, err
				}
				reads++
				if input.Generation != 2 || input.Revision != 7 || actual.Authority != scope.Authority || input.ThreadID != full.ThreadID || input.TurnID != interaction.TurnID {
					t.Fatalf("wrong publication: %+v", input)
				}
				if input.CallID == "blocked" {
					match := flruntime.ThreadReadingToolLink{ItemID: "result", CallID: input.CallID, ToolName: "computer_observe", TurnID: interaction.TurnID, RunID: interaction.RunID, CanonicalOrdinal: 3,
						Chips: []flruntime.ThreadReadingToolChip{{Kind: "computer_assistance", Value: "login"}}, Targets: []flruntime.ThreadReadingToolTarget{{Kind: "computer_control", ResourceRef: "target"}}}
					result := flruntime.ThreadReadingToolLinks{Matches: []flruntime.ThreadReadingToolLink{match}}
					if variant == "ambiguous" {
						match.ItemID = "duplicate"
						result.Matches = append(result.Matches, match)
					}
					return result, nil
				}
				if input.TargetKind != "computer_target" || input.ResourceRef != "target" {
					t.Fatal(input)
				}
				if variant == "moving-path" {
					return flruntime.ThreadReadingToolLinks{}, threadquery.ErrCursorInvalid
				}
				if variant == "superseded" {
					return flruntime.ThreadReadingToolLinks{LatestTargetOrdinal: 100003}, nil
				}
				return flruntime.ThreadReadingToolLinks{}, nil
			}}}
			view, err := svc.flowerHistoryComputerEvidence(ctx, scope, full, &FlowerHistoryWindow{ReadingGeneration: 2, PublicationRevision: 7})
			if variant == "moving-path" {
				if !errors.Is(err, threadquery.ErrCursorInvalid) {
					t.Fatal(err)
				}
				return
			}
			if variant == "canceled" {
				if !errors.Is(err, context.Canceled) {
					t.Fatal(err)
				}
				return
			}
			want := 2
			if variant == "ambiguous" {
				want = 1
			}
			if err != nil || reads != want {
				t.Fatalf("reads=%d err=%v", reads, err)
			}
			if (view.lookup(interaction) != nil) != (variant == "current") {
				t.Fatal("lost ordered supersession semantics")
			}
		})
	}
}

type computerLinkRuntime struct {
	flruntime.ThreadService
	read func(context.Context, threadquery.Scope, flruntime.ThreadReadingToolLinkInput) (flruntime.ThreadReadingToolLinks, error)
}

func (r computerLinkRuntime) ReadPublishedToolLinks(ctx context.Context, scope threadquery.Scope, input flruntime.ThreadReadingToolLinkInput) (flruntime.ThreadReadingToolLinks, error) {
	return r.read(ctx, scope, input)
}

func TestComputerBrowserShortcutExpiresAfterSuccessfulSelection(t *testing.T) {
	full, interaction := computerEvidenceFixture()
	interaction.Input.EvidenceRefs = nil
	full.Items = nil
	for _, test := range []struct {
		system, managed, selected uint64
		want                      string
	}{
		{3, 0, 0, "system"}, {0, 3, 0, "managed"}, {3, 4, 5, ""}, {3, 6, 5, "managed"}, {6, 0, 5, "system"},
	} {
		service := Service{threadRuntime: computerLinkRuntime{read: func(ctx context.Context, scope threadquery.Scope, input flruntime.ThreadReadingToolLinkInput) (flruntime.ThreadReadingToolLinks, error) {
			if input.TurnID != interaction.TurnID || input.Revision != 7 || input.Generation != 2 {
				t.Fatal(input)
			}
			ordinal := map[string]uint64{"system": test.system, "managed": test.managed, "selected": test.selected}[input.ResourceRef]
			return flruntime.ThreadReadingToolLinks{LatestTargetOrdinal: ordinal}, nil
		}}}
		evidence, err := service.flowerHistoryComputerEvidence(t.Context(), threadquery.Scope{}, full, &FlowerHistoryWindow{ReadingGeneration: 2, PublicationRevision: 7})
		if err != nil {
			t.Fatal(err)
		}
		if got := projectFlowerInteraction(interaction, evidence); got.BrowserSettings != test.want || got.ComputerAssistance != nil {
			t.Fatalf("%+v produced %q", test, got.BrowserSettings)
		}
	}
}

func TestComputerContinuationRequiresDirectUnambiguousEvidence(t *testing.T) {
	for _, variant := range []string{"direct", "cited", "mimic", "duplicate", "other-run", "secret", "multiple", "write", "installation", "conflicting-choice", "resolved"} {
		t.Run(variant, func(t *testing.T) {
			view, interaction := computerEvidenceFixture()
			interaction.ID, interaction.ToolCallID = "opaque", "blocked"
			interaction.Input.EvidenceRefs = nil
			q := &interaction.Input.Questions[0]
			q.ID, q.Prompt, q.Options = "q-12", "预算是多少？", []string{"opaque-action"}
			presentation := view.Items[0].Activity.Presentation
			presentation.Chips[0].Value = "connection"
			presentation.TargetRefs = []fltools.ActivityTargetRef{{Kind: "computer_browser_source", ResourceRef: "system"}}
			switch variant {
			case "cited":
				interaction.ID, interaction.ToolCallID, interaction.Input.EvidenceRefs = "tool-input:looks-real", "model", []string{"blocked"}
			case "mimic":
				interaction.ID, interaction.ToolCallID = "tool-input:looks-real", "model"
			case "duplicate":
				q.Options = []string{"decline", "opaque-action"}
			case "other-run":
				interaction.RunID = "different"
			case "secret":
				q.Secret = true
			case "multiple":
				interaction.Input.Questions = append(interaction.Input.Questions, flruntime.InputQuestion{ID: "second", Kind: "write"})
			case "write":
				q.Kind, q.Options = "write", nil
			case "conflicting-choice":
				q.Choices = []flruntime.InputChoice{{Value: "different"}}
			case "installation":
				presentation.Chips[0].Value = "installation"
			case "resolved":
				interaction.Resolved = true
			}
			got := projectFlowerInteraction(interaction, &FlowerComputerEvidence{ThreadView: view}).ComputerAssistance
			if variant == "direct" {
				if got == nil || got.Continuation == nil || got.Continuation.Value != "opaque-action" || got.Continuation.QuestionID != "q-12" {
					t.Fatalf("missing action: %+v", got)
				}
			} else if got != nil && got.Continuation != nil {
				t.Fatalf("unexpected action: %+v", got)
			}
			if variant == "cited" && (got == nil || got.Kind != "connection") {
				t.Fatal("lost cited assistance")
			}
		})
	}
}

func TestComputerCitedBrowserFailureExpiresAfterSelection(t *testing.T) {
	for _, source := range []string{"system", "managed"} {
		for _, selected := range []uint64{2, 4} {
			full, interaction := computerEvidenceFixture()
			service := Service{threadRuntime: computerLinkRuntime{read: func(ctx context.Context, scope threadquery.Scope, input flruntime.ThreadReadingToolLinkInput) (flruntime.ThreadReadingToolLinks, error) {
				if input.CallID == "blocked" {
					match := flruntime.ThreadReadingToolLink{ItemID: "result", CallID: input.CallID, ToolName: "computer_select_target", TurnID: interaction.TurnID, RunID: interaction.RunID, CanonicalOrdinal: 3,
						Targets: []flruntime.ThreadReadingToolTarget{{Kind: "computer_browser_source", ResourceRef: source}}}
					if source == "system" {
						match.Chips = []flruntime.ThreadReadingToolChip{{Kind: "computer_assistance", Value: "connection"}}
					}
					return flruntime.ThreadReadingToolLinks{Matches: []flruntime.ThreadReadingToolLink{match}}, nil
				}
				if input.TargetKind != "computer_browser_ready" || input.ResourceRef != "selected" || input.TurnID != interaction.TurnID || input.CallID != "" {
					t.Fatal(input)
				}
				return flruntime.ThreadReadingToolLinks{LatestTargetOrdinal: selected}, nil
			}}}
			evidence, err := service.flowerHistoryComputerEvidence(t.Context(), threadquery.Scope{}, full, &FlowerHistoryWindow{ReadingGeneration: 2, PublicationRevision: 7})
			if err != nil {
				t.Fatal(err)
			}
			got := projectFlowerInteraction(interaction, evidence)
			if selected > 3 {
				if got.BrowserSettings != "" || got.ComputerAssistance != nil {
					t.Errorf("stale %s settings: %+v", source, got)
				}
			} else if source == "system" {
				if got.ComputerAssistance == nil || got.ComputerAssistance.Kind != "connection" || got.ComputerAssistance.Continuation != nil {
					t.Fatalf("invalid assistance: %+v", got)
				}
			} else if got.BrowserSettings != source || got.ComputerAssistance != nil {
				t.Errorf("missing %s shortcut: %+v", source, got)
			}
		}
	}
}
