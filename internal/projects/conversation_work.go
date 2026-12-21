package projects

import (
	"context"
	"database/sql"
	"errors"
	"maps"
	"strings"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
)

var schemaV25 = func() map[string]string {
	current := maps.Clone(schemaV23)
	current["project_conversation_work"] = `CREATE TABLE project_conversation_work (conversation_id TEXT NOT NULL REFERENCES project_threads(thread_id), item_id TEXT NOT NULL REFERENCES project_work_items(id), request TEXT, PRIMARY KEY(conversation_id,item_id), UNIQUE(conversation_id,request))`
	current["project_conversation_items"] = `CREATE INDEX project_conversation_items ON project_conversation_work(item_id)`
	current["project_work_links"] = `CREATE VIEW project_work_links AS SELECT thread_id,item_id FROM project_work_threads UNION ALL SELECT conversation_id,item_id FROM project_conversation_work`
	return current
}()

func createConversationWork(tx *sql.Tx) error {
	for _, name := range []string{"project_conversation_work", "project_conversation_items", "project_work_links"} {
		if _, err := tx.Exec(schema[name]); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`INSERT INTO project_conversation_work(conversation_id,item_id)
 SELECT thread_id,item_id FROM project_work_threads WHERE item_id NOT IN (SELECT item_id FROM project_deliveries UNION ALL SELECT item_id FROM project_assignments) ORDER BY rowid`); err != nil {
		return err
	}
	_, err := tx.Exec(`DELETE FROM project_work_threads WHERE thread_id IN (SELECT conversation_id FROM project_conversation_work)`)
	return err
}

const reviewNoteScope = ` FROM project_worker_runs w JOIN projects p ON p.id=w.project_id
 JOIN project_work_attempts a ON a.run_id=w.id JOIN project_conversation_work link ON link.item_id=a.item_id
 JOIN project_team member ON member.project_id=p.id AND member.role_id=w.role_id
 WHERE ` + owned + ` AND p.id=? AND w.role_id=? AND link.conversation_id=? AND w.id=? AND p.archived=0 AND member.disabled=0`

func (store *Store) AddWorkerReviewNote(ctx context.Context, owner session.PersonalDataOwner, project, role, conversation, run, request, note string) error {
	note = strings.TrimSpace(note)
	if !validOwner(owner) || note == "" || !utf8.ValidString(note) || utf8.RuneCountInString(note) > 512 || request == "" {
		return ErrInvalid
	}
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_worker_review_notes SELECT w.id,?,?`+reviewNoteScope+` AND w.ended=0
 AND (SELECT count(*) FROM project_worker_review_notes WHERE run_id=w.id AND request<>?)<8
 ON CONFLICT(run_id,request) DO UPDATE SET note=excluded.note WHERE note=excluded.note`, request, note, owner.Namespace, owner.Environment, owner.User, project, role, conversation, run, request))
}

func (store *Store) WorkerReviewNotes(ctx context.Context, owner session.PersonalDataOwner, project, role, conversation, run string) ([]string, error) {
	if !validOwner(owner) {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT note FROM project_worker_review_notes WHERE run_id IN (SELECT w.id`+reviewNoteScope+` AND w.ended>0) ORDER BY rowid`, owner.Namespace, owner.Environment, owner.User, project, role, conversation, run)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var notes []string
	for rows.Next() {
		var note string
		if err := rows.Scan(&note); err != nil {
			return nil, err
		}
		notes = append(notes, note)
	}
	return notes, rows.Err()
}

func (store *Store) ConversationWork(ctx context.Context, owner session.PersonalDataOwner, project, role, conversation string) ([]WorkItem, error) {
	rows, err := store.db.QueryContext(ctx, itemSelect+` AND i.role_id=? AND i.id IN (SELECT item_id FROM project_conversation_work WHERE conversation_id=?) ORDER BY i.accepted_thread IS NOT NULL,i.created DESC,i.id LIMIT 8`, owner.Namespace, owner.Environment, owner.User, project, role, conversation)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []WorkItem
	for rows.Next() {
		item, err := scanItem(rows)
		if err != nil {
			return nil, err
		}
		item.Conversations = nil
		item.Report = ""
		item.AssignmentSummary = ""
		result = append(result, item)
	}
	return result, rows.Err()
}

func (store *Store) HasFollowableReport(ctx context.Context, owner session.PersonalDataOwner, project, role string) (bool, error) {
	var found bool
	err := store.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_work_items i JOIN projects p ON p.id=i.project_id
 JOIN project_work_attempts attempts ON attempts.item_id=i.id JOIN project_worker_runs runs ON runs.id=attempts.run_id
 WHERE `+owned+` AND p.id=? AND p.archived=0 AND i.role_id=? AND runs.ended>0
 AND EXISTS(SELECT 1 FROM project_conversation_work WHERE item_id=i.id))`, owner.Namespace, owner.Environment, owner.User, project, role).Scan(&found)
	return found, err
}

func (store *Store) RoleWorkPage(ctx context.Context, owner session.PersonalDataOwner, project, role, conversation string, offset int64) (map[string]any, error) {
	if offset < 0 {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT i.id,substr(i.goal,1,180),i.repository_id,CASE WHEN i.accepted_thread IS NOT NULL THEN 'verified' ELSE coalesce(w.status,'open') END,
 EXISTS(SELECT 1 FROM project_conversation_work WHERE item_id=i.id AND conversation_id=?)
 FROM project_work_items i JOIN projects p ON p.id=i.project_id LEFT JOIN project_worker_runs w ON w.id=(SELECT run_id FROM project_work_attempts WHERE item_id=i.id ORDER BY rowid DESC LIMIT 1)
 WHERE `+owned+` AND p.id=? AND i.role_id=? AND EXISTS(SELECT 1 FROM project_conversation_work WHERE item_id=i.id)
 ORDER BY i.created DESC,i.id LIMIT 13 OFFSET ?`, conversation, owner.Namespace, owner.Environment, owner.User, project, role, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	entries := []map[string]any{}
	for rows.Next() {
		var id, goal, repo, status string
		var linked bool
		if err := rows.Scan(&id, &goal, &repo, &status, &linked); err != nil {
			return nil, err
		}
		entries = append(entries, map[string]any{"work_item_id": id, "goal": goal, "repository_id": repo, "status": status, "linked": linked})
	}
	count := min(len(entries), 12)
	return map[string]any{"items": entries[:count], "has_more": len(entries) > count, "next_offset": offset + int64(count)}, rows.Err()
}

func (store *Store) ConversationItem(ctx context.Context, owner session.PersonalDataOwner, project, role, conversation, id string) (WorkItem, error) {
	return scanItem(store.db.QueryRowContext(ctx, itemSelect+` AND i.role_id=? AND i.id=? AND EXISTS(SELECT 1 FROM project_work_links WHERE item_id=i.id AND thread_id=?)`, owner.Namespace, owner.Environment, owner.User, project, role, id, conversation))
}

func linkConversation(ctx context.Context, tx *sql.Tx, project, role, conversation, item string) error {
	return workerChanged(tx.ExecContext(ctx, `INSERT INTO project_conversation_work(conversation_id,item_id)
 SELECT src.thread_id,i.id FROM project_threads src JOIN project_work_items i ON i.project_id=src.project_id AND i.role_id=src.role_id
 JOIN projects p ON p.id=i.project_id JOIN project_team team ON team.project_id=i.project_id AND team.role_id=i.role_id
 WHERE p.id=? AND p.archived=0 AND team.disabled=0 AND i.role_id=? AND src.thread_id=? AND i.id=?
 AND NOT EXISTS(SELECT 1 FROM project_work_threads WHERE thread_id=src.thread_id OR item_id=i.id)
 ON CONFLICT(conversation_id,item_id) DO UPDATE SET item_id=excluded.item_id`, project, role, conversation, item))
}

func (store *Store) FollowWork(ctx context.Context, owner session.PersonalDataOwner, project, role, conversation, item string) (WorkItem, error) {
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return WorkItem{}, err
	}
	defer tx.Rollback()
	if _, err := loadProject(ctx, tx, owner, project); err != nil {
		return WorkItem{}, err
	}
	if err := linkConversation(ctx, tx, project, role, conversation, item); err != nil {
		return WorkItem{}, err
	}
	if err := tx.Commit(); err != nil {
		return WorkItem{}, err
	}
	return store.ConversationItem(ctx, owner, project, role, conversation, item)
}

func (store *Store) OpenConversationWork(ctx context.Context, owner session.PersonalDataOwner, project, role, conversation, repo, goal, criteria, request string) (string, error) {
	if request == "" || len(request) > 512 {
		return "", ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	if err := roleEnabled(ctx, tx, project, role); err != nil {
		return "", err
	}
	var id, oldRepo, oldGoal, oldCriteria string
	err = tx.QueryRowContext(ctx, `SELECT i.id,i.repository_id,i.goal,i.criteria FROM project_conversation_work link JOIN project_work_items i ON i.id=link.item_id JOIN projects p ON p.id=i.project_id WHERE `+owned+` AND p.id=? AND p.archived=0 AND i.role_id=? AND link.conversation_id=? AND link.request=?`, owner.Namespace, owner.Environment, owner.User, project, role, conversation, request).Scan(&id, &oldRepo, &oldGoal, &oldCriteria)
	if err == nil {
		if oldRepo != repo || oldGoal != strings.TrimSpace(goal) || oldCriteria != strings.TrimSpace(criteria) {
			return "", ErrConflict
		}
		return id, tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	id, err = insertWorkItem(ctx, tx, owner, project, role, conversation, repo, goal, criteria, request)
	if err != nil {
		return "", err
	}
	return id, tx.Commit()
}
