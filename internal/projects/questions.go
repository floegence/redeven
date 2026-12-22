package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"strings"
	"unicode"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

// A clarification belongs to a conversation. It never authorizes an effect or owns a runtime wait.
var schema = func() map[string]string {
	current := maps.Clone(schemaV29)
	current["project_questions"] = `CREATE TABLE project_questions(
 id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, thread_id TEXT NOT NULL, role_id TEXT NOT NULL, version INTEGER NOT NULL,
 turn_id TEXT NOT NULL, run_id TEXT NOT NULL, tool_id TEXT NOT NULL, effect_id TEXT NOT NULL,
 request TEXT NOT NULL, item_id TEXT NOT NULL, attempt TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL,
 reply TEXT NOT NULL DEFAULT '', generation TEXT NOT NULL DEFAULT '', delivery_key TEXT NOT NULL UNIQUE, receipt TEXT NOT NULL DEFAULT '', invalidated INTEGER NOT NULL DEFAULT 0 CHECK(invalidated IN(0,1)),
 UNIQUE(project_id,thread_id,request), UNIQUE(thread_id,turn_id,tool_id),
 FOREIGN KEY(project_id,thread_id) REFERENCES project_threads(project_id,thread_id),
 FOREIGN KEY(project_id,role_id,version) REFERENCES project_role_versions(project_id,id,version))`
	return current
}()

func createQuestions(tx *sql.Tx) error {
	_, err := tx.Exec(schema["project_questions"])
	return err
}

type QuestionOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}
type QuestionField struct {
	ID      string           `json:"id"`
	Label   string           `json:"label"`
	Kind    string           `json:"kind"`
	Options []QuestionOption `json:"options,omitempty"`
}
type Ask struct {
	Request string          `json:"request_id"`
	Item    string          `json:"work_item_id,omitempty"`
	Attempt string          `json:"related_work_id,omitempty"`
	Title   string          `json:"title"`
	Fields  []QuestionField `json:"questions"`
}
type Answer struct {
	ID     string `json:"id"`
	Option string `json:"option_id,omitempty"`
	Text   string `json:"text,omitempty"`
}
type Reply struct {
	Dismiss bool     `json:"dismiss,omitempty"`
	Answers []Answer `json:"answers,omitempty"`
}
type Question struct {
	Ask
	ID         string `json:"question_id"`
	Thread     string `json:"thread_id"`
	Role       string `json:"role_id"`
	Turn       string `json:"turn_id"`
	Run        string `json:"run_id"`
	State      string `json:"state"`
	Reply      *Reply `json:"reply,omitempty"`
	Key        string `json:"-"`
	Generation string `json:"-"`
}

func validLabel(value string, max int) bool {
	return len(value) <= max && strings.TrimSpace(value) != "" && strings.IndexFunc(value, func(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\t' }) < 0
}
func (a Ask) valid() bool {
	if !validLabel(a.Request, 128) || !validLabel(a.Title, 240) || len(a.Fields) < 1 || len(a.Fields) > 8 || a.Attempt != "" && a.Item == "" {
		return false
	}
	ids := map[string]bool{}
	for _, f := range a.Fields {
		if !validLabel(f.ID, 64) || ids[f.ID] || !validLabel(f.Label, 1024) || len(f.Options) > 12 {
			return false
		}
		ids[f.ID] = true
		switch f.Kind {
		case "write":
			if len(f.Options) != 0 {
				return false
			}
		case "select", "select_or_write":
			if len(f.Options) == 0 {
				return false
			}
		default:
			return false
		}
		options, labels := map[string]bool{}, map[string]bool{}
		for _, o := range f.Options {
			if !validLabel(o.ID, 64) || options[o.ID] || !validLabel(o.Label, 1024) || labels[o.Label] {
				return false
			}
			options[o.ID] = true
			labels[o.Label] = true
		}
	}
	return true
}
func (q Question) accepts(reply Reply) bool {
	if reply.Dismiss {
		return len(reply.Answers) == 0
	}
	if len(reply.Answers) != len(q.Fields) {
		return false
	}
	for i, f := range q.Fields {
		a := reply.Answers[i]
		if a.ID != f.ID {
			return false
		}
		if a.Option == "" {
			if f.Kind == "select" || !validLabel(a.Text, 4096) {
				return false
			}
			continue
		}
		if a.Text != "" {
			return false
		}
		found := false
		for _, o := range f.Options {
			if o.ID == a.Option {
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}

// Check the same live binding at publication and acceptance. A newer role revision
// invalidates an outstanding request even when its original chat remains readable.
const questionLive = `q.invalidated=0 AND p.archived=0 AND m.disabled=0 AND q.version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=p.id AND id=m.role_id)
 AND (q.item_id='' OR EXISTS(SELECT 1 FROM project_work_items i JOIN project_work_links l ON l.item_id=i.id
 WHERE i.project_id=p.id AND i.id=q.item_id AND i.role_id=q.role_id AND l.thread_id=q.thread_id AND i.accepted_thread IS NULL
 AND q.attempt=COALESCE((SELECT run_id FROM project_work_attempts WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1),'')))`
const questionFrom = questionFromUnscoped + ` AND ` + owned + ` AND p.id=? `
const questionSelect = `SELECT q.body,q.id,q.thread_id,q.role_id,q.turn_id,q.run_id,q.reply,q.delivery_key,q.generation,
 CASE WHEN q.receipt<>'' THEN 'delivered' WHEN q.reply<>'' AND json_extract(q.reply,'$.dismiss')=1 THEN 'dismissed'
 WHEN NOT (` + questionLive + `) THEN 'expired' WHEN q.reply<>'' THEN 'saved' ELSE 'pending' END` + questionFrom

func scanQuestion(row interface{ Scan(...any) error }) (Question, error) {
	var q Question
	var body, reply string
	err := row.Scan(&body, &q.ID, &q.Thread, &q.Role, &q.Turn, &q.Run, &reply, &q.Key, &q.Generation, &q.State)
	if errors.Is(err, sql.ErrNoRows) {
		return q, ErrMissing
	}
	if err != nil {
		return q, err
	}
	if err = json.Unmarshal([]byte(body), &q.Ask); err == nil && reply != "" {
		err = json.Unmarshal([]byte(reply), &q.Reply)
	}
	return q, err
}
func (s *Store) PublishQuestion(ctx context.Context, owner session.PersonalDataOwner, b ThreadBinding, turn, run, tool, effect string, a Ask) (Question, error) {
	var zero Question
	if !a.valid() || b.Disabled || b.Archived || turn == "" || run == "" || tool == "" || effect == "" || b.Delivery || b.WorkItemID != "" && b.WorkItemID != a.Item {
		return zero, ErrInvalid
	}
	raw, err := json.Marshal(a)
	if err != nil || len(raw) > 16384 {
		return zero, ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return zero, err
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(ctx, `INSERT INTO project_questions(id,project_id,thread_id,role_id,version,turn_id,run_id,tool_id,effect_id,request,item_id,attempt,body,created,delivery_key)
 SELECT ?,p.id,t.thread_id,t.role_id,(SELECT MAX(version) FROM project_role_versions WHERE project_id=p.id AND id=t.role_id),?,?,?,?,?,?,?,?,?,?
 FROM projects p JOIN project_threads t ON t.project_id=p.id WHERE `+owned+` AND p.id=? AND t.thread_id=? AND t.role_id=? AND t.role_version=? AND p.archived=0 AND EXISTS(SELECT 1 FROM project_team WHERE project_id=p.id AND role_id=t.role_id AND disabled=0) ON CONFLICT DO NOTHING`,
		uuid.NewString(), turn, run, tool, effect, a.Request, a.Item, a.Attempt, string(raw), nowUnixMilli(), uuid.NewString(), owner.Namespace, owner.Environment, owner.User, b.ProjectID, b.ThreadID, b.RoleID, b.RoleVersion)
	if err != nil {
		return zero, err
	}
	q, err := scanQuestion(tx.QueryRowContext(ctx, questionSelect+` AND q.thread_id=? AND q.request=? AND q.body=? AND q.role_id=?`, owner.Namespace, owner.Environment, owner.User, b.ProjectID, b.ThreadID, a.Request, string(raw), b.RoleID))
	if errors.Is(err, ErrMissing) || q.State == "expired" {
		return zero, ErrConflict
	}
	if err != nil {
		return zero, err
	}
	return q, tx.Commit()
}
func (s *Store) Questions(ctx context.Context, owner session.PersonalDataOwner, project string) ([]Question, error) {
	rows, err := s.db.QueryContext(ctx, questionSelect+` ORDER BY q.created,q.id`, owner.Namespace, owner.Environment, owner.User, project)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []Question{}
	for rows.Next() {
		q, err := scanQuestion(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, q)
	}
	return result, rows.Err()
}

// Commit the exact ordered answer set and immutable delivery key before invoking
// Floret. Identical concurrent submissions share one key and cannot overwrite it.
func (s *Store) AnswerQuestion(ctx context.Context, owner session.PersonalDataOwner, project, id, generation string, reply Reply) (Question, error) {
	args := []any{owner.Namespace, owner.Environment, owner.User, project, id}
	q, err := scanQuestion(s.db.QueryRowContext(ctx, questionSelect+` AND q.id=?`, args...))
	if err != nil {
		return q, err
	}
	if !q.accepts(reply) {
		return q, ErrInvalid
	}
	raw, err := json.Marshal(reply)
	if err != nil || len(raw) > 24576 {
		return q, ErrInvalid
	}
	err = workerChanged(s.db.ExecContext(ctx, `UPDATE project_questions SET reply=?,generation=? WHERE id IN (SELECT q.id`+questionFrom+`AND q.id=? AND `+questionLive+` AND (q.reply='' OR (q.reply=? AND q.generation=?)))`, string(raw), generation, owner.Namespace, owner.Environment, owner.User, project, id, string(raw), generation))
	if err != nil {
		return q, err
	}
	return scanQuestion(s.db.QueryRowContext(ctx, questionSelect+` AND q.id=?`, args...))
}
func (s *Store) ConfirmQuestion(ctx context.Context, q Question, receipt string) error {
	if receipt == "" || receipt != q.Key || q.State != "saved" {
		return ErrInvalid
	}
	return workerChanged(s.db.ExecContext(ctx, `UPDATE project_questions SET receipt=? WHERE id=? AND delivery_key=? AND reply<>'' AND (receipt='' OR receipt=?)`, receipt, q.ID, q.Key, receipt))
}

// OpenQuestions supplies only the current coordinator's bounded reference index.
func (s *Store) OpenQuestions(ctx context.Context, owner session.PersonalDataOwner, project, role, thread string) ([]map[string]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT q.id,q.item_id,q.attempt,json_extract(q.body,'$.title')`+questionFrom+` AND q.role_id=? AND q.thread_id=? AND q.reply='' AND `+questionLive+` ORDER BY q.created DESC LIMIT 16`, owner.Namespace, owner.Environment, owner.User, project, role, thread)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var entries []map[string]string
	for rows.Next() {
		var id, item, attempt, title string
		if err := rows.Scan(&id, &item, &attempt, &title); err != nil {
			return nil, err
		}
		entries = append(entries, map[string]string{"question_id": id, "work_item_id": item, "related_work_id": attempt, "title": title})
	}
	return entries, rows.Err()
}

const noPendingQuestion = ` AND NOT EXISTS(SELECT 1` + questionFromUnscoped + ` AND q.item_id=i.id AND q.reply='' AND ` + questionLive + `)`
const questionFromUnscoped = ` FROM project_questions q JOIN projects p ON p.id=q.project_id JOIN project_team m ON m.project_id=p.id AND m.role_id=q.role_id WHERE 1`
