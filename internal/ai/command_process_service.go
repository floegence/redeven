package ai

import (
	"context"
	"errors"
	"sort"
	"strings"
	"time"

	"github.com/floegence/floret/v7/identity"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/toolnames"
	"github.com/floegence/redeven/internal/logsafe"
	"github.com/floegence/redeven/internal/session"
)

func (s *Service) commandProcessManager() *commandProcessManager {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.commandProcesses
}

type FlowerRunningCommand struct {
	AccessMode      string `json:"access_mode,omitempty"`
	ProcessID       string `json:"process_id"`
	RunID           string `json:"run_id"`
	Command         string `json:"command"`
	CommandComplete bool   `json:"command_complete"`
	StartedAtMS     int64  `json:"started_at_ms"`
	LatestSeq       int64  `json:"latest_seq"`
}

func (s *Service) RunningCommands(ctx context.Context, meta *session.Meta, threadID string) ([]FlowerRunningCommand, error) {
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	settings, err := s.threadSettingsForRead(ctx, meta, threadID)
	if err != nil {
		return nil, err
	}
	if settings == nil {
		// A Cloud conversation may be readable through the shared local catalog.
		// Its history grants no process access. Only list commands that the
		// caller can also open through the endpoint-owned process API.
		shared, err := s.sharedLocalRootForRead(ctx, meta, threadID)
		if err != nil {
			return nil, err
		}
		if shared != nil {
			return []FlowerRunningCommand{}, nil
		}
		return nil, errors.New("thread unavailable")
	}
	manager := s.commandProcessManager()
	if manager == nil {
		return nil, errors.New("terminal process manager unavailable")
	}
	return manager.runningCommands(meta.EndpointID, settings.EndpointID, threadID), nil
}

func (m *commandProcessManager) runningCommands(endpoint, catalog, threadID string) []FlowerRunningCommand {
	m.mu.Lock()
	var matches []*commandProcess
	for _, proc := range m.processes {
		if proc.endpointID == endpoint && proc.catalogEndpointID == catalog && proc.threadID == threadID {
			matches = append(matches, proc)
		}
	}
	m.mu.Unlock()
	commands := make([]FlowerRunningCommand, 0, len(matches))
	for _, proc := range matches {
		select {
		case <-proc.initialResultReady:
		default:
			continue
		}
		proc.mu.Lock()
		if proc.status == commandProcessStatusRunning && !proc.reaped {
			command, truncated := contractSafeString(proc.command, activityPayloadStringLimit)
			latest := proc.lastSeq
			if proc.captureOutput != nil {
				latest = proc.capturedSeq
			}
			commands = append(commands, FlowerRunningCommand{
				AccessMode: proc.accessMode(),
				ProcessID:  proc.id, RunID: proc.runID, Command: command, CommandComplete: !truncated,
				StartedAtMS: proc.startedAt.UnixMilli(), LatestSeq: latest,
			})
		}
		proc.mu.Unlock()
	}
	sort.Slice(commands, func(left, right int) bool {
		if commands[left].StartedAtMS == commands[right].StartedAtMS {
			return commands[left].ProcessID < commands[right].ProcessID
		}
		return commands[left].StartedAtMS < commands[right].StartedAtMS
	})
	return commands
}

func (s *Service) ReadCommandProcess(ctx context.Context, meta *session.Meta, runID string, processID string, afterSeq int64, threadIDs ...string) (*commandProcessSnapshot, error) {
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	manager := s.commandProcessManager()
	if manager == nil {
		return nil, errors.New("terminal process manager unavailable")
	}
	proc, ok := manager.Get(processID)
	if !ok || proc == nil {
		if len(threadIDs) != 1 || strings.TrimSpace(threadIDs[0]) == "" {
			return nil, errors.New("terminal process not found")
		}
		settings, err := s.threadSettingsForRead(ctx, meta, threadIDs[0])
		if err != nil || settings == nil {
			return nil, errors.New("terminal process not found")
		}
		snapshot, err := readSealedCommandOutput(ctx, s.threadRuntime, identity.ThreadID(threadIDs[0]), processID, afterSeq, commandProcessUIReadBytes)
		if err != nil {
			return nil, err
		}
		// The authorized product thread supplies endpoint ownership when a crash
		// left only Floret's pre-dispatch identity, without inventing an exit.
		if snapshot.EndpointID == "" {
			snapshot.EndpointID = settings.EndpointID
		}
		if err := validateCommandProcessAccess(meta, strings.TrimSpace(runID), snapshot); err != nil {
			return nil, err
		}
		return &snapshot, nil
	}
	before := proc.Snapshot()
	if err := validateCommandProcessAccess(meta, strings.TrimSpace(runID), before); err != nil {
		return nil, err
	}
	if len(threadIDs) > 1 || len(threadIDs) == 1 && strings.TrimSpace(threadIDs[0]) != before.ThreadID {
		return nil, errors.New("terminal process not found")
	}
	settings, err := s.threadSettingsForRead(ctx, meta, before.ThreadID)
	if err != nil || settings == nil {
		return nil, errors.New("terminal process not found")
	}
	snapshot, err := proc.ReadAfter(ctx, commandProcessReadRequest{
		ProcessID: strings.TrimSpace(processID),
		AfterSeq:  afterSeq,
		WaitMS:    commandProcessUIReadWaitMS,
		MaxBytes:  commandProcessUIReadBytes,
	})
	if err != nil {
		return nil, err
	}
	if err := validateCommandProcessAccess(meta, strings.TrimSpace(runID), snapshot); err != nil {
		return nil, err
	}
	s.logCommandOutputEncodingRepair(snapshot, "read")
	return &snapshot, nil
}

func (s *Service) WriteCommandProcess(ctx context.Context, meta *session.Meta, runID string, processID string, input string) (*commandProcessSnapshot, error) {
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	if len(input) > 200_000 {
		return nil, errors.New("input too large")
	}
	manager := s.commandProcessManager()
	if manager == nil {
		return nil, errors.New("terminal process manager unavailable")
	}
	proc, ok := manager.Get(processID)
	if !ok || proc == nil {
		return nil, errors.New("terminal process not found")
	}
	before := proc.Snapshot()
	if err := validateCommandProcessAccess(meta, strings.TrimSpace(runID), before); err != nil {
		return nil, err
	}
	if s == nil || s.threadsDB == nil {
		return nil, errors.New("terminal process write authority is unavailable")
	}
	boundary := s.workspaceGrants.boundary(firstNonEmptyString(proc.permissionThread, before.ThreadID))
	if !boundary.TryRLock() {
		return nil, ErrThreadBusy
	}
	defer boundary.RUnlock()
	before = proc.Snapshot()
	if err := validateCommandProcessAccess(meta, strings.TrimSpace(runID), before); err != nil {
		return nil, err
	}
	if err := s.threadsDB.RequireThreadSettingsWritable(ctxOrBackground(ctx), before.EndpointID, before.ThreadID); err != nil {
		return nil, err
	}
	settings, err := s.threadsDB.GetThreadSettings(ctxOrBackground(ctx), before.EndpointID, before.ThreadID)
	if err != nil {
		return nil, err
	}
	owner := workspaceOwner{endpoint: meta.EndpointID, thread: before.ThreadID, namespace: meta.NamespacePublicID, user: meta.UserPublicID, channel: meta.ChannelID, cwd: proc.owner.cwd}
	if settings == nil || !proc.permitsInput(FlowerPermissionType(settings.PermissionType), owner, &s.workspaceGrants) {
		return nil, errors.New("terminal input unavailable for a different access scope")
	}
	snapshot, err := proc.Write(input)
	s.logCommandOutputEncodingRepair(snapshot, "write")
	if err != nil {
		return &snapshot, err
	}
	return &snapshot, nil
}

func (s *Service) TerminateCommandProcess(ctx context.Context, meta *session.Meta, runID string, processID string, expectedThread ...string) (*commandProcessSnapshot, error) {
	if err := requireRWX(meta); err != nil {
		return nil, err
	}
	manager := s.commandProcessManager()
	if manager == nil {
		return nil, errors.New("terminal process manager unavailable")
	}
	proc, ok := manager.Get(processID)
	if !ok || proc == nil {
		return nil, errors.New("terminal process not found")
	}
	before := proc.Snapshot()
	if err := validateCommandProcessAccess(meta, strings.TrimSpace(runID), before); err != nil {
		return nil, err
	}
	if len(expectedThread) > 1 || len(expectedThread) == 1 && expectedThread[0] != before.ThreadID {
		return nil, errors.New("terminal process not found")
	}
	settings, err := s.threadSettingsForRead(ctx, meta, before.ThreadID)
	if err != nil {
		return nil, err
	}
	if settings == nil || settings.EndpointID != proc.catalogEndpointID {
		return nil, errors.New("terminal process not found")
	}
	if err := s.requireEndpointThreadAuthority(ctx, settings.EndpointID, before.ThreadID); err != nil {
		return nil, err
	}
	snapshot, err := proc.Terminate(ctx)
	s.logCommandOutputEncodingRepair(snapshot, "terminate")
	if err != nil {
		return &snapshot, err
	}
	return &snapshot, nil
}

func (s *Service) logCommandOutputEncodingRepair(snapshot commandProcessSnapshot, source string) {
	if s == nil || s.log == nil || !snapshot.outputUTF8Repaired {
		return
	}
	s.log.Debug(
		"ai: normalized invalid UTF-8 in terminal output",
		"source", logsafe.Text(source, 32),
		"endpoint_id", logsafe.Text(snapshot.EndpointID, 256),
		"thread_id", logsafe.Text(snapshot.ThreadID, 256),
		"run_id", logsafe.Text(snapshot.RunID, 256),
		"process_id", logsafe.Text(snapshot.ProcessID, 256),
		"first_seq", snapshot.FirstSeq,
		"last_seq", snapshot.LastSeq,
		"total_bytes", snapshot.TotalBytes,
	)
}

func validateCommandProcessAccess(meta *session.Meta, runID string, snapshot commandProcessSnapshot) error {
	if meta == nil {
		return errors.New("invalid session")
	}
	if strings.TrimSpace(snapshot.EndpointID) != strings.TrimSpace(meta.EndpointID) {
		return errors.New("terminal process not found")
	}
	if runID != "" && strings.TrimSpace(snapshot.RunID) != runID {
		return errors.New("terminal process not found")
	}
	return nil
}

func (s *Service) persistTimeout() time.Duration {
	if s == nil || s.persistOpTO <= 0 {
		return defaultPersistOpTimeout
	}
	return s.persistOpTO
}

// Callers select a complete-chunk output frame before projecting Activity.
// Display text is bounded separately without changing execution arguments.
func commandProcessActivity(snapshot commandProcessSnapshot) *fltools.ActivityPresentation {
	snapshot.Command, _ = contractSafeString(snapshot.Command, activityPayloadStringLimit)
	payload := commandProcessResultPayload(snapshot)
	activity := contractSafeActivityPresentationForTool(toolnames.CommandRun, &fltools.ActivityPresentation{
		Description: activityPresentationDescription(snapshot.Description),
		Renderer:    fltools.ActivityRendererTerminal,
		Chips: []fltools.ActivityChip{
			{Kind: "tool", Label: "shell", Tone: "neutral"},
			{Kind: "process", Label: "process", Value: snapshot.ProcessID, Tone: "quiet"},
		},
		Payload: activityPayloadForRenderer(fltools.ActivityRendererTerminal, payload),
	})
	markNetworkObservation(activity, string(snapshot.NetworkError))
	return activity
}

func markNetworkObservation(activity *fltools.ActivityPresentation, code string) {
	if activity != nil && code != "" {
		activity.Chips = append(activity.Chips, fltools.ActivityChip{Kind: "network_error", Label: "Sandbox network", Value: code})
	}
}
