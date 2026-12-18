package ai

import (
	"errors"
	"slices"
	"strings"

	"github.com/floegence/floret/v7/observation"
	flruntime "github.com/floegence/floret/v7/runtime"
)

// Blocked operations report facts. Only the Agent may request input in a later
// user_ask call; an unsuccessful capture never becomes a successful question.
func computerBlockedExecution(call TargetToolCall, target TargetDescriptor, safety InteractionSafetyDecision, observed ...TargetToolResult) (toolExecutionOutput, error) {
	safety.ActionID, safety.Level = call.ToolCallID, "takeover"
	safety.SafeToCapture, safety.SafeToSendToModel = false, false
	result := TargetToolResult{TargetID: target.ID, TargetName: target.DisplayName, ExecutionLocation: target.Locality, Safety: &safety,
		Result: map[string]any{"action_executed": false, "code": "TAKEOVER_REQUIRED"}}
	if len(observed) == 1 {
		if payload, ok := observed[0].Result.(map[string]any); ok {
			if progress := computerInputProgress(payload["input_progress"]); len(progress) > 0 {
				result.Result.(map[string]any)["input_progress"] = progress
			}
			for _, key := range []string{"action_executed", "completed_actions", "operations", "observation_stage"} {
				if value, exists := payload[key]; exists {
					result.Result.(map[string]any)[key] = value
				}
			}
		}
		if observed[0].ExecutionLocation != "" {
			result.ExecutionLocation = observed[0].ExecutionLocation
		}
	}
	return toolExecutionOutput{TargetID: target.ID, Payload: targetToolResultPayload(result, target.ID, target)},
		&targetToolPolicyError{code: "interaction_takeover_required", tool: call.ToolName, target: target.ID, safety: &safety}
}

func computerAssistanceKind(safety InteractionSafetyDecision) string {
	switch {
	case safety.RequiredOrigin != "" || safety.RequiredApp != "" || slices.Contains(safety.ReasonCodes, "foreground_permission"):
		return "access"
	case slices.Contains(safety.ReasonCodes, "captcha"):
		return "captcha"
	case slices.Contains(safety.ReasonCodes, "otp"):
		return "verification"
	case slices.Contains(safety.ReasonCodes, "login"):
		return "login"
	case slices.Contains(safety.ReasonCodes, "secret_input"):
		return "private_input"
	case slices.Contains(safety.ReasonCodes, "prompt_injection"):
		return "untrusted_content"
	case slices.Contains(safety.ReasonCodes, "user_control"), slices.Contains(safety.ReasonCodes, "target_focus_changed"), slices.Contains(safety.ReasonCodes, "input_monitor_unavailable"):
		return "paused"
	default:
		return "inspection"
	}
}

func computerRecoveryAllowsTool(toolName string) bool {
	switch strings.TrimSpace(toolName) {
	case "computer_list_targets", "computer_select_target", "computer_observe", "computer_capture_screenshot":
		return true
	default:
		return false
	}
}

// This is the only computer input provenance resolver. Evidence is an exact tool
// call ID in this Turn, never a title, question, URL or authorization credential.
// Released tool-origin input uses its canonical ToolCallID through this same path.
type computerInputEvidence struct {
	continuation *ComputerInputContinuation
	kind         string
	call         TargetToolCall
	activity     *observation.ActivityItem
	ordinal      uint64
}

type FlowerComputerEvidence struct {
	// Settings links are display-only and never participate in lookup or grants.
	browserSettings  map[string]string
	browserSelection map[string]uint64
	view             *computerView
	flruntime.ThreadView
	latest map[computerTurnTarget]uint64
}

type computerTurnTarget struct{ turn, target string }

func (source *FlowerComputerEvidence) lookup(interaction flruntime.ThreadInteraction) *computerInputEvidence {
	evidence := resolveComputerInputEvidence(source.ThreadView, interaction)
	if evidence != nil && evidence.kind == "connection" && source.browserSelection[interaction.TurnID.String()] > evidence.ordinal {
		return nil
	}
	if evidence != nil && source.latest[computerTurnTarget{interaction.TurnID.String(), evidence.call.TargetID}] > evidence.ordinal {
		return nil
	}
	return evidence
}

// A direct request must resolve its own call to a Computer activity in the
// exact run. A model citation may locate assistance but can never own an action.
func computerInputReferences(interaction flruntime.ThreadInteraction) ([]string, bool) {
	if len(interaction.Input.EvidenceRefs) > 0 {
		return interaction.Input.EvidenceRefs, false
	}
	if interaction.ToolCallID == "" || interaction.RunID == "" || interaction.TurnID == "" {
		return nil, false
	}
	return []string{interaction.ToolCallID}, true
}

func resolveComputerInputEvidence(view flruntime.ThreadView, interaction flruntime.ThreadInteraction) *computerInputEvidence {
	if interaction.Kind != flruntime.ThreadInteractionInput || interaction.Input == nil {
		return nil
	}
	refs, direct := computerInputReferences(interaction)
	var found *computerInputEvidence
	foundIndex := -1
	for _, ref := range refs {
		matched := false
		for index, item := range view.Items {
			activity := item.Activity
			if item.TurnID != interaction.TurnID || activity == nil || activity.ToolID != ref || !isComputerUseTool(activity.ToolName) || activity.Presentation == nil {
				continue
			}
			if direct && item.RunID != interaction.RunID {
				continue
			}
			matched = true
			if found != nil {
				return nil
			}
			evidence := &computerInputEvidence{activity: activity, ordinal: item.CanonicalOrdinal, call: TargetToolCall{ThreadID: view.ThreadID.String(), TurnID: interaction.TurnID.String(), RunID: interaction.RunID.String(), ToolCallID: ref}}
			for _, chip := range activity.Presentation.Chips {
				if chip.Kind != "computer_assistance" {
					continue
				}
				switch chip.Value {
				case "access", "captcha", "verification", "login", "private_input", "untrusted_content", "paused", "connection", "installation", "desktop_setup":
					evidence.kind = chip.Value
				case "inspection":
					if direct {
						evidence.kind = chip.Value
					}
				}
			}
			if evidence.kind == "" {
				continue
			}
			for _, target := range activity.Presentation.TargetRefs {
				if evidence.kind == "desktop_setup" && target.Kind == "computer_desktop_setup" && target.ResourceRef == "xvfb-main" {
					if evidence.call.TargetID != "" {
						return nil
					}
					evidence.call.TargetID = target.ResourceRef
				}
				if target.Kind == "computer_control" && target.ResourceRef != "" {
					if evidence.kind == "desktop_setup" {
						return nil
					}
					if evidence.call.TargetID != "" {
						return nil
					}
					evidence.call.TargetID = target.ResourceRef
				}
			}
			if evidence.kind != "connection" && evidence.kind != "installation" && evidence.call.TargetID == "" {
				return nil
			}
			found, foundIndex = evidence, index
		}
		if !matched {
			return nil
		}
	}
	if found == nil {
		return nil
	}
	// Later facts for this target supersede the cited blocking observation.
	for _, item := range view.Items[foundIndex+1:] {
		if item.TurnID != interaction.TurnID || item.Activity == nil || item.Activity.Presentation == nil || !isComputerUseTool(item.Activity.ToolName) {
			continue
		}
		for _, ref := range item.Activity.Presentation.TargetRefs {
			if ref.Kind == "computer_target" && ref.ResourceRef == found.call.TargetID && found.call.TargetID != "" {
				return nil
			}
		}
	}
	if direct && !interaction.Resolved {
		found.continuation = directComputerContinuation(found, interaction.Input.Questions)
	}
	return found
}

// Released control and connection tools offer one continuation. Every other
// input stays with the composer, including requests to choose an installation.
func directComputerContinuation(evidence *computerInputEvidence, questions []flruntime.InputQuestion) *ComputerInputContinuation {
	if evidence.kind != "connection" {
		if _, control, err := controlCallForEvidence(evidence); !control || err != nil {
			return nil
		}
	}
	if len(questions) != 1 {
		return nil
	}
	q := questions[0]
	if q.Kind != "select" || q.Secret || q.ID == "" || len(q.Options) != 1 || q.Options[0] == "" {
		return nil
	}
	value := q.Options[0]
	if len(q.Choices) > 0 && (len(q.Choices) != 1 || q.Choices[0].Value != value) {
		return nil
	}
	return &ComputerInputContinuation{QuestionID: q.ID, Value: value}
}

func computerControlCall(view flruntime.ThreadView, interaction flruntime.ThreadInteraction) (TargetToolCall, bool, error) {
	return controlCallForEvidence(resolveComputerInputEvidence(view, interaction))
}

func controlCallForEvidence(evidence *computerInputEvidence) (TargetToolCall, bool, error) {
	if evidence == nil || evidence.kind == "connection" || evidence.kind == "installation" || evidence.kind == "desktop_setup" {
		return TargetToolCall{}, false, nil
	}
	if evidence.call.TargetID == "" {
		return TargetToolCall{}, true, errors.New("computer control target is unavailable")
	}
	return evidence.call, true, nil
}

func computerAssistanceFromEvidence(view flruntime.ThreadView, interaction flruntime.ThreadInteraction) *ComputerInputAssistance {
	return assistanceForEvidence(resolveComputerInputEvidence(view, interaction))
}

func assistanceForEvidence(evidence *computerInputEvidence) *ComputerInputAssistance {
	if evidence == nil {
		return nil
	}
	return &ComputerInputAssistance{Continuation: evidence.continuation, Kind: evidence.kind, TargetID: evidence.call.TargetID, ToolCallID: evidence.call.ToolCallID}
}
