package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/floret/v7/identity"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/session"
)

// Terminal decisions are always bound to the failed execution on screen.
type RetryThreadRequest struct {
	TurnID   identity.TurnID      `json:"turn_id,omitempty"`
	RunID    identity.RunID       `json:"run_id,omitempty"`
	Terminal *TerminalRetryChoice `json:"terminal,omitempty"`
	Report   *WorkerReportRetry   `json:"worker_report,omitempty"`
}

type WorkerReportRetry struct {
	ModelID          string `json:"model_id"`
	SettingsRevision int64  `json:"settings_revision"`
}

type TerminalRetryChoice struct {
	Mode     string `json:"mode"`
	Terminal string `json:"terminal_ref,omitempty"`
	Input    bool   `json:"input,omitempty"`
}

func (r RetryThreadRequest) Valid() bool {
	if r.TurnID == "" || r.RunID == "" {
		return r.TurnID == "" && r.RunID == "" && r.Terminal == nil && r.Report == nil
	}
	if r.Report != nil {
		return r.Terminal == nil && strings.TrimSpace(r.Report.ModelID) != "" && r.Report.SettingsRevision > 0
	}
	c := r.Terminal
	return c == nil || c.Mode == "without" && c.Terminal == "" && !c.Input || c.Mode == "share" && strings.TrimSpace(c.Terminal) != ""
}

type TerminalRetryTarget struct {
	Terminal string `json:"terminal_ref"`
	Title    string `json:"title"`
	Original bool   `json:"original"`
	Input    bool   `json:"input"`
}

// A prompt grants no access. Recheck the selected session under the same
// admission lock used for changes to the thread's permission mode.
type TerminalRetryRequired struct {
	TurnID  identity.TurnID       `json:"turn_id"`
	RunID   identity.RunID        `json:"run_id"`
	Reason  string                `json:"reason"`
	Targets []TerminalRetryTarget `json:"targets"`
}

func (e *TerminalRetryRequired) Error() string {
	return "Choose a terminal to share again or retry without sharing."
}
func (e *TerminalRetryRequired) Unwrap() error { return ErrTerminalShareUnavailable }

func (b *terminalSharing) retryChoices(ctx context.Context, meta *session.Meta, thread string, original TerminalShareIntent, mode FlowerPermissionType, target RetryThreadRequest) *TerminalRetryRequired {
	prompt := &TerminalRetryRequired{TurnID: target.TurnID, RunID: target.RunID, Reason: "unavailable", Targets: []TerminalRetryTarget{}}
	if b == nil || !liveInteractivePrincipal(meta) || sandboxedPermission(mode) {
		prompt.Reason = "permission"
		return prompt
	}
	candidates := b.host.SharedTerminalCandidates(ctx, meta, original.Project)
	b.mu.Lock()
	b.forgetClosedLocked()
	for _, candidate := range candidates {
		id := candidate.ID
		busy := b.busyLocked(terminalLink{meta.PersonalOwner(), original.Project, id}, thread)
		if id == original.Terminal {
			prompt.Reason = "available"
			if busy {
				prompt.Reason = "busy"
			}
		}
		if !busy {
			prompt.Targets = append(prompt.Targets, TerminalRetryTarget{Terminal: id, Title: candidate.Title, Original: id == original.Terminal, Input: original.Input && mode != FlowerPermissionReadonly && candidate.Keyboard})
		}
	}
	b.mu.Unlock()
	slices.SortFunc(prompt.Targets, func(a, b TerminalRetryTarget) int {
		if a.Original != b.Original {
			if a.Original {
				return -1
			}
			return 1
		}
		if a.Title != b.Title {
			return strings.Compare(a.Title, b.Title)
		}
		return strings.Compare(a.Terminal, b.Terminal)
	})
	return prompt
}

// stageRetry reads the most recent receipt, including historical preparation
// failures. Nothing in that receipt or the error message is a live grant.
func (s *Service) stageRetry(ctx context.Context, meta *session.Meta, db *threadstore.Store, authority *threadstore.ExecutionAuthority, target RetryThreadRequest) (*terminalStart, error) {
	var frozen frozenExecutionConfig
	if authority.ExecutionConfigJSON != "" {
		if err := json.Unmarshal([]byte(authority.ExecutionConfigJSON), &frozen); err != nil {
			return nil, err
		}
	}
	if target.Report != nil {
		if err := s.prepareWorkerReportRetry(ctx, meta, db, authority, frozen, *target.Report); err != nil {
			return nil, err
		}
		return nil, s.persistExecutionAuthorityRecord(ctx, authority, authority.RequestKey, "")
	}
	original := frozen.TerminalShare
	if original == nil {
		if target.Terminal != nil {
			return nil, ErrRunChanged
		}
		// A rejected retry has no turn. It must never shadow the failed
		// turn's original receipt while admission is still pending.
		return nil, s.persistExecutionAuthorityRecord(ctx, authority, authority.RequestKey, "")
	}
	if frozen.Plugin != nil || frozen.Options.NoUserInteraction || frozen.SubmissionMode != "steer" || frozen.PersonalOwner != nil && *frozen.PersonalOwner != meta.PersonalOwner() {
		return nil, ErrThreadContinuationRetryUnavailable
	}
	req := SendUserTurnRequest{ThreadID: authority.ThreadID, ClientRequestID: authority.RequestKey, Options: frozen.Options, Model: frozen.Model, SubmissionMode: frozen.SubmissionMode, TerminalShare: original}
	if err := s.validateTerminalScope(ctx, meta, req.ThreadID, req); err != nil {
		return nil, err
	}
	storage, err := s.writableThreadStorage(ctx, meta, req.ThreadID)
	if err != nil {
		return nil, err
	}
	settings, err := db.GetThreadSettings(ctx, storage, req.ThreadID)
	if err != nil {
		return nil, err
	}
	if settings == nil || settings.ParentThreadID != "" || settings.SideOfThreadID != "" {
		return nil, ErrThreadContinuationRetryUnavailable
	}
	mode, err := threadPermissionType(settings)
	if err != nil {
		return nil, err
	}
	authority.PermissionType = permissionTypeString(mode)
	choice := target.Terminal
	if choice != nil && choice.Mode == "without" {
		// Only the new request loses its attachment. Never mutate its source.
		frozen.TerminalShare = nil
		frozen.WithoutTerminal = true
		frozen.Options.PermissionType = authority.PermissionType
		raw, err := json.Marshal(frozen)
		if err != nil {
			return nil, err
		}
		authority.ExecutionConfigJSON = string(raw)
		return nil, s.persistExecutionAuthorityRecord(ctx, authority, authority.RequestKey, "")
	}
	prompt := s.sharing.retryChoices(ctx, meta, req.ThreadID, *original, mode, target)
	if choice == nil || !slices.ContainsFunc(prompt.Targets, func(t TerminalRetryTarget) bool { return t.Terminal == choice.Terminal && (!choice.Input || t.Input) }) {
		return nil, prompt
	}
	req.TerminalShare = &TerminalShareIntent{Terminal: choice.Terminal, Project: original.Project, Input: choice.Input}
	req.Options.PermissionType = authority.PermissionType
	pending, err := s.stageThreadRequest(ctx, meta, req, nil, mode)
	if errors.Is(err, ErrTerminalShareUnavailable) {
		return nil, s.sharing.retryChoices(ctx, meta, req.ThreadID, *original, mode, target)
	}
	if err != nil {
		return nil, err
	}
	// The live admission already stored its own config. Bind only the new
	// TurnID on acknowledgment, never overwrite it with the old intent.
	authority.ExecutionConfigJSON = ""
	return pending, nil
}
