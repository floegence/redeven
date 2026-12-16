package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/floret/v7/threadquery"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/logsafe"
)

type terminalSealedChunk struct {
	Seq  int64  `json:"seq"`
	Text string `json:"text"`
}
type terminalSealedOutput struct {
	Version  int                     `json:"version"`
	Snapshot terminalProcessSnapshot `json:"snapshot"`
	Chunks   []terminalSealedChunk   `json:"chunks"`
}

func (r *run) bindTerminalWork(ctx context.Context, req *terminalProcessStartRequest) error {
	work, ok := r.threadRuntime.(flruntime.ThreadHostWorkService)
	if !ok {
		return errors.New("terminal durable execution service unavailable")
	}
	output, ok := r.threadRuntime.(flruntime.ThreadOutputService)
	if !ok {
		return errors.New("terminal durable output service unavailable")
	}
	auth, ok := floretToolExecutionAuthorizationFromContext(ctx, req.ToolID, req.ToolName)
	if !ok {
		return errors.New("terminal effect authorization unavailable")
	}
	if err := work.BindHostWork(ctx, flruntime.BindHostWorkInput{ThreadID: identity.ThreadID(req.ThreadID), TurnID: identity.TurnID(req.TurnID), RunID: identity.RunID(req.RunID), ToolCallID: req.ToolID, EffectAttemptID: auth.effectAttemptID, WorkID: req.ProcessID, StreamOutput: true}); err != nil {
		return err
	}
	req.OutputRef = (fltools.OutputReference{ThreadID: identity.ThreadID(req.ThreadID), Kind: "host_work", ID: req.ProcessID}).String()
	var observed int64
	req.CaptureOutput = func(text string) (flruntime.ToolOutputRetention, error) {
		persist, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		retention, err := output.AppendHostWorkOutput(persist, flruntime.AppendHostWorkOutputInput{ThreadID: identity.ThreadID(req.ThreadID), WorkID: req.ProcessID, Offset: observed, Text: text})
		if err == nil {
			observed = retention.ObservedBytes
		}
		return retention, err
	}
	req.ReadOutput = func(ctx context.Context, after, maxBytes int64) (flruntime.HostWorkOutputChunkPage, error) {
		return output.ReadHostWorkOutputChunks(ctx, flruntime.HostWorkOutputChunksInput{ThreadID: identity.ThreadID(req.ThreadID), WorkID: req.ProcessID, AfterSeq: after, MaxBytes: int(maxBytes)})
	}
	req.ReadOverview = func(ctx context.Context, maxBytes int) (string, *threadquery.ContentRange, error) {
		first, err := req.ReadOutput(ctx, 0, terminalProcessModelReadBytes)
		if err != nil {
			return "", nil, err
		}
		page := applyTerminalOutputPage(terminalProcessSnapshot{}, first)
		if !first.HasMore {
			v := fltools.BuildOutputProjection(fltools.Result{Text: page.Output}, fltools.OutputPolicy{VisibleMaxBytes: maxBytes, Strategy: fltools.OutputHeadTail, PreserveFullSet: true})
			if v.Omitted == nil {
				return page.Output, nil, nil
			}
			return v.VisibleText, &threadquery.ContentRange{Source: req.OutputRef, StartByte: int64(v.Omitted.StartByte), EndByte: int64(v.Omitted.EndByte)}, nil
		}
		tail, err := req.ReadOutput(ctx, max(first.LastSeq, first.LatestSeq-3), terminalProcessUIReadBytes)
		if err != nil {
			return "", nil, err
		}
		const marker = "\n[... middle omitted ...]\n"
		budget := (maxBytes - len(marker)) / 2
		head := fltools.BuildOutputProjection(fltools.Result{Text: page.Output}, fltools.OutputPolicy{VisibleMaxBytes: budget, Strategy: fltools.OutputHead, PreserveFullSet: true}).VisibleText
		var suffix strings.Builder
		var lastSeq int64
		for _, chunk := range tail.Chunks {
			if chunk.Seq > first.LatestSeq {
				break
			}
			suffix.WriteString(chunk.Text)
			lastSeq = chunk.Seq
		}
		if lastSeq != first.LatestSeq {
			return "", nil, errors.New("retained output overview incomplete")
		}
		last := fltools.BuildOutputProjection(fltools.Result{Text: suffix.String()}, fltools.OutputPolicy{VisibleMaxBytes: budget, Strategy: fltools.OutputTail, PreserveFullSet: true}).VisibleText
		return head + marker + last, &threadquery.ContentRange{Source: req.OutputRef, StartByte: int64(len(head)), EndByte: first.RetainedBytes - int64(len(last))}, nil
	}
	permit, _ := ctx.Value(workspaceReviewKey{}).(*workspaceReviewPermit)
	reviewed := permit.automatic()
	req.Complete = func(p *terminalProcess) error {
		// Initial PTY input can still report failure after the process exits.
		<-p.initialResultReady
		p.mu.Lock()
		snapshot := p.snapshotLocked(terminalProcessTailCapBytes)
		// Activity is a preview. Select complete UTF-8 chunks independently of
		// the sealed retained output so its sequence watermark stays truthful.
		preview := p.snapshotLocked(activityPayloadStringLimit)
		// The canonical call already owns these fields; completion only adds
		// the bounded output and final facts and must not overwrite the command.
		preview.Command, preview.Cwd = "", ""
		factsSnapshot := snapshot
		factsSnapshot.Output, factsSnapshot.Command, factsSnapshot.Cwd = "", "", ""
		if factsSnapshot.Error != nil {
			copy := *factsSnapshot.Error
			copy.Message = terminalBoundedText(copy.Message, 2048)
			factsSnapshot.Error = &copy
		}
		reason := p.captureReason
		if reason == "" && p.settlementErr != nil {
			reason = "capture_error"
		}
		p.mu.Unlock()
		notice := terminalCompletionNotice(snapshot)
		persist, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if snapshot.HasMore || snapshot.Truncated || len(snapshot.Output) > 1100 {
			const label = " Output overview:\n"
			const hint = "\ncontent_read: "
			// Reserve enough room for the complete args, including both byte positions.
			reserve, _ := json.Marshal(threadquery.ContentRange{Source: req.OutputRef, StartByte: 1<<53 - 1, EndByte: 1<<53 - 1})
			budget := 2048 - len(notice) - len(label) - len(hint) - len(reserve)
			if budget > 64 {
				if text, read, err := req.ReadOverview(persist, budget); err == nil {
					notice += label + text
					if read != nil {
						args, _ := json.Marshal(read)
						notice += hint + string(args)
					}
				}
			}
		}
		facts, _ := json.Marshal(factsSnapshot)
		// Settlement updates the original tool; it does not authorize a new turn.
		activity := terminalProcessActivity(preview)
		if reviewed {
			markWorkspaceReview(activity, permit.verdict)
		}
		err := work.CompleteHostWork(persist, flruntime.CompleteHostWorkInput{Activity: activity, Result: facts, ThreadID: identity.ThreadID(req.ThreadID), WorkID: req.ProcessID, Notice: notice, Notify: false, OutputReason: reason})
		if err != nil && r.log != nil {
			r.log.Error("ai: terminal completion persistence failed", "thread_id", logsafe.Text(req.ThreadID, 256), "run_id", logsafe.Text(req.RunID, 256), "process_id", logsafe.Text(req.ProcessID, 256), "error", logsafe.Error(err))
		}
		return err
	}
	return nil
}

func terminalCompletionNotice(s terminalProcessSnapshot) string {
	notice := fmt.Sprintf("Terminal %s finished: status=%s, exit_code=%d. Retained output sequences %d..%d; truncated=%t.", s.ProcessID, s.Status, s.ExitCode, s.FirstSeq, s.LatestSeq, s.Truncated)
	if s.NetworkError != "" {
		notice += " Sandbox network observation: " + string(s.NetworkError) + "."
	}
	if !s.HasMore && !s.Truncated && len(s.Output) <= 1100 {
		notice += " Output: " + s.Output
	} else {
		notice += " Read retained output with terminal_read using this process_id and after_seq=0."
	}
	if s.Retention != nil {
		notice += fmt.Sprintf(" Retained UTF-8 bytes=%d; capture_reason=%s.", s.Retention.RetainedBytes, s.Retention.Reason)
	}
	if s.outputUTF8Repaired {
		notice += " Invalid source UTF-8 bytes were replaced."
	}
	return notice
}

func (r *run) settleTerminalStartFailure(req terminalProcessStartRequest, startErr error) error {
	work, ok := r.threadRuntime.(flruntime.ThreadHostWorkService)
	if !ok {
		return errors.New("terminal durable execution service unavailable")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	snapshot := terminalProcessSnapshot{ProcessID: req.ProcessID, EndpointID: req.EndpointID, ThreadID: req.ThreadID, TurnID: req.TurnID, RunID: req.RunID, ToolID: req.ToolID, ToolName: req.ToolName, Status: "not_started", Observation: "unavailable", OutputAvailability: "unavailable", ExecutionLocation: ToolTargetModeLocalRuntime}
	facts, err := json.Marshal(snapshot)
	if err != nil {
		return err
	}
	return work.CompleteHostWork(ctx, flruntime.CompleteHostWorkInput{Result: facts, ThreadID: identity.ThreadID(req.ThreadID), WorkID: req.ProcessID, Notice: "Terminal " + req.ProcessID + " could not be started; no process handle was acquired.", Notify: false})
}

func readSealedTerminal(ctx context.Context, service flruntime.ThreadService, thread identity.ThreadID, id string, after, maxBytes int64) (terminalProcessSnapshot, error) {
	if after < 0 || maxBytes < terminalProcessOutputChunkBytes {
		return terminalProcessSnapshot{}, errors.New("invalid terminal output page")
	}
	work, ok := service.(flruntime.ThreadHostWorkService)
	if !ok {
		return terminalProcessSnapshot{}, errors.New("terminal durable execution service unavailable")
	}
	works, err := work.ListHostWork(ctx, thread)
	if err != nil {
		return terminalProcessSnapshot{}, err
	}
	for _, w := range works {
		if w.WorkID != id {
			continue
		}
		snapshot := terminalProcessSnapshot{ProcessID: id, ThreadID: thread.String(), TurnID: w.TurnID.String(), RunID: w.RunID.String(), ToolID: w.ToolCallID, ToolName: "terminal_exec", Status: "unknown", ExecutionLocation: ToolTargetModeLocalRuntime, Observation: "unavailable", OutputAvailability: "unavailable"}
		if len(w.Result) > 0 {
			if json.Unmarshal(w.Result, &snapshot) != nil || snapshot.ProcessID != id || snapshot.TurnID != w.TurnID.String() || snapshot.RunID != w.RunID.String() || snapshot.ToolID != w.ToolCallID || snapshot.Status == terminalProcessStatusRunning {
				return snapshot, errors.New("terminal result facts are invalid")
			}
			snapshot.Observation = "unavailable"
			snapshot.OutputAvailability = "unavailable"
			snapshot.ThreadID = thread.String()
		}
		if w.Inherited {
			snapshot.Observation = "source_thread"
		}
		if w.StreamingOutput {
			output, ok := service.(flruntime.ThreadOutputService)
			if !ok {
				return snapshot, errors.New("terminal durable output service unavailable")
			}
			page, err := output.ReadHostWorkOutputChunks(ctx, flruntime.HostWorkOutputChunksInput{ThreadID: thread, WorkID: id, AfterSeq: after, MaxBytes: int(maxBytes)})
			if err != nil {
				return snapshot, err
			}
			snapshot.OutputRef = (fltools.OutputReference{ThreadID: thread, Kind: "host_work", ID: id}).String()
			return applyTerminalOutputPage(snapshot, page), nil
		}
		if !w.OutputAvailable {
			return snapshot, nil
		}
		output, err := work.ReadHostWorkOutput(ctx, thread, id)
		if err != nil {
			return snapshot, err
		}
		var sealed terminalSealedOutput
		var facts terminalProcessSnapshot
		if json.Unmarshal([]byte(output), &sealed) != nil || json.Unmarshal(w.Result, &facts) != nil || validateSealedTerminal(sealed, facts) != nil {
			return snapshot, errors.New("sealed terminal output is invalid")
		}
		s := sealed.Snapshot
		if after < 0 || after > s.LatestSeq {
			return snapshot, errors.New("invalid after_seq")
		}
		var b strings.Builder
		first, last := int64(0), after
		for _, c := range sealed.Chunks {
			if c.Seq <= after {
				continue
			}
			if b.Len() > 0 && int64(b.Len()+len(c.Text)) > maxBytes {
				break
			}
			if first == 0 {
				first = c.Seq
			}
			last = c.Seq
			b.WriteString(c.Text)
		}
		s.Output = b.String()
		s.FirstSeq = first
		s.LastSeq = last
		s.HasMore = last < s.LatestSeq
		s.Truncated = len(sealed.Chunks) > 0 && after+1 < sealed.Chunks[0].Seq
		s.Observation = "unavailable"
		s.OutputAvailability = "retained"
		s.ThreadID = thread.String()
		if w.Inherited {
			s.Observation = "source_thread"
		}
		return s, nil
	}
	return terminalProcessSnapshot{}, errors.New("terminal process not found")
}

func validateSealedTerminal(sealed terminalSealedOutput, facts terminalProcessSnapshot) error {
	if sealed.Version != 1 || !reflect.DeepEqual(sealed.Snapshot, facts) || facts.Output != "" || facts.LatestSeq < 0 || facts.TotalBytes < 0 {
		return errors.New("invalid terminal output identity")
	}
	var previous, bytes int64
	for i, chunk := range sealed.Chunks {
		if chunk.Seq <= 0 || i > 0 && chunk.Seq != previous+1 || len(chunk.Text) == 0 || len(chunk.Text) > terminalProcessOutputChunkBytes || !utf8.ValidString(chunk.Text) {
			return errors.New("invalid terminal output sequence")
		}
		previous = chunk.Seq
		bytes += int64(len(chunk.Text))
	}
	if previous != facts.LatestSeq || !facts.InvalidUTF8Replaced && bytes > facts.TotalBytes || bytes > terminalProcessTailCapBytes {
		return errors.New("invalid terminal output range")
	}
	return nil
}

func terminalBoundedText(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	end := limit
	for end > 0 && !utf8.RuneStart(text[end]) {
		end--
	}
	return text[:end]
}
