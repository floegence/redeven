package ai

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

// CanAccessProjectQuestions applies the same live login and execution boundary
// to question bodies, saved replies and write operations.
func CanAccessProjectQuestions(meta *session.Meta) bool {
	return liveInteractivePrincipal(meta)
}

// Answers are user data on the originating thread. Never translate them to a
// runtime prompt response, approval, terminal input, or Worker command.
func (s *Service) AnswerProjectQuestion(ctx context.Context, meta *session.Meta, project, id string, reply projects.Reply) (projects.Question, error) {
	var empty projects.Question
	scope, ok := projectThreadScope(ctx)
	if !ok || !CanAccessProjectQuestions(meta) || scope.ProjectID != project || scope.Owner != meta.PersonalOwner() {
		return empty, ErrProjectThreadScope
	}
	s.mu.Lock()
	manager := s.workerAgents
	s.mu.Unlock()
	if manager == nil || manager.store == nil {
		return empty, ErrProjectThreadScope
	}
	store := manager.store
	q, err := store.AnswerQuestion(ctx, scope.Owner, project, id, s.StorageGeneration(), reply)
	if err != nil || q.State != "saved" {
		return q, err
	}
	if !CanAccessProjectQuestions(meta) {
		return empty, ErrProjectThreadScope
	}
	// The server-only random delivery key survives restarts. SendUserTurn serializes
	// duplicates, checks the original input via LookupSend and uses SendAck.
	input, err := json.Marshal(struct {
		Question string            `json:"question_id"`
		Work     string            `json:"work_item_id,omitempty"`
		Attempt  string            `json:"related_work_id,omitempty"`
		Answers  []projects.Answer `json:"answers"`
	}{q.ID, q.Item, q.Attempt, q.Reply.Answers})
	if err != nil {
		return empty, err
	}
	var body strings.Builder
	body.WriteString(q.Title)
	for i, a := range q.Reply.Answers {
		field := q.Fields[i]
		value := a.Text
		for _, option := range field.Options {
			if option.ID == a.Option {
				value = option.Label
				break
			}
		}
		body.WriteString("\n\n" + field.Label + "\n" + value)
	}
	ack, err := s.SendUserTurn(ctx, meta, SendUserTurnRequest{ThreadID: q.Thread, StorageGeneration: q.Generation, ClientRequestID: q.Key, SubmissionMode: "queue",
		Input: RunInput{Text: body.String()}, projectAnswer: &flruntime.MessageContextItem{Kind: "project_answer", Title: "Project answer (user input only, no authorization)", Text: string(input)},
	})
	if err != nil {
		return empty, err
	}
	if ack.ThreadID != q.Thread || ack.ClientRequestID != q.Key || (ack.TurnID == "" && ack.QueueID == "") {
		return empty, ErrTurnIdempotencyConflict
	}
	if err = store.ConfirmQuestion(ctx, q, ack.ClientRequestID); err != nil {
		return empty, err
	}
	q.State = "delivered"
	return q, nil
}

// Publish routing hints only. Opening a hint reads the current native decision
// from its own thread. A conversation with several tasks never guesses an item.
type ProjectAttention struct {
	Thread string `json:"thread_id"`
	Role   string `json:"project_role_id"`
	Title  string `json:"title"`
	Item   string `json:"work_item_id,omitempty"`
	State  string `json:"run_status"`
}

func (s *Service) ProjectAttention(ctx context.Context, meta *session.Meta, project string) ([]ProjectAttention, error) {
	s.mu.Lock()
	manager := s.workerAgents
	s.mu.Unlock()
	previews := map[string]bool{}
	if manager != nil && session.AllowsProcessLaunch(meta) {
		manager.mu.Lock()
		for id, p := range manager.previews {
			if p.project == project && p.owner == meta.PersonalOwner() && time.Now().Before(p.until) {
				previews[id] = true
			}
		}
		manager.mu.Unlock()
	}
	result := []ProjectAttention{}
	cursor := ""
	for {
		page, err := s.ListProjectThreads(ctx, meta, project, 200, cursor)
		if err != nil {
			return nil, err
		}
		for _, t := range page.Threads {
			if t.SummaryUnavailable != nil {
				return nil, ErrProjectThreadScope
			}
			state := t.RunStatus
			switch {
			case t.ApprovalPendingCount > 0 || t.ApprovalPending != nil && *t.ApprovalPending:
				state = "waiting_approval"
			case t.WaitingPrompt != nil:
				state = "waiting_user"
			case previews[t.ThreadID]:
				state = "waiting_approval"
			case state != "waiting_user" && state != "waiting_approval":
				continue
			}
			result = append(result, ProjectAttention{t.ThreadID, t.ProjectRoleID, t.Title, t.ProjectWorkItemID, state})
		}
		if page.NextCursor == "" {
			return result, nil
		}
		cursor = page.NextCursor
	}
}
