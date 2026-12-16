package ai

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/creack/pty"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
	aitools "github.com/floegence/redeven/internal/ai/tools"
	"github.com/floegence/redeven/internal/processenv"
	"github.com/floegence/redeven/internal/runtimeservice"
	"github.com/floegence/redeven/internal/sandbox"
)

const (
	terminalProcessDefaultYieldMS   = 5_000
	terminalProcessMaxYieldMS       = 30_000
	terminalProcessOutputChunkBytes = 4_000
	terminalProcessOverviewBytes    = 4_000
	terminalProcessModelReadWaitMS  = 60_000
	terminalProcessModelReadBytes   = 8_000
	terminalProcessUIReadWaitMS     = 1_000
	terminalProcessUIReadBytes      = 256_000
	terminalProcessTailCapBytes     = 1_000_000
	terminalProcessOutputDrainWait  = 45 * time.Second
	terminalProcessGroupCleanupWait = 2 * time.Second
	terminalProcessRecoveryTimeout  = 10 * time.Second
	terminalProcessMaxRuntime       = 30 * time.Minute
	terminalProcessMaxActive        = 64
)

const (
	terminalProcessStatusRunning  = "running"
	terminalProcessStatusSuccess  = "success"
	terminalProcessStatusError    = "error"
	terminalProcessStatusCanceled = "canceled"
)

type terminalProcessManager struct {
	closing           bool
	mu                sync.Mutex
	processes         map[string]*terminalProcess
	active            int
	workloadAdmission WorkloadAdmission
}

type terminalProcessStartRequest struct {
	PermissionThread  string
	Owner             workspaceOwner
	Grants            []WorkspaceGrant
	Sandbox           *sandbox.Policy
	OneShot           bool
	WorkspaceLifetime context.Context
	ReadOverview      func(context.Context, int) (string, *threadquery.ContentRange, error)
	CaptureOutput     func(string) (flruntime.ToolOutputRetention, error)
	ReadOutput        func(context.Context, int64, int64) (flruntime.HostWorkOutputChunkPage, error)
	OutputRef         string
	Complete          func(*terminalProcess) error
	ProcessID         string
	EndpointID        string
	CatalogEndpointID string
	ThreadID          string
	RunID             string
	TurnID            string
	ToolID            string
	ToolName          string
	Command           string
	Description       string
	Stdin             string
	CwdAbs            string
	Shell             string
	Env               []string
}

type terminalProcessReadRequest struct {
	ProcessID string
	AfterSeq  int64
	WaitMS    int64
	MaxBytes  int64
}

type terminalProcessOutputChunk struct {
	seq  int64
	data []byte
}

type terminalProcessSnapshot struct {
	NetworkError        sandbox.NetworkError           `json:"network_error,omitempty"`
	AccessMode          string                         `json:"access_mode,omitempty"`
	Read                *threadquery.ContentRange      `json:"read,omitempty"`
	OutputPreview       string                         `json:"output_preview,omitempty"`
	PreviewOmitted      bool                           `json:"preview_omitted,omitempty"`
	OutputRef           string                         `json:"output_ref,omitempty"`
	Retention           *flruntime.ToolOutputRetention `json:"retention,omitempty"`
	InvalidUTF8Replaced bool                           `json:"invalid_utf8_replaced,omitempty"`
	Observation         string                         `json:"observation,omitempty"`
	OutputAvailability  string                         `json:"output_availability,omitempty"`
	InputBytes          int64                          `json:"-"`
	ProcessID           string                         `json:"process_id"`
	EndpointID          string                         `json:"endpoint_id,omitempty"`
	ThreadID            string                         `json:"thread_id,omitempty"`
	RunID               string                         `json:"run_id,omitempty"`
	TurnID              string                         `json:"turn_id,omitempty"`
	ToolID              string                         `json:"tool_id,omitempty"`
	ToolName            string                         `json:"tool_name,omitempty"`
	Command             string                         `json:"command"`
	Description         string                         `json:"-"`
	Cwd                 string                         `json:"cwd"`
	Status              string                         `json:"status"`
	Output              string                         `json:"output"`
	FirstSeq            int64                          `json:"first_seq"`
	LastSeq             int64                          `json:"last_seq"`
	LatestSeq           int64                          `json:"latest_seq"`
	HasMore             bool                           `json:"has_more"`
	TotalBytes          int64                          `json:"total_bytes"`
	Truncated           bool                           `json:"truncated"`
	StartedAtUnixMs     int64                          `json:"started_at_ms"`
	EndedAtUnixMs       int64                          `json:"ended_at_ms,omitempty"`
	DurationMS          int64                          `json:"duration_ms,omitempty"`
	ExitCode            int                            `json:"exit_code,omitempty"`
	ExecutionLocation   string                         `json:"execution_location"`
	Error               *aitools.ToolError             `json:"error,omitempty"`
	outputUTF8Repaired  bool
	readWaitExpired     bool
}

type terminalProcess struct {
	permissionThread     string
	owner                workspaceOwner
	grants               []WorkspaceGrant
	sandboxed, oneShot   bool
	launch               *sandbox.Launch
	readOverview         func(context.Context, int) (string, *threadquery.ContentRange, error)
	captureOutput        func(string) (flruntime.ToolOutputRetention, error)
	readOutput           func(context.Context, int64, int64) (flruntime.HostWorkOutputChunkPage, error)
	outputRef            string
	outputRetention      flruntime.ToolOutputRetention
	captureReason        string
	complete             func(*terminalProcess) error
	initialResultReady   chan struct{}
	workspaceDone        <-chan struct{}
	completionDone       chan struct{}
	completionErr        error
	outputInvalid        bool
	outputMu             sync.Mutex
	mu                   sync.Mutex
	cond                 *sync.Cond
	manager              *terminalProcessManager
	id                   string
	endpointID           string
	catalogEndpointID    string
	threadID             string
	runID                string
	turnID               string
	toolID               string
	toolName             string
	command              string
	description          string
	cwd                  string
	cmd                  *exec.Cmd
	waitForExit          func() error
	groupSignalsClosed   bool
	tty                  *os.File
	readDone             chan struct{}
	startedAt            time.Time
	endedAt              time.Time
	status               string
	exitCode             int
	err                  *aitools.ToolError
	outputChunks         []terminalProcessOutputChunk
	outputPending        []byte
	retainedBytes        int
	lastSeq              int64
	capturedSeq          int64
	total                int64
	truncated            bool
	settlementErr        error
	reaped               bool
	terminationRequested bool
	initialInputFailed   bool
	reapedDone           chan struct{}
	workloadRelease      func()
	workloadReleaseOnce  sync.Once
}

func newTerminalProcessManager() *terminalProcessManager {
	return &terminalProcessManager{
		processes: make(map[string]*terminalProcess),
	}
}

func (m *terminalProcessManager) SetWorkloadAdmission(admit WorkloadAdmission) {
	if m == nil {
		return
	}
	m.mu.Lock()
	m.workloadAdmission = admit
	m.mu.Unlock()
}

func (m *terminalProcessManager) Start(req terminalProcessStartRequest) (*terminalProcess, error) {
	if m == nil {
		return nil, errors.New("terminal process manager unavailable")
	}
	command := strings.TrimSpace(req.Command)
	if command == "" {
		return nil, errors.New("missing command")
	}
	if len(req.Stdin) > 200_000 {
		return nil, errors.New("stdin too large")
	}
	shell := strings.TrimSpace(req.Shell)
	if shell == "" {
		shell = "/bin/bash"
	}
	cwd := strings.TrimSpace(req.CwdAbs)
	if cwd == "" {
		return nil, errors.New("missing terminal working directory")
	}
	processID := strings.TrimSpace(req.ProcessID)
	if processID == "" {
		return nil, errors.New("terminal process id is required")
	}
	m.mu.Lock()
	admit := m.workloadAdmission
	m.mu.Unlock()
	release := func() {}
	if admit != nil {
		var err error
		release, err = admit(runtimeservice.ManagedWorkload{
			Identity: "ai_terminal_process:" + processID, Kind: "ai_terminal_process", Protected: true,
		})
		if err != nil {
			return nil, err
		}
		if release == nil {
			release = func() {}
		}
	}
	var launch *sandbox.Launch
	if req.Sandbox != nil {
		var err error
		launch, err = req.Sandbox.Prepare(cwd, []string{shell, "-c", command})
		if err != nil {
			release()
			return nil, err
		}
	}
	m.mu.Lock()
	var workspaceDone <-chan struct{}
	if lifetime := req.WorkspaceLifetime; lifetime != nil {
		if err := lifetime.Err(); err != nil {
			m.mu.Unlock()
			launch.Close()
			release()
			return nil, err
		}
		workspaceDone = lifetime.Done()
	}
	if m.closing || m.active >= terminalProcessMaxActive {
		m.mu.Unlock()
		launch.Close()
		release()
		return nil, fmt.Errorf("terminal process admission unavailable")
	}
	m.active++

	cmd := exec.Command(shell, "-lc", command)
	cmd.Dir = cwd
	cmd.Env = processenv.Filter(req.Env)
	if launch != nil {
		cmd = launch.Cmd
	} else if req.OneShot {
		// The approved command gets host access, without login scripts or runtime secrets.
		cmd.Args = []string{shell, "-c", command}
	}
	configureTerminalExecProcessGroup(cmd)
	tty, err := pty.StartWithSize(cmd, &pty.Winsize{Cols: 100, Rows: 30})
	if err != nil {
		m.active--
		m.mu.Unlock()
		launch.Close()
		release()
		return nil, err
	}
	launch.Started()
	proc := &terminalProcess{
		launch: launch, sandboxed: req.Sandbox != nil, oneShot: req.OneShot,
		owner: req.Owner, grants: req.Grants, permissionThread: req.PermissionThread,
		workspaceDone: workspaceDone,
		captureOutput: req.CaptureOutput, readOutput: req.ReadOutput, readOverview: req.ReadOverview, outputRef: req.OutputRef,
		complete: req.Complete, initialResultReady: make(chan struct{}), completionDone: make(chan struct{}),
		manager:           m,
		id:                processID,
		endpointID:        strings.TrimSpace(req.EndpointID),
		catalogEndpointID: firstNonEmptyString(req.CatalogEndpointID, req.EndpointID),
		threadID:          strings.TrimSpace(req.ThreadID),
		runID:             strings.TrimSpace(req.RunID),
		turnID:            strings.TrimSpace(req.TurnID),
		toolID:            strings.TrimSpace(req.ToolID),
		toolName:          firstNonEmptyString(req.ToolName, "terminal_exec"),
		command:           command,
		description:       strings.TrimSpace(req.Description),
		cwd:               cwd,
		cmd:               cmd,
		waitForExit:       terminalExecExitWaiter(cmd),
		tty:               tty,
		readDone:          make(chan struct{}),
		reapedDone:        make(chan struct{}),
		workloadRelease:   release,
		startedAt:         time.Now(),
		status:            terminalProcessStatusRunning,
		exitCode:          0,
	}
	proc.cond = sync.NewCond(&proc.mu)

	m.processes[processID] = proc
	m.mu.Unlock()

	go proc.readLoop()
	go proc.waitLoop()
	go proc.maxRuntimeLoop(terminalProcessMaxRuntime)
	return completeTerminalProcessStart(proc, tty, req.Stdin)
}

func completeTerminalProcessStart(proc *terminalProcess, writer io.Writer, initialInput string) (*terminalProcess, error) {
	if proc == nil {
		return nil, errors.New("terminal process is unavailable after dispatch")
	}
	if initialInput == "" {
		return proc, nil
	}
	if writer == nil {
		proc.recordInitialInputFailure(errors.New("terminal process input is unavailable"))
		return proc, nil
	}
	if _, err := writer.Write([]byte(initialInput)); err != nil {
		proc.recordInitialInputFailure(err)
	}
	return proc, nil
}

func (p *terminalProcess) recordInitialInputFailure(cause error) {
	if p == nil || cause == nil {
		return
	}
	toolErr := &aitools.ToolError{
		Code:      aitools.ErrorCodeTerminalRuntimeFailure,
		Message:   "Failed to write initial terminal input after the process started: " + cause.Error(),
		Retryable: false,
	}
	toolErr.Normalize()
	p.mu.Lock()
	p.initialInputFailed = true
	p.err = toolErr
	cmd := p.cmd
	running := p.status == terminalProcessStatusRunning && cmd != nil
	if !running {
		p.status = terminalProcessStatusError
		if p.endedAt.IsZero() {
			p.endedAt = time.Now()
		}
	}
	if p.cond != nil {
		p.cond.Broadcast()
	}
	p.mu.Unlock()
	if running {
		if err := p.requestTermination(); err != nil {
			p.mu.Lock()
			p.err.Message += "; process termination failed: " + err.Error()
			p.mu.Unlock()
		}
	}
}

func (m *terminalProcessManager) Get(processID string) (*terminalProcess, bool) {
	if m == nil {
		return nil, false
	}
	processID = strings.TrimSpace(processID)
	if processID == "" {
		return nil, false
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	proc, ok := m.processes[processID]
	return proc, ok
}

func (m *terminalProcessManager) ProcessesForRun(endpointID string, threadID string, runID string) []*terminalProcess {
	if m == nil {
		return nil
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	runID = strings.TrimSpace(runID)
	if endpointID == "" || threadID == "" || runID == "" {
		return nil
	}
	m.mu.Lock()
	processes := make([]*terminalProcess, 0, len(m.processes))
	for _, proc := range m.processes {
		if proc != nil {
			processes = append(processes, proc)
		}
	}
	m.mu.Unlock()

	matched := make([]*terminalProcess, 0, len(processes))
	for _, proc := range processes {
		proc.mu.Lock()
		ok := proc.endpointID == endpointID && proc.threadID == threadID && proc.runID == runID
		proc.mu.Unlock()
		if ok {
			matched = append(matched, proc)
		}
	}
	return matched
}

func (m *terminalProcessManager) ReadAfter(ctx context.Context, req terminalProcessReadRequest) (terminalProcessSnapshot, error) {
	proc, ok := m.Get(req.ProcessID)
	if !ok {
		return terminalProcessSnapshot{}, errors.New("terminal process not found")
	}
	return proc.ReadAfter(ctx, req)
}

func (m *terminalProcessManager) Write(processID string, input string) (terminalProcessSnapshot, error) {
	proc, ok := m.Get(processID)
	if !ok {
		return terminalProcessSnapshot{}, errors.New("terminal process not found")
	}
	return proc.Write(input)
}

func (m *terminalProcessManager) Terminate(ctx context.Context, processID string) (terminalProcessSnapshot, error) {
	proc, ok := m.Get(processID)
	if !ok {
		return terminalProcessSnapshot{}, errors.New("terminal process not found")
	}
	return proc.Terminate(ctx)
}

func (m *terminalProcessManager) Close(ctx context.Context) error {
	if m == nil {
		return nil
	}
	if ctx == nil {
		ctx = context.Background()
	}
	m.mu.Lock()
	m.closing = true
	processes := make([]*terminalProcess, 0, len(m.processes))
	for _, proc := range m.processes {
		if proc != nil {
			processes = append(processes, proc)
		}
	}
	m.mu.Unlock()
	results := make(chan error, len(processes))
	for _, proc := range processes {
		go func(p *terminalProcess) {
			_, err := p.Terminate(ctx)
			if p.complete != nil {
				select {
				case <-p.completionDone:
					err = errors.Join(err, p.completionErr)
				case <-ctx.Done():
					err = errors.Join(err, ctx.Err())
				}
			}
			results <- err
		}(proc)
	}
	var errs []error
	for range processes {
		if err := <-results; err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

func (p *terminalProcess) MarkPending() terminalProcessSnapshot {
	if p == nil {
		return terminalProcessSnapshot{}
	}
	p.mu.Lock()
	snapshot := p.snapshotLocked(terminalProcessTailCapBytes)
	p.mu.Unlock()
	return snapshot
}

func (p *terminalProcess) Snapshot() terminalProcessSnapshot {
	if p == nil {
		return terminalProcessSnapshot{}
	}
	p.mu.Lock()
	snapshot := p.snapshotLocked(terminalProcessTailCapBytes)
	p.mu.Unlock()
	return snapshot
}

// terminalObservationContext bounds only the observation wait. The caller's
// context remains authoritative for process cancellation and output reads.
func terminalObservationContext(ctx context.Context) (context.Context, context.CancelFunc) {
	signal := fltools.YieldSignal(ctx)
	if signal == nil {
		return ctx, func() {}
	}
	waitCtx, cancel := context.WithCancel(ctx)
	select {
	case <-signal:
		cancel()
	default:
		go func() {
			select {
			case <-signal:
				cancel()
			case <-waitCtx.Done():
			}
		}()
	}
	return waitCtx, cancel
}

func (p *terminalProcess) ReadAfter(ctx context.Context, req terminalProcessReadRequest) (terminalProcessSnapshot, error) {
	if p == nil {
		return terminalProcessSnapshot{}, errors.New("terminal process not found")
	}
	if req.AfterSeq < 0 {
		return terminalProcessSnapshot{}, errors.New("invalid after_seq")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.readOutput == nil && req.AfterSeq > p.lastSeq {
		return terminalProcessSnapshot{}, errors.New("invalid after_seq: exceeds latest sequence")
	}
	waitMS := req.WaitMS
	if waitMS < 0 {
		return terminalProcessSnapshot{}, errors.New("invalid terminal read wait")
	}
	maxBytes := req.MaxBytes
	if maxBytes < terminalProcessOutputChunkBytes {
		return terminalProcessSnapshot{}, errors.New("invalid terminal read size")
	}
	if err := ctx.Err(); err != nil {
		return terminalProcessSnapshot{}, err
	}
	deadline := time.Now().Add(time.Duration(waitMS) * time.Millisecond)
	waitCtx, finishWait := terminalObservationContext(ctx)
	defer finishWait()
	if waitMS > 0 && p.outputReadWouldWaitLocked(req.AfterSeq) {
		wake := func() {
			p.mu.Lock()
			p.cond.Broadcast()
			p.mu.Unlock()
		}
		// One deadline and the caller's cancellation wake the same observation.
		// Neither changes the process lifecycle or grants permission to replay it.
		timer := time.AfterFunc(time.Until(deadline), wake)
		defer timer.Stop()
		stopCancellation := context.AfterFunc(waitCtx, wake)
		defer stopCancellation()
		for p.outputReadWouldWaitLocked(req.AfterSeq) && waitCtx.Err() == nil && time.Now().Before(deadline) {
			p.cond.Wait()
		}
	}
	if err := ctx.Err(); err != nil {
		return terminalProcessSnapshot{}, err
	}
	snapshot, err := p.readPageLocked(ctx, req.AfterSeq, maxBytes)
	if err != nil {
		return terminalProcessSnapshot{}, err
	}
	snapshot.readWaitExpired = waitMS > 0 && p.outputReadWouldWaitLocked(req.AfterSeq) && !time.Now().Before(deadline)
	return snapshot, nil
}

func effectiveTerminalProcessYieldMS(yieldMS int64) int64 {
	if yieldMS <= 0 {
		yieldMS = terminalProcessDefaultYieldMS
	}
	if yieldMS > terminalProcessMaxYieldMS {
		yieldMS = terminalProcessMaxYieldMS
	}
	return yieldMS
}

func (p *terminalProcess) WaitForYieldContext(ctx context.Context, yieldMS int64) (terminalProcessSnapshot, error) {
	if p == nil {
		return terminalProcessSnapshot{}, errors.New("terminal process not found")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	yieldMS = effectiveTerminalProcessYieldMS(yieldMS)
	deadline := time.Now().Add(time.Duration(yieldMS) * time.Millisecond)
	waitCtx, finishWait := terminalObservationContext(ctx)
	defer finishWait()
	stopWake := context.AfterFunc(waitCtx, func() {
		p.mu.Lock()
		p.cond.Broadcast()
		p.mu.Unlock()
	})
	defer stopWake()
	p.mu.Lock()
	for p.status == terminalProcessStatusRunning {
		remaining := time.Until(deadline)
		if remaining <= 0 || waitCtx.Err() != nil {
			break
		}
		timer := time.AfterFunc(remaining, func() {
			p.mu.Lock()
			p.cond.Broadcast()
			p.mu.Unlock()
		})
		p.cond.Wait()
		timer.Stop()
	}
	p.mu.Unlock()
	if ctx.Err() == nil {
		snapshot, err := p.initialExecOutput(ctx)
		if ctx.Err() == nil {
			return snapshot, err
		}
	}
	// Stop can arrive while the initial output page or its overview is being
	// read. Collect the settled page after the process and output drain finish.
	_, stopErr := p.Terminate(context.Background())
	p.mu.Lock()
	snapshot, readErr := p.readPageLocked(context.Background(), 0, terminalProcessModelReadBytes)
	p.mu.Unlock()
	return snapshot, errors.Join(stopErr, readErr)
}

func (p *terminalProcess) initialExecOutput(ctx context.Context) (terminalProcessSnapshot, error) {
	p.mu.Lock()
	snapshot, readErr := p.readPageLocked(ctx, 0, terminalProcessModelReadBytes)
	confirmedExit := p.reaped && p.settlementErr == nil && ctx.Err() == nil
	err := p.settlementErr
	if readErr != nil && confirmedExit {
		snapshot = p.snapshotWithOutputLocked("", 0, 0, 0, false, false)
		snapshot.OutputAvailability = "unavailable"
	} else {
		err = errors.Join(err, readErr)
	}
	p.mu.Unlock()
	if p.readOverview != nil && readErr == nil && snapshot.HasMore {
		snapshot.OutputPreview, snapshot.Read, readErr = p.readOverview(ctx, terminalProcessOverviewBytes)
		snapshot.PreviewOmitted = snapshot.Read != nil
		if readErr != nil {
			snapshot.OutputPreview, snapshot.PreviewOmitted = "", false
			if !confirmedExit || ctx.Err() != nil {
				err = errors.Join(err, readErr)
			}
		}
	}
	return snapshot, err
}

func (p *terminalProcess) Write(input string) (terminalProcessSnapshot, error) {
	if p == nil {
		return terminalProcessSnapshot{}, errors.New("terminal process not found")
	}
	p.mu.Lock()
	if p.status != terminalProcessStatusRunning {
		snapshot := p.snapshotLocked(terminalProcessTailCapBytes)
		p.mu.Unlock()
		return snapshot, errors.New("terminal process is not running")
	}
	tty := p.tty
	p.mu.Unlock()
	if tty == nil {
		return p.Snapshot(), errors.New("terminal process input unavailable")
	}
	written, err := tty.Write([]byte(input))
	snapshot := p.Snapshot()
	snapshot.InputBytes = int64(written)
	return snapshot, err
}

func (p *terminalProcess) Terminate(ctx context.Context) (terminalProcessSnapshot, error) {
	if p == nil {
		return terminalProcessSnapshot{}, errors.New("terminal process not found")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := p.requestTermination(); err != nil {
		return p.Snapshot(), err
	}
	if err := p.waitForReap(ctx); err != nil {
		return p.Snapshot(), err
	}
	return p.Snapshot(), nil
}

func (p *terminalProcess) requestTermination() error {
	if p == nil {
		return errors.New("terminal process not found")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.groupSignalsClosed || p.status != terminalProcessStatusRunning || p.terminationRequested {
		return nil
	}
	// Serialize the signal outcome with process exit classification. A stop
	// request cannot turn a concurrent normal exit or command failure into cancel.
	err := terminateTerminalExecProcessGroup(p.cmd)
	if errors.Is(err, os.ErrProcessDone) {
		return nil
	}
	if err != nil {
		return err
	}
	p.terminationRequested = true
	return nil
}

func (p *terminalProcess) waitForReap(ctx context.Context) error {
	if p == nil {
		return errors.New("terminal process not found")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	p.mu.Lock()
	reaped, settlementErr := p.reaped, p.settlementErr
	p.mu.Unlock()
	if reaped {
		return settlementErr
	}
	select {
	case <-p.reapedDone:
		p.mu.Lock()
		settlementErr := p.settlementErr
		p.mu.Unlock()
		return settlementErr
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (p *terminalProcess) readLoop() {
	if p == nil || p.tty == nil {
		return
	}
	defer close(p.readDone)
	defer p.flushOutput()
	buf := make([]byte, 16*1024)
	for {
		n, err := p.tty.Read(buf)
		if n > 0 {
			p.appendOutput(buf[:n])
		}
		if err != nil {
			if !errors.Is(err, io.EOF) && !strings.Contains(strings.ToLower(err.Error()), "input/output error") {
				p.mu.Lock()
				if p.captureReason == "" {
					p.captureReason = "capture_error"
				}
				if p.err == nil && p.status == terminalProcessStatusRunning {
					p.err = &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: err.Error(), Retryable: false}
				}
				p.mu.Unlock()
			}
			return
		}
	}
}

func (p *terminalProcess) waitLoop() {
	if p == nil || p.cmd == nil {
		return
	}
	var cleanupErr error
	if p.waitForExit != nil {
		if err := p.waitForExit(); err != nil {
			cleanupErr = fmt.Errorf("observe terminal exit: %w", err)
		}
	}
	var err error
	if p.waitForExit != nil {
		p.mu.Lock()
		// Keep the root unreaped while signaling its group, including on normal
		// exit. This pins the PID/PGID and serializes the final signal with Stop.
		signalErr := terminateTerminalExecProcessGroup(p.cmd)
		// Retire numeric group signaling before Wait can release the root PID.
		p.groupSignalsClosed = true
		p.mu.Unlock()
		cleanupErr = errors.Join(cleanupErr, p.waitForGroupExit(signalErr))
		err = p.cmd.Wait()
	} else {
		err = p.cmd.Wait()
		p.mu.Lock()
		p.groupSignalsClosed = true
		p.mu.Unlock()
	}
	// A successful Wait does not imply that the PTY reader has consumed the
	// final buffered bytes. Drain before closing the master, including slow
	// durable appends (four chunks per read, each bounded by ten seconds).
	p.launch.Close()
	drainErr := p.waitForOutputDrain()
	_ = p.tty.Close()
	status := terminalProcessStatusSuccess
	exitCode := 0
	var toolErr *aitools.ToolError
	if err != nil {
		if ee := (*exec.ExitError)(nil); errors.As(err, &ee) {
			exitCode = ee.ExitCode()
			status = terminalProcessStatusError
			toolErr = &aitools.ToolError{
				Code:      aitools.ErrorCodeCommandFailed,
				Message:   fmt.Sprintf("Terminal process exited with code %d", exitCode),
				Retryable: false,
			}
		} else {
			status = terminalProcessStatusError
			toolErr = &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: err.Error(), Retryable: false}
		}
	}
	if cleanupErr == nil {
		p.managerProcessEnded()
		p.releaseWorkload()
	}
	p.mu.Lock()
	if p.initialInputFailed {
		p.status = terminalProcessStatusError
		p.exitCode = exitCode
		p.endedAt = time.Now()
	} else if p.terminationRequested && terminalExecWasTerminated(err) {
		p.status = terminalProcessStatusCanceled
		p.err = &aitools.ToolError{Code: aitools.ErrorCodeCanceled, Message: "Terminal process was canceled", Retryable: false}
		p.exitCode = exitCode
		p.endedAt = time.Now()
	} else if p.status == terminalProcessStatusRunning {
		if p.err != nil && p.err.Code == aitools.ErrorCodeTerminalRuntimeFailure {
			status, toolErr = terminalProcessStatusError, p.err
		}
		if drainErr != nil {
			status = terminalProcessStatusError
			toolErr = &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: "Terminal output could not be drained", Retryable: false}
		}
		p.status = status
		p.exitCode = exitCode
		p.endedAt = time.Now()
		if toolErr != nil {
			toolErr.Normalize()
			p.err = toolErr
		}
	}
	if cleanupErr != nil {
		p.status = terminalProcessStatusError
		p.err = &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: "Terminal process cleanup could not be confirmed: " + cleanupErr.Error(), Retryable: false}
	}
	p.settlementErr = errors.Join(cleanupErr, drainErr)
	p.reaped = true
	p.cond.Broadcast()
	p.mu.Unlock()
	close(p.reapedDone)
	if p.complete != nil {
		p.completionErr = p.complete(p)
	}
	if p.completionDone != nil {
		close(p.completionDone)
	}
}

func (p *terminalProcess) waitForGroupExit(signalErr error) error {
	if errors.Is(signalErr, os.ErrProcessDone) {
		signalErr = nil
	} else if signalErr != nil {
		signalErr = fmt.Errorf("clean up terminal process group: %w", signalErr)
	}
	deadline := time.Now().Add(terminalProcessGroupCleanupWait)
	for {
		running, err := terminalExecGroupRunning(p.cmd.Process.Pid)
		if err != nil {
			return errors.Join(signalErr, fmt.Errorf("inspect terminal process group: %w", err))
		}
		if !running {
			// A concurrent Stop may already have killed the group. On Darwin,
			// another signal can return EPERM while its members are exiting.
			// Only verified absence of live members supersedes a signal error.
			return nil
		}
		if !time.Now().Before(deadline) {
			return errors.Join(signalErr, errors.New("terminal process group did not exit after termination"))
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func (p *terminalProcess) releaseWorkload() {
	if p == nil {
		return
	}
	p.workloadReleaseOnce.Do(func() {
		if p.workloadRelease != nil {
			p.workloadRelease()
		}
	})
}

func (p *terminalProcess) waitForOutputDrain() error {
	if p == nil || p.readDone == nil {
		return nil
	}
	timer := time.NewTimer(terminalProcessOutputDrainWait)
	defer timer.Stop()
	select {
	case <-p.readDone:
		return nil
	case <-timer.C:
		return errors.New("terminal output did not finish draining")
	}
}

func (p *terminalProcess) maxRuntimeLoop(maxRuntime time.Duration) {
	if p == nil {
		return
	}
	timer := time.NewTimer(maxRuntime)
	defer timer.Stop()
	select {
	case <-p.reapedDone:
		return
	case <-p.workspaceDone:
	case <-timer.C:
	}
	p.mu.Lock()
	running := p.status == terminalProcessStatusRunning
	p.mu.Unlock()
	if running {
		if _, err := p.Terminate(context.Background()); err != nil {
			p.mu.Lock()
			p.err = &aitools.ToolError{Code: aitools.ErrorCodeTerminalRuntimeFailure, Message: "Terminal process could not be terminated: " + err.Error(), Retryable: false}
			p.mu.Unlock()
		}
	}
}

func (p *terminalProcess) appendOutput(chunk []byte) {
	if p == nil || len(chunk) == 0 {
		return
	}
	p.outputMu.Lock()
	defer p.outputMu.Unlock()
	p.mu.Lock()
	defer p.mu.Unlock()
	p.total += int64(len(chunk))
	data := append(p.outputPending, chunk...)
	p.outputPending = nil
	end := 0
	for end < len(data) && utf8.FullRune(data[end:]) {
		_, size := utf8.DecodeRune(data[end:])
		end += size
	}
	p.outputPending = append(p.outputPending, data[end:]...)
	p.appendOutputLocked(data[:end])
}

// EOF releases an incomplete final rune as invalid source bytes, never silently
// discarding it. Valid runes split across PTY reads remain intact.
func (p *terminalProcess) flushOutput() {
	p.outputMu.Lock()
	defer p.outputMu.Unlock()
	p.mu.Lock()
	defer p.mu.Unlock()
	p.appendOutputLocked(p.outputPending)
	p.outputPending = nil
}

func (p *terminalProcess) appendOutputLocked(chunk []byte) {
	if !utf8.Valid(chunk) {
		p.outputInvalid = true
		chunk = []byte(strings.ToValidUTF8(string(chunk), "�"))
	}
	for len(chunk) > 0 {
		size := min(len(chunk), terminalProcessOutputChunkBytes)
		if size < len(chunk) {
			end := 0
			for end < size {
				_, n := utf8.DecodeRune(chunk[end:])
				if end+n > size {
					break
				}
				end += n
			}
			size = end
		}
		data := append([]byte(nil), chunk[:size]...)
		retained := data
		sequence := p.lastSeq + 1
		if p.captureOutput != nil {
			retained = nil
		}
		// Persist sanitized UTF-8 before the bounded live cache can discard it.
		// A failed append may have committed; never blindly resend or resume it.
		if p.captureOutput != nil && p.captureReason == "" {
			before := p.outputRetention.RetainedBytes
			p.mu.Unlock()
			retention, err := p.captureOutput(string(data))
			p.mu.Lock()
			if err != nil {
				p.captureReason = "storage_error"
			} else {
				p.outputRetention = retention
				if retention.RetainedBytes > before {
					p.capturedSeq++
					sequence = p.capturedSeq
					retained = data[:int(retention.RetainedBytes-before)]
				}
			}
		}
		p.lastSeq++
		if len(retained) > 0 {
			p.outputChunks = append(p.outputChunks, terminalProcessOutputChunk{seq: sequence, data: retained})
			p.retainedBytes += len(retained)
		}
		chunk = chunk[size:]
	}
	for p.retainedBytes > terminalProcessTailCapBytes && len(p.outputChunks) > 0 {
		p.retainedBytes -= len(p.outputChunks[0].data)
		p.outputChunks[0].data = nil
		p.outputChunks = p.outputChunks[1:]
		p.truncated = true
	}
	p.cond.Broadcast()
}

func (p *terminalProcess) managerProcessEnded() {
	if p == nil || p.manager == nil {
		return
	}
	p.manager.mu.Lock()
	if p.manager.active > 0 {
		p.manager.active--
	}
	p.manager.mu.Unlock()
}

func (p *terminalProcess) snapshotLocked(maxBytes int64) terminalProcessSnapshot {
	if p == nil {
		return terminalProcessSnapshot{}
	}
	if maxBytes <= 0 || maxBytes > terminalProcessTailCapBytes {
		maxBytes = terminalProcessTailCapBytes
	}
	start := len(p.outputChunks)
	selectedBytes := 0
	for start > 0 {
		nextBytes := len(p.outputChunks[start-1].data)
		if selectedBytes > 0 && int64(selectedBytes+nextBytes) > maxBytes {
			break
		}
		selectedBytes += nextBytes
		start--
	}
	selected := p.outputChunks[start:]
	output := joinTerminalOutputChunks(selected)
	truncated := p.truncated
	if start > 0 {
		truncated = true
	}
	firstSeq := int64(0)
	if len(selected) > 0 {
		firstSeq = selected[0].seq
	}
	latest := p.lastSeq
	if p.captureOutput != nil {
		latest = p.capturedSeq
	}
	return p.snapshotWithOutputLocked(output, firstSeq, latest, latest, false, truncated)
}

func (p *terminalProcess) readAfterLocked(afterSeq int64, maxBytes int64) terminalProcessSnapshot {
	retainedFirstSeq := p.lastSeq + 1
	if len(p.outputChunks) > 0 {
		retainedFirstSeq = p.outputChunks[0].seq
	}
	truncated := afterSeq+1 < retainedFirstSeq
	selected := make([]terminalProcessOutputChunk, 0)
	selectedBytes := 0
	for _, chunk := range p.outputChunks {
		if chunk.seq <= afterSeq {
			continue
		}
		if len(selected) > 0 && int64(selectedBytes+len(chunk.data)) > maxBytes {
			break
		}
		selected = append(selected, chunk)
		selectedBytes += len(chunk.data)
	}
	firstSeq := int64(0)
	lastSeq := afterSeq
	if len(selected) > 0 {
		firstSeq = selected[0].seq
		lastSeq = selected[len(selected)-1].seq
	}
	return p.snapshotWithOutputLocked(
		joinTerminalOutputChunks(selected),
		firstSeq,
		lastSeq,
		p.lastSeq,
		lastSeq < p.lastSeq,
		truncated,
	)
}

func joinTerminalOutputChunks(chunks []terminalProcessOutputChunk) string {
	if len(chunks) == 0 {
		return ""
	}
	var output strings.Builder
	for _, chunk := range chunks {
		_, _ = output.Write(chunk.data)
	}
	return output.String()
}

func (p *terminalProcess) snapshotWithOutputLocked(output string, firstSeq int64, lastSeq int64, latestSeq int64, hasMore bool, truncated bool) terminalProcessSnapshot {
	output, outputUTF8Repaired := normalizeUTF8Text(output)
	duration := int64(0)
	if !p.startedAt.IsZero() {
		end := p.endedAt
		if end.IsZero() {
			end = time.Now()
		}
		duration = end.Sub(p.startedAt).Milliseconds()
	}
	startedAtUnixMs := int64(0)
	if !p.startedAt.IsZero() {
		startedAtUnixMs = p.startedAt.UnixMilli()
	}
	endedAtUnixMs := int64(0)
	if !p.endedAt.IsZero() {
		endedAtUnixMs = p.endedAt.UnixMilli()
	}
	err := p.err
	if err != nil {
		cp := *err
		err = &cp
	}
	var retention *flruntime.ToolOutputRetention
	if p.outputRef != "" {
		copy := p.outputRetention
		if p.captureReason != "" {
			copy.Reason, copy.Complete = p.captureReason, false
		}
		retention = &copy
	}
	return terminalProcessSnapshot{
		NetworkError: p.launch.NetworkError(),
		OutputRef:    p.outputRef, Retention: retention,
		ProcessID:           p.id,
		EndpointID:          p.endpointID,
		ThreadID:            p.threadID,
		RunID:               p.runID,
		TurnID:              p.turnID,
		ToolID:              p.toolID,
		ToolName:            p.toolName,
		Command:             p.command,
		Description:         p.description,
		Cwd:                 p.cwd,
		Status:              p.status,
		Output:              output,
		FirstSeq:            firstSeq,
		LastSeq:             lastSeq,
		LatestSeq:           latestSeq,
		HasMore:             hasMore,
		TotalBytes:          p.total,
		Truncated:           truncated,
		StartedAtUnixMs:     startedAtUnixMs,
		EndedAtUnixMs:       endedAtUnixMs,
		DurationMS:          duration,
		ExitCode:            p.exitCode,
		AccessMode:          p.accessMode(),
		ExecutionLocation:   ToolTargetModeLocalRuntime,
		Error:               err,
		InvalidUTF8Replaced: outputUTF8Repaired || p.outputInvalid,
		outputUTF8Repaired:  outputUTF8Repaired || p.outputInvalid,
	}
}

func terminalProcessResultPayload(snapshot terminalProcessSnapshot) map[string]any {
	out := map[string]any{
		"operation":          "exec",
		"completed":          snapshot.Status != terminalProcessStatusRunning,
		"timed_out":          snapshot.Error != nil && snapshot.Error.Code == aitools.ErrorCodeTimeout,
		"status":             strings.TrimSpace(snapshot.Status),
		"process_id":         strings.TrimSpace(snapshot.ProcessID),
		"command":            strings.TrimSpace(snapshot.Command),
		"cwd":                strings.TrimSpace(snapshot.Cwd),
		"execution_location": strings.TrimSpace(snapshot.ExecutionLocation),
		"output":             snapshot.Output,
		"first_seq":          snapshot.FirstSeq,
		"last_seq":           snapshot.LastSeq,
		"latest_seq":         snapshot.LatestSeq,
		"has_more":           snapshot.HasMore,
		"total_bytes":        snapshot.TotalBytes,
		"truncated":          snapshot.Truncated,
		"started_at_ms":      snapshot.StartedAtUnixMs,
		"duration_ms":        snapshot.DurationMS,
	}
	if snapshot.AccessMode != "" {
		out["access_mode"] = snapshot.AccessMode
	}
	if snapshot.EndedAtUnixMs > 0 {
		out["ended_at_ms"] = snapshot.EndedAtUnixMs
	}
	if snapshot.PreviewOmitted {
		out["output_preview"], out["preview_omitted"] = snapshot.OutputPreview, true
		if snapshot.Read != nil {
			out["read"] = snapshot.Read
		}
	}
	if snapshot.outputUTF8Repaired || snapshot.InvalidUTF8Replaced {
		out["invalid_utf8_replaced"] = true
	}
	if snapshot.Observation != "" {
		out["observation"] = snapshot.Observation
	}
	if snapshot.NetworkError != "" {
		out["network_error"] = string(snapshot.NetworkError)
	}
	if snapshot.OutputAvailability != "" {
		out["output_availability"] = snapshot.OutputAvailability
	}
	if snapshot.Status == "unknown" {
		out["completed"] = false
	}
	if snapshot.Status == terminalProcessStatusSuccess || snapshot.Status == terminalProcessStatusError || snapshot.Status == terminalProcessStatusCanceled {
		out["exit_code"] = snapshot.ExitCode
	}
	if snapshot.OutputRef != "" {
		out["output_ref"] = snapshot.OutputRef
	}
	if snapshot.Retention != nil {
		out["retention"] = *snapshot.Retention
	}

	return out
}

func newTerminalProcessID() (string, error) {
	var b [12]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return "tp_" + hex.EncodeToString(b[:]), nil
}

// Live and historical reads use the same canonical append sequences. The cache
// remains an observation aid, never the retention owner or a gap repair source.
func (p *terminalProcess) readPageLocked(ctx context.Context, after, maxBytes int64) (terminalProcessSnapshot, error) {
	if p.readOutput == nil {
		return p.readAfterLocked(after, maxBytes), nil
	}
	p.mu.Unlock()
	page, err := p.readOutput(ctx, after, maxBytes)
	p.mu.Lock()
	if err != nil {
		return terminalProcessSnapshot{}, err
	}
	snapshot := p.snapshotWithOutputLocked("", 0, after, page.LatestSeq, page.HasMore, false)
	return applyTerminalOutputPage(snapshot, page), nil
}

func (p *terminalProcess) outputReadWouldWaitLocked(after int64) bool {
	latest := p.lastSeq
	if p.readOutput != nil {
		latest = p.capturedSeq
	}
	return latest <= after && p.status == terminalProcessStatusRunning && p.captureReason == "" && p.outputRetention.Reason == ""
}

func applyTerminalOutputPage(snapshot terminalProcessSnapshot, page flruntime.HostWorkOutputChunkPage) terminalProcessSnapshot {
	var text strings.Builder
	snapshot.FirstSeq = 0
	for _, chunk := range page.Chunks {
		if snapshot.FirstSeq == 0 {
			snapshot.FirstSeq = chunk.Seq
		}
		text.WriteString(chunk.Text)
	}
	snapshot.Output, snapshot.LastSeq, snapshot.LatestSeq = text.String(), page.LastSeq, page.LatestSeq
	snapshot.HasMore, snapshot.Truncated = page.HasMore, false
	retention := page.ToolOutputRetention
	if snapshot.Retention != nil && snapshot.Retention.Reason != "" && retention.Reason == "" {
		retention.Reason, retention.Complete = snapshot.Retention.Reason, false
	}
	snapshot.Retention = &retention
	snapshot.OutputAvailability = "retained"
	return snapshot
}

func (p *terminalProcess) accessMode() string {
	if p.sandboxed {
		if p.oneShot {
			return "workspace_once"
		}
		return "workspace"
	}
	if p.oneShot {
		return "host_once"
	}
	return ""
}
