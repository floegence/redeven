package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/runtimeservice"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

const (
	workerAgentMaxActive      = 8
	workerAgentMaxRuntime     = 30 * time.Minute
	workerAgentMaxTaskBytes   = 24 << 10
	workerAgentMaxOutputBytes = 4 << 20
	workerAgentNoticeBytes    = 1700
	workerAgentOutputPreview  = 8 << 10
)

type workerAgentManager struct {
	service           *Service
	shell             string
	runtimeLimit      time.Duration
	store             *projects.Store
	mu                sync.Mutex
	closing           bool
	starting          sync.WaitGroup
	assignments       sync.WaitGroup
	reviewSignals     sync.Map
	assignmentContext context.Context
	stopAssignments   context.CancelFunc
	processes         map[string]*workerAgentProcess
	previews          map[string]ProjectDeliveryPreview
	lifecycleCtx      context.Context
	workloadAdmission WorkloadAdmission
	logger            interface{ Error(string, ...any) }
}

type workerAgentProcess struct {
	blocker      *workerInputNeeded
	activity     *workerActivity
	workerID     string
	cancel       context.CancelFunc
	completion   chan struct{}
	projectID    string
	threadID     string
	workID       string
	startedAt    time.Time
	mu           sync.Mutex
	cancelReason string
	settling     bool
}

type workerAgentStartRequest struct {
	ToolName             string
	Native               nativeWorkerTask
	VerificationCommand  string
	WorkerModel          string
	RouteRevision        *int64
	AuthorizeDevelopment func(context.Context) error
	Scope                *projects.DeliveryScope
	WorkItemID           string
	Predecessor          string
	Generation           string
	ReturnedDigest       string
	RepositoryID         string
	Runtime              flruntime.ThreadService
	SessionMeta          *session.Meta
	ProjectID            string
	RoleID               string
	RoleName             string
	RoleWorkers          []string
	ThreadID             string
	EndpointID           string
	RunID                string
	TurnID               string
	ToolID               string
	WorkerID             string
	Task                 string
	WorkingDir           string
	ScratchIdentity      string
	StateDir             string
	EffectAttemptID      string
	ExecutionContext     context.Context
}

type workerAgentProcessSnapshot struct {
	Blocker     *workerInputNeeded `json:"blocker,omitempty"`
	ProjectID   string             `json:"project_id"`
	RoleID      string             `json:"role_id"`
	RoleName    string             `json:"role_name"`
	ThreadID    string             `json:"thread_id"`
	WorkID      string             `json:"work_id"`
	WorkerID    string             `json:"worker_agent_id"`
	Task        string             `json:"task"`
	Status      string             `json:"status"`
	StartedAtMS int64              `json:"started_at_ms"`
	EndedAtMS   int64              `json:"ended_at_ms,omitempty"`
	ExitCode    int                `json:"exit_code,omitempty"`
}

type workerAgentOutputCapture struct {
	activity    *workerActivity
	changed     func(string)
	pi          *piDialogue
	mu          sync.Mutex
	output      flruntime.ThreadOutputService
	threadID    identity.ThreadID
	workID      string
	offset      int64
	bytesSeen   int64
	outputError error
	tail        []byte
	pending     []byte
}

func newWorkerAgentManager(lifecycle context.Context, admit WorkloadAdmission) *workerAgentManager {
	if lifecycle == nil {
		lifecycle = context.Background()
	}
	assignmentContext, stopAssignments := context.WithCancel(lifecycle)
	return &workerAgentManager{processes: make(map[string]*workerAgentProcess), lifecycleCtx: lifecycle, workloadAdmission: admit, runtimeLimit: workerAgentMaxRuntime, assignmentContext: assignmentContext, stopAssignments: stopAssignments}
}

func (m *workerAgentManager) Start(request workerAgentStartRequest) (string, error) {
	request.WorkerID = strings.TrimSpace(request.WorkerID)
	request.Task = strings.TrimSpace(request.Task)
	request.WorkingDir = strings.TrimSpace(request.WorkingDir)
	request.ThreadID = strings.TrimSpace(request.ThreadID)
	if m == nil || m.store == nil || request.Runtime == nil || request.SessionMeta == nil || request.ProjectID == "" || request.RoleID == "" || request.ThreadID == "" || request.WorkerID == "" || request.ToolID == "" || request.EffectAttemptID == "" || request.StateDir == "" {
		return "", errors.New("worker execution authority is incomplete")
	}
	if request.ExecutionContext == nil || request.SessionMeta.EndpointID != request.EndpointID || !session.AllowsProcessLaunch(request.SessionMeta) {
		return "", errors.New("worker execution requires Environment write and execute permission")
	}
	native := request.WorkerID == projects.NativeWorker
	withoutDirectory := request.RepositoryID == ""
	scratch := !native && withoutDirectory
	if scratch && !slices.Contains(projects.DevelopmentWorkers(), request.WorkerID) {
		return "", ErrProjectThreadScope
	}
	if native != (request.Native != nil) || !slices.Contains(request.RoleWorkers, request.WorkerID) || withoutDirectory && (request.WorkingDir != "" || request.AuthorizeDevelopment != nil) || !withoutDirectory && request.WorkingDir == "" {
		return "", errors.New("worker agent is not selected for this project role")
	}
	if len(request.Task) == 0 || len(request.Task) > workerAgentMaxTaskBytes {
		return "", errors.New("worker task must contain 1 to 24576 bytes")
	}
	m.mu.Lock()
	if m.closing {
		m.mu.Unlock()
		return "", errors.New("worker capacity is unavailable")
	}
	m.starting.Add(1)
	admission := m.workloadAdmission
	m.mu.Unlock()
	defer m.starting.Done()
	workID := "worker_" + uuid.NewSHA1(uuid.NameSpaceOID, []byte(request.ThreadID+"\x00"+request.TurnID+"\x00"+request.ToolID)).String()
	if developmentRequest(request.SessionMeta) != "" && request.AuthorizeDevelopment == nil {
		return "", ErrProjectThreadScope
	}
	reservation := projects.WorkerRun{Scratch: scratch, DevelopmentRequest: developmentRequest(request.SessionMeta), ID: workID, WorkItemID: request.WorkItemID, Predecessor: request.Predecessor, RepositoryID: request.RepositoryID, ProjectID: request.ProjectID, RoleID: request.RoleID, ThreadID: request.ThreadID, WorkerID: request.WorkerID, Task: request.Task}
	reservation.RouteRevision = request.RouteRevision
	reservation.WorkerModel = request.WorkerModel
	wait, stopWaiting := context.WithCancel(request.ExecutionContext)
	stopOnClose := context.AfterFunc(m.assignmentContext, stopWaiting)
	releaseSlot, err := m.store.WaitWorkerSlot(wait, request.SessionMeta.PersonalOwner(), reservation, request.TurnID, request.RunID, workerAgentMaxActive)
	stopOnClose()
	stopWaiting()
	if err != nil {
		return "", fmt.Errorf("worker admission ended before launch; inspect the work item, do not automatically retry: %w", err)
	}
	defer releaseSlot()
	if m.assignmentContext.Err() != nil || !session.AllowsProcessLaunch(request.SessionMeta) || request.SessionMeta.ChannelID == "local-ui" && (request.SessionMeta.LocalEntry == nil || request.SessionMeta.LocalEntry.Current == nil || !request.SessionMeta.LocalEntry.Current()) {
		return "", ErrProjectThreadScope
	}
	var cwdID string
	releaseScratch := false
	if scratch {
		request.WorkingDir, err = workerPrivateDir(request.StateDir, "task-")
		if err != nil {
			return "", err
		}
		releaseScratch = true
		defer func() {
			if releaseScratch && cwdID != "" {
				if current, err := workerDirectoryIdentity(request.WorkingDir); err == nil && current == cwdID {
					os.RemoveAll(request.WorkingDir)
				}
			}
		}()
	}
	cli := workerAgentCLI{id: projects.NativeWorker, name: workerAgentNames[projects.NativeWorker].display, version: "native"}
	if !withoutDirectory || scratch {
		cwdID, err = workerDirectoryIdentity(request.WorkingDir)
		if err != nil {
			return "", err
		}
		cli, err = resolveWorkerAgent(request.ExecutionContext, request.WorkerID, m.shell, request.WorkingDir, request.StateDir)
		if err != nil {
			return "", err
		}
	}
	item, err := m.store.ConversationItem(request.ExecutionContext, request.SessionMeta.PersonalOwner(), request.ProjectID, request.RoleID, request.ThreadID, request.WorkItemID)
	if err != nil || item.ID != request.WorkItemID || item.RepositoryID != request.RepositoryID {
		return "", projects.ErrConflict
	}
	if err := m.checkRelatedWork(request.ExecutionContext, request.StateDir, request.SessionMeta.PersonalOwner(), request.ProjectID, item); err != nil {
		return "", err
	}
	// Preserve direct Claude Code assignments in registered non-Git directories.
	if !withoutDirectory {
		requireGit := item.Scope != nil || cli.id != "claude_code"
		if err := validateWorkerTree(request.ExecutionContext, request.WorkingDir, requireGit); err != nil {
			return "", err
		}
	}
	request.Scope = item.Scope
	if err := request.validateVerification(); err != nil {
		return "", err
	}
	if item.Editing || item.ReturnedDigest != request.ReturnedDigest {
		return "", projects.ErrConflict
	}
	request.Generation = item.Generation
	reservation.ReturnedDigest = request.ReturnedDigest
	if request.WorkerModel != "" && (!cli.supportsDevelopment() || !projects.ValidWorkerModel(cli.id, request.WorkerModel)) {
		return "", errWorkerModel
	}
	limit := m.runtimeLimit
	if item.Scope != nil {
		if err := checkDeliveryVerifier(request.ExecutionContext, request.StateDir); err != nil {
			return "", err
		}
		if request.Predecessor != "" {
			if request.Predecessor != item.LastRun || item.Status == "running" || item.Status == "accepted" || item.Status == "unknown" {
				return "", projects.ErrConflict
			}
			evidence, err := m.store.DeliveryEvidence(request.ExecutionContext, request.SessionMeta.PersonalOwner(), request.ProjectID, item.ID)
			if err != nil || validateDeliverySnapshot(request.ExecutionContext, request.StateDir, item, evidence) != nil {
				return "", projects.ErrConflict
			}
		}
		limit = min(limit, time.Until(time.UnixMilli(item.Scope.Expires)))
		if !cli.supportsDevelopment() || item.Scope.Version != cli.version || item.Scope.Worker != cli.id || limit <= 0 {
			return "", ErrDeliveryWorker
		}
	}
	ctx, cancel := context.WithTimeout(m.lifecycleCtx, limit)
	process := &workerAgentProcess{workerID: cli.id, cancel: cancel, completion: make(chan struct{}), projectID: request.ProjectID, threadID: request.ThreadID, workID: workID, startedAt: time.Now()}
	workloadRelease := func() {}
	if admission != nil {
		workloadRelease, err = admission(runtimeservice.ManagedWorkload{Identity: "project_worker:" + workID, Kind: "project_worker", Protected: true})
		if err != nil {
			cancel()
			return "", err
		}
		if workloadRelease == nil {
			workloadRelease = func() {}
		}
	}
	work, ok := request.Runtime.(flruntime.ThreadHostWorkService)
	if !ok {
		workloadRelease()
		cancel()
		return "", errors.New("worker durable execution service is unavailable")
	}
	output, ok := request.Runtime.(flruntime.ThreadOutputService)
	if !ok {
		workloadRelease()
		cancel()
		return "", errors.New("worker durable output service is unavailable")
	}
	if err := m.store.ReserveWorker(request.ExecutionContext, request.SessionMeta.PersonalOwner(), reservation, request.TurnID, request.RunID, request.ToolID, cli.version, request.WorkingDir); err != nil {
		workloadRelease()
		cancel()
		return "", fmt.Errorf("worker %s was not newly admitted; do not automatically repeat this dispatch: %w", workID, err)
	}
	releaseSlot()
	if err := work.BindHostWork(request.ExecutionContext, flruntime.BindHostWorkInput{ThreadID: identity.ThreadID(request.ThreadID), TurnID: identity.TurnID(request.TurnID), RunID: identity.RunID(request.RunID), ToolCallID: request.ToolID, EffectAttemptID: request.EffectAttemptID, WorkID: workID, StreamOutput: true}); err != nil {
		m.settle(workID, "failed", "Worker did not start: the originating invocation could not be bound. No process was launched.")
		workloadRelease()
		cancel()
		return "", err
	}

	process.activity = &workerActivity{changed: func() { m.store.WorkerOutputChanged(workID) }}
	capture := &workerAgentOutputCapture{activity: process.activity, changed: m.store.WorkerOutputChanged, output: output, threadID: identity.ThreadID(request.ThreadID), workID: workID}
	sourceDir := request.WorkingDir
	if request.Scope != nil {
		if err = request.useDeliveryCopy(ctx); err == nil {
			cwdID, err = workerDirectoryIdentity(request.WorkingDir)
		}
		if err != nil || request.ExecutionContext.Err() != nil || request.SessionMeta.ChannelID == "local-ui" && (request.SessionMeta.LocalEntry == nil || request.SessionMeta.LocalEntry.Current == nil || !request.SessionMeta.LocalEntry.Current()) {
			m.completeStartFailure(request.Runtime, request, workID, "failed", "Could not verify the authorized project copy. No worker was started.", workloadRelease)
			cancel()
			return "", ErrDeliveryRepository
		}
	}
	if request.AuthorizeDevelopment != nil {
		if err := request.AuthorizeDevelopment(ctx); err != nil {
			m.completeStartFailure(request.Runtime, request, workID, "interrupted", "Development authority changed before launch.", workloadRelease)
			cancel()
			return "", err
		}
		go m.watchDevelopment(ctx, process, request)
	}
	if native {
		m.mu.Lock()
		if m.closing || ctx.Err() != nil || m.store.WorkerStarted(request.ExecutionContext, workID) != nil {
			m.mu.Unlock()
			m.completeStartFailure(request.Runtime, request, workID, "interrupted", "Redi Worker admission was interrupted.", workloadRelease)
			cancel()
			return "", projects.ErrConflict
		}
		m.processes[workID] = process
		m.store.SetWorkerProgress(workID, "worker", 0)
		m.mu.Unlock()
		go func() {
			defer m.store.SetWorkerProgress(workID, "", 0)
			output, err := request.Native(ctx, workID, request.WorkingDir, cwdID, process.activity)
			if err == nil {
				_, err = capture.Write([]byte(output))
			}
			status, code, reason := workerAgentExitStatus(ctx, process, err)
			if status == "failed" && errors.As(err, &process.blocker) {
				report, _ := json.Marshal(process.blocker)
				if _, writeErr := capture.Write(report); writeErr == nil {
					status, reason = "interrupted", process.blocker.Reason
					if process.blocker.Effect == "unknown" {
						status = "unknown"
					}
				} else {
					status, reason = "unknown", "Could not retain the Worker report."
				}
			} else if status == "completed" {
				reason = "Redi returned a result for review."
			} else if status == "failed" && errors.Is(err, projects.ErrMaterialBudget) {
				reason = "Selected text exceeds 96 KiB. Choose fewer or smaller sources. No model request was made."
			} else if status == "failed" {
				reason = "Redi could not produce a confirmed result. Check model and source access; no automatic retry."
			}
			m.verifyAndFinish(ctx, cancel, capture, request, cli, process, workloadRelease, time.Now(), status, code, reason)
		}()
		return workID, nil
	}
	cmd, err := prepareWorker(ctx, cli, request, cwdID, sourceDir, capture)
	if err != nil {
		m.completeStartFailure(request.Runtime, request, workID, "failed", "Worker task could not be prepared.", workloadRelease)
		cancel()
		return "", err
	}
	if cli.id == "pi" {
		capture.pi, err = preparePiDialogue(cmd)
	}
	if err == nil {
		err = cmd.Start()
	}
	if err != nil {
		cleanupWorkerAnswer(cmd)
		m.completeStartFailure(request.Runtime, request, workID, "failed", "Worker process could not start.", workloadRelease)
		cancel()
		return "", err
	}
	m.mu.Lock()
	if m.closing || ctx.Err() != nil || m.store.WorkerStarted(request.ExecutionContext, workID) != nil {
		m.mu.Unlock()
		cancel()
		_ = terminateWorkerProcessGroup(cmd)
		waitErr := cmd.Wait()
		cleanupWorkerAnswer(cmd)
		status, notice := "interrupted", "The Worker launched but startup tracking was interrupted. The process exited; partial changes may remain. Do not automatically replay."
		if workerProcessGroupUnconfirmed(cmd) || errors.Is(waitErr, exec.ErrWaitDelay) {
			releaseScratch = false
			status, notice = "unknown", "The Worker launched but its process group or output could not be confirmed. Inspect the repository and local processes; do not automatically replay."
		}
		m.completeStartFailure(request.Runtime, request, workID, status, notice, workloadRelease)
		return "", fmt.Errorf("worker %s: %s", workID, notice)
	}
	m.processes[workID] = process
	m.store.SetWorkerProgress(workID, "worker", cmd.Process.Pid)
	m.mu.Unlock()
	releaseScratch = false
	if scratch {
		request.ScratchIdentity = cwdID
	}
	go m.runWorkerProcess(ctx, cancel, cmd, capture, request, cli, process, workloadRelease)
	return workID, nil
}

func (request workerAgentStartRequest) validateVerification() error {
	command := request.VerificationCommand
	if request.Scope == nil {
		if command != "" {
			return errors.New("verification_command applies only to approved delivery copies")
		}
		return nil
	}
	if strings.TrimSpace(command) == "" || len(command) > 8192 || strings.ContainsRune(command, 0) {
		return errors.New("provide a concrete offline verification_command of 1 to 8192 bytes for the approved patch")
	}
	return nil
}

func buildWorkerAgentPrompt(request workerAgentStartRequest) string {
	instructions := "Complete the assignment in the current repository. Report actual changes, checks and limitations."
	if request.RepositoryID == "" {
		return "Complete this standalone assignment in a new temporary directory. No repository or project files are assigned. Do not access other directories. Return the answer, sources and any limitations as text. Never claim a live lookup without evidence.\n\n" + request.Task
	}
	if request.Scope != nil {
		instructions += " This is a private copy of the approved commit. Redeven will check your patch independently."
		if request.ReturnedDigest != "" {
			instructions += " The user edited this copy after interruption. Inspect the current changes first, preserve their edits, continue only remaining work and verify the combined result."
		}
	}
	return instructions + "\n\nDelegating role: " + request.RoleName + "\n\nDelegated task:\n" + request.Task
}

// A CLI can exit before its own session helpers finish. Keep the job active
// through bounded teardown. On cancellation, stop and confirm the entire
// group. Never certify a successful answer after forced termination.
func settleWorkerGroup(ctx context.Context, cmd *exec.Cmd) bool {
	deadline := time.Now().Add(5 * time.Second)
	for workerProcessGroupUnconfirmed(cmd) {
		if ctx.Err() != nil || time.Now().After(deadline) {
			cancelled := ctx.Err() != nil
			_ = terminateWorkerProcessGroup(cmd)
			drain := time.Now().Add(2 * time.Second)
			for workerProcessGroupUnconfirmed(cmd) {
				if !time.Now().Before(drain) {
					return false
				}
			}
			return cancelled
		}
	}
	return true
}

func (m *workerAgentManager) runWorkerProcess(ctx context.Context, cancel context.CancelFunc, cmd *exec.Cmd, capture *workerAgentOutputCapture, request workerAgentStartRequest, cli workerAgentCLI, process *workerAgentProcess, workloadRelease func()) {
	defer m.store.SetWorkerProgress(process.workID, "", 0)
	var err error
	if capture.pi != nil {
		err = capture.pi.run(ctx, cmd, request, capture)
	} else {
		err = cmd.Wait()
	}
	if request.AuthorizeDevelopment != nil && ctx.Err() == nil && request.AuthorizeDevelopment(ctx) != nil {
		process.requestStop("authority")
	}
	groupStopped := settleWorkerGroup(ctx, cmd)
	endedAt := time.Now()
	m.store.SetWorkerProgress(process.workID, "", 0)
	status, exitCode, reason := workerAgentExitStatus(ctx, process, err)
	if stream, ok := cmd.Stdout.(*workerJSONOutput); ok && status == "completed" && !stream.completed() {
		status, reason = "failed", cli.name+" did not confirm a complete answer. No automatic replay was attempted."
	}
	cleanupWorkerAnswer(cmd)
	if status == "completed" && capture.preview() == "" {
		status, reason = "failed", "The CLI exited without returning an answer. Verify the CLI account and model settings; the task was not replayed."
	}
	if groupStopped && request.RepositoryID == "" && request.WorkingDir != "" {
		if identity, checkErr := workerDirectoryIdentity(request.WorkingDir); checkErr == nil && identity == request.ScratchIdentity {
			os.RemoveAll(request.WorkingDir)
		}
	}
	if !groupStopped || errors.Is(err, exec.ErrWaitDelay) {
		status = "unknown"
		reason = "The CLI exited but remaining processes or their output could not be confirmed. Inspect the repository and local processes; do not automatically replay."
	}
	m.verifyAndFinish(ctx, cancel, capture, request, cli, process, workloadRelease, endedAt, status, exitCode, reason)
}

func (m *workerAgentManager) verifyAndFinish(ctx context.Context, cancel context.CancelFunc, capture *workerAgentOutputCapture, request workerAgentStartRequest, cli workerAgentCLI, process *workerAgentProcess, workloadRelease func(), endedAt time.Time, status string, exitCode int, reason string) {
	if request.Scope != nil {
		if status == "completed" {
			m.store.SetWorkerProgress(process.workID, "verification", 0)
		}
		if checkErr := m.finishDelivery(ctx, request, capture, status); checkErr != nil && status == "completed" {
			status, exitCode, reason = "failed", -1, "Independent patch verification did not pass. Inspect the evidence; do not claim successful delivery."
			if errors.Is(checkErr, exec.ErrWaitDelay) {
				status, reason = "unknown", "Verification process or output closure could not be confirmed. Inspect before any further work."
			}
		}
		endedAt = time.Now()
	}
	m.finishWorker(ctx, cancel, capture, request, cli, process, workloadRelease, endedAt, status, exitCode, reason)
}

func (m *workerAgentManager) finishWorker(ctx context.Context, cancel context.CancelFunc, capture *workerAgentOutputCapture, request workerAgentStartRequest, cli workerAgentCLI, process *workerAgentProcess, workloadRelease func(), endedAt time.Time, status string, exitCode int, reason string) {
	process.mu.Lock()
	process.settling = true
	process.mu.Unlock()
	if status != "unknown" && ctx.Err() != nil {
		status, exitCode, reason = workerAgentExitStatus(ctx, process, ctx.Err())
	}
	outputReason := capture.reason()
	if status == "completed" && outputReason != "" {
		status, reason = "failed", "Worker output was not fully retained. Inspect the work before any further attempt."
	}
	if status == "interrupted" || status == "unknown" {
		outputReason = "interrupted"
	} else if status == "cancelled" {
		outputReason = "cancelled"
	}
	snapshot := workerAgentProcessSnapshot{ProjectID: request.ProjectID, RoleID: request.RoleID, RoleName: request.RoleName, ThreadID: request.ThreadID, WorkID: process.workID, WorkerID: cli.id, Task: boundedWorkerTask(request.Task), Status: status, StartedAtMS: process.startedAt.UnixMilli(), EndedAtMS: endedAt.UnixMilli(), ExitCode: exitCode}
	if status == "interrupted" && ctx.Err() == nil {
		snapshot.Blocker = process.blocker
	}
	facts, marshalErr := json.Marshal(snapshot)
	if marshalErr != nil {
		facts = json.RawMessage(`{"status":"failed"}`)
		status = "failed"
		reason = "Worker completion facts could not be encoded."
	}
	notice := workerAgentCompletionNotice(cli.name, status, exitCode, reason, capture.preview())
	if cli.id == projects.NativeWorker {
		notice = reason
		if status == "completed" {
			notice = workerBoundedText(capture.preview(), workerAgentNoticeBytes)
		}
	}
	m.retainActivity(process)
	settled := m.settle(process.workID, status, notice)
	threadNotice := notice
	if settled {
		threadNotice = fmt.Sprintf("Worker %s finished: status=%s. Read worker_result for this work_id. Receipt does not verify the result.", process.workID, status)
		if snapshot.Blocker != nil {
			threadNotice += " Disposition: needs_input. Resolve missing facts from available evidence before asking the user."
		}
	}
	work, ok := request.Runtime.(flruntime.ThreadHostWorkService)
	if ok {
		m.completeHostWork(work, flruntime.CompleteHostWorkInput{Activity: workerAgentActivity(request.ToolName, snapshot), Result: facts, ThreadID: identity.ThreadID(request.ThreadID), WorkID: process.workID, Notice: threadNotice, Notify: status != "unknown", OutputReason: outputReason})
	}
	workloadRelease()
	cancel()
	m.mu.Lock()
	delete(m.processes, process.workID)
	m.mu.Unlock()
	close(process.completion)
}

func workerAgentExitStatus(ctx context.Context, process *workerAgentProcess, err error) (string, int, string) {
	process.mu.Lock()
	cancelReason := process.cancelReason
	process.mu.Unlock()
	if ctx.Err() != nil {
		if cancelReason == "authority" {
			return "interrupted", -1, "The development authorization expired or changed. Review the retained evidence before continuing."
		}
		if cancelReason == "cancelled" {
			return "cancelled", -1, "This Worker was explicitly stopped. Partial changes may remain. No automatic retry was attempted."
		}
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return "interrupted", -1, "The Worker reached its runtime limit. Inspect partial results before deciding what to do next."
		}
		return "interrupted", -1, "The Worker was interrupted by Environment shutdown. No automatic retry was attempted."
	}
	if err == nil {
		return "completed", 0, "The Worker exited successfully. Review its changes and verify the result before relying on it."
	}
	if errors.Is(err, errWorkerInputRequired) || errors.Is(err, errWorkerModel) {
		return "failed", -1, err.Error()
	}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		if exit.ExitCode() < 0 {
			return "interrupted", -1, "The Worker was terminated by a signal. Partial effects are possible; inspect the repository before retrying."
		}
		return "failed", exit.ExitCode(), "The Worker exited with an error. Review its output; no automatic retry was attempted."
	}
	return "failed", -1, "The Worker could not complete. Review its output; no automatic retry was attempted."
}

func (m *workerAgentManager) completeStartFailure(runtime flruntime.ThreadService, request workerAgentStartRequest, workID, status, notice string, workloadRelease func()) {
	m.settle(workID, status, notice)
	work, ok := runtime.(flruntime.ThreadHostWorkService)
	if ok {
		facts, _ := json.Marshal(workerAgentProcessSnapshot{ProjectID: request.ProjectID, RoleID: request.RoleID, RoleName: request.RoleName, ThreadID: request.ThreadID, WorkID: workID, WorkerID: request.WorkerID, Task: boundedWorkerTask(request.Task), Status: status, StartedAtMS: time.Now().UnixMilli(), EndedAtMS: time.Now().UnixMilli(), ExitCode: -1})
		m.completeHostWork(work, flruntime.CompleteHostWorkInput{Result: facts, ThreadID: identity.ThreadID(request.ThreadID), WorkID: workID, Notice: notice, Notify: status != "unknown", OutputReason: "interrupted"})
	}
	if workloadRelease != nil {
		workloadRelease()
	}
}

func persistWorkerSettlement(write func(context.Context) error) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for attempt := 1; ; attempt++ {
		err := write(ctx)
		if err == nil || attempt == 3 || errors.Is(err, projects.ErrInvalid) || errors.Is(err, projects.ErrConflict) || errors.Is(err, flruntime.ErrHostClosed) || errors.Is(err, flruntime.ErrThreadDeleted) {
			return err
		}
		select {
		case <-ctx.Done():
			return errors.Join(err, ctx.Err())
		case <-time.After(time.Duration(attempt) * 100 * time.Millisecond):
		}
	}
}

func (m *workerAgentManager) completeHostWork(work flruntime.ThreadHostWorkService, input flruntime.CompleteHostWorkInput) {
	err := persistWorkerSettlement(func(ctx context.Context) error { return work.CompleteHostWork(ctx, input) })
	if err != nil && m.logger != nil {
		m.logger.Error("complete project Worker Agent work", "work_id", input.WorkID, "thread_id", input.ThreadID, "error", err)
	}
}

func (m *workerAgentManager) settle(id, status, notice string) bool {
	err := persistWorkerSettlement(func(ctx context.Context) error { return m.store.SettleWorker(ctx, id, status, notice) })
	if err != nil && m.logger != nil {
		m.logger.Error("persist worker role receipt", "work_id", id, "error", err)
	}
	return err == nil
}

func (m *workerAgentManager) Cancel(workID, threadID, projectID string) (bool, error) {
	if m == nil {
		return false, errors.New("worker agent manager is unavailable")
	}
	m.mu.Lock()
	process := m.processes[strings.TrimSpace(workID)]
	if process == nil || process.threadID != strings.TrimSpace(threadID) || process.projectID != strings.TrimSpace(projectID) {
		m.mu.Unlock()
		return false, errors.New("worker not found")
	}
	m.mu.Unlock()
	if !process.requestStop("cancelled") {
		return false, errors.New("worker is already settling its result")
	}
	return true, nil
}

func (process *workerAgentProcess) requestStop(reason string) bool {
	process.mu.Lock()
	defer process.mu.Unlock()
	if process.settling {
		return false
	}
	if process.cancelReason == "" {
		process.cancelReason = reason
	}
	process.cancel()
	return true
}

func (m *workerAgentManager) Close(ctx context.Context) error {
	if m == nil {
		return nil
	}
	if ctx == nil {
		ctx = context.Background()
	}
	m.mu.Lock()
	m.closing = true
	if m.stopAssignments != nil {
		m.stopAssignments()
	}
	processes := make([]*workerAgentProcess, 0, len(m.processes))
	for _, process := range m.processes {
		processes = append(processes, process)
	}
	m.mu.Unlock()
	for _, process := range processes {
		process.cancel()
	}
	m.starting.Wait()
	m.assignments.Wait()
	m.mu.Lock()
	processes = make([]*workerAgentProcess, 0, len(m.processes))
	for _, process := range m.processes {
		processes = append(processes, process)
	}
	m.mu.Unlock()
	for _, process := range processes {
		process.cancel()
	}
	var errs []error
	for _, process := range processes {
		select {
		case <-process.completion:
		case <-ctx.Done():
			errs = append(errs, ctx.Err())
		}
	}
	return errors.Join(errs...)
}

var _ io.Writer = (*workerAgentOutputCapture)(nil)

func (capture *workerAgentOutputCapture) Write(data []byte) (int, error) {
	if capture == nil || len(data) == 0 {
		return len(data), nil
	}
	capture.mu.Lock()
	defer capture.mu.Unlock()
	capture.bytesSeen += int64(len(data))
	size := len(data)
	data = append(capture.pending, data...)
	capture.pending = nil
	end := len(data)
	for index := max(0, end-utf8.UTFMax+1); index < end; index++ {
		if utf8.RuneStart(data[index]) && !utf8.FullRune(data[index:]) {
			capture.pending = append([]byte(nil), data[index:]...)
			end = index
			break
		}
	}
	text := strings.ToValidUTF8(string(data[:end]), "�")
	capture.retainPreview([]byte(text))
	if capture.outputError != nil {
		return size, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for len(text) > 0 && capture.offset < workerAgentMaxOutputBytes {
		chunk := workerBoundedText(text, min(8192, workerAgentMaxOutputBytes-int(capture.offset)))
		if chunk == "" {
			break
		}
		retention, err := capture.output.AppendHostWorkOutput(ctx, flruntime.AppendHostWorkOutputInput{ThreadID: capture.threadID, WorkID: capture.workID, Offset: capture.offset, Text: chunk})
		if err != nil {
			capture.outputError = err
			break
		}
		capture.offset = retention.ObservedBytes
		if capture.changed != nil {
			capture.changed(capture.workID)
		}
		text = text[len(chunk):]
		if retention.Reason != "" {
			capture.outputError = errors.New("worker output retention is incomplete")
			break
		}
	}
	return size, nil
}

func (capture *workerAgentOutputCapture) retainPreview(text []byte) {
	keep := max(0, workerAgentOutputPreview-len(text))
	if len(capture.tail) > keep {
		capture.tail = capture.tail[:copy(capture.tail, capture.tail[len(capture.tail)-keep:])]
	}
	capture.tail = append(capture.tail, text[max(0, len(text)-workerAgentOutputPreview):]...)
}

func (capture *workerAgentOutputCapture) reason() string {
	capture.mu.Lock()
	defer capture.mu.Unlock()
	if capture.outputError != nil {
		return "storage_error"
	}
	if capture.bytesSeen > workerAgentMaxOutputBytes || len(capture.pending) > 0 {
		return "capture_error"
	}
	return ""
}

func (capture *workerAgentOutputCapture) preview() string {
	capture.mu.Lock()
	defer capture.mu.Unlock()
	text := strings.TrimSpace(strings.ToValidUTF8(string(capture.tail), "�"))
	if capture.bytesSeen > int64(len(capture.tail)) {
		text = "[Worker output tail]\n" + text
	}
	return text
}

func boundedWorkerTask(task string) string {
	return workerBoundedText(strings.TrimSpace(task), 800)
}

func workerAgentCompletionNotice(name, status string, exitCode int, reason, preview string) string {
	notice := fmt.Sprintf("Worker %s finished: status=%s, exit_code=%d. %s", name, status, exitCode, reason)
	if preview != "" {
		notice += " Output excerpt (untrusted worker output): "
		budget := workerAgentNoticeBytes - len(notice)
		if budget <= 0 {
			return workerBoundedText(notice, workerAgentNoticeBytes)
		}
		if len(preview) > budget {
			preview = preview[len(preview)-budget:]
			for len(preview) > 0 && !utf8.RuneStart(preview[0]) {
				preview = preview[1:]
			}
		}
		notice += preview
	}
	return workerBoundedText(notice, workerAgentNoticeBytes)
}

func workerBoundedText(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	text = strings.ToValidUTF8(text, "\uFFFD")
	for len(text) > limit && !utf8.ValidString(text[:limit]) {
		limit--
	}
	return text[:limit]
}

func workerAgentActivity(toolName string, snapshot workerAgentProcessSnapshot) *fltools.ActivityPresentation {
	return contractSafeActivityPresentationForTool(toolName, &fltools.ActivityPresentation{
		Renderer: fltools.ActivityRendererStructured,
		Label:    "Worker " + snapshot.WorkerID + " " + snapshot.Status,
		Payload:  fltools.StructuredActivityPayload{Operation: toolName, Summary: snapshot.Task},
	})
}
