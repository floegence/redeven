package projects

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"maps"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var schemaV9 = func() map[string]string {
	current := maps.Clone(schemaV8)
	current["project_channel_routes"] = `CREATE TABLE project_channel_routes(id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id), role_id TEXT NOT NULL, revision INTEGER NOT NULL, enabled_at INTEGER NOT NULL)`
	current["project_channel_requests"] = `CREATE TABLE project_channel_requests(id TEXT PRIMARY KEY NOT NULL, route TEXT NOT NULL REFERENCES project_channel_routes(id), message TEXT NOT NULL, sender TEXT NOT NULL, address TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, revision INTEGER NOT NULL, item_id TEXT UNIQUE REFERENCES project_work_items(id), reply TEXT NOT NULL DEFAULT '', UNIQUE(route,message))`
	return current
}()

func createChannels(tx *sql.Tx) error {
	for _, table := range []string{"project_channel_routes", "project_channel_requests"} {
		if _, err := tx.Exec(schemaV9[table]); err != nil {
			return err
		}
	}
	return nil
}

type ChannelRequest struct {
	DevelopmentStatus string `json:"development_status,omitempty"`
	CanVerify         bool   `json:"can_verify,omitempty"`
	AnswerStatus      string `json:"answer_status,omitempty"`
	Excerpt           int    `json:"excerpt,omitempty"`
	AnswerDigest      string `json:"answer_digest,omitempty"`
	AnswerModel       string `json:"answer_model,omitempty"`
	ID                string `json:"id"`
	Message           string `json:"message"`
	Sender            string `json:"sender"`
	Address           string `json:"address"`
	Body              string `json:"body"`
	Created           int64  `json:"created"`
	Item              string `json:"work_item_id,omitempty"`
	Reply             string `json:"reply,omitempty"`
}

type ChannelState struct {
	Development  *DevelopmentGrant `json:"development,omitempty"`
	Answers      *AnswerGrant      `json:"answers,omitempty"`
	ReceivedAt   int64             `json:"received_at,omitempty"`
	ReceiptUntil int64             `json:"receipt_until,omitempty"`
	Role         string            `json:"role_id"`
	Revision     int64             `json:"revision"`
	Requests     []ChannelRequest  `json:"requests"`
}

func (store *Store) SetChannel(ctx context.Context, owner session.PersonalDataOwner, project, route, role string, revision int64) error {
	if !validOwner(owner) || uuid.Validate(route) != nil || role != "" && uuid.Validate(role) != nil || revision < 0 {
		return ErrInvalid
	}
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_channel_routes(id,project_id,role_id,revision,enabled_at)
	 SELECT ?,p.id,?,1,? FROM projects p WHERE `+owned+` AND p.id=? AND p.archived=0
	 AND (?='' OR EXISTS(SELECT 1 FROM project_team WHERE project_id=p.id AND role_id=? AND disabled=0))
	 AND ?=COALESCE((SELECT revision FROM project_channel_routes WHERE id=? AND project_id=p.id),0)
	 ON CONFLICT(id) DO UPDATE SET role_id=excluded.role_id,revision=revision+1,enabled_at=excluded.enabled_at WHERE project_id=excluded.project_id AND role_id<>excluded.role_id`,
		route, role, nowUnixMilli(), owner.Namespace, owner.Environment, owner.User, project, role, role, revision, route))
}

func (store *Store) ReceiveChannel(ctx context.Context, project, route string, input ChannelRequest) error {
	return store.receiveChannel(ctx, project, route, 0, input)
}

func (store *Store) ReceiveManagedChannel(ctx context.Context, link ChannelLink, input ChannelRequest) error {
	if link.Revision <= 0 || link.Account == "" || link.Role == "" {
		return ErrInvalid
	}
	return store.receiveChannel(ctx, link.Project, link.ID, link.Revision, input)
}

func (store *Store) receiveChannel(ctx context.Context, project, route string, revision int64, input ChannelRequest) error {
	if input.Message == "" || input.Sender == "" || input.Address == "" || strings.TrimSpace(input.Body) == "" || len(input.Body) > 2048 || input.Created <= 0 || input.Created > nowUnixMilli()+60000 {
		return ErrInvalid
	}
	_, err := store.db.ExecContext(ctx, `INSERT INTO project_channel_requests(id,route,message,sender,address,body,created,revision)
	 SELECT ?,r.id,?,?,?,?,?,r.revision FROM project_channel_routes r JOIN projects p ON r.project_id=p.id JOIN project_team m ON m.project_id=p.id AND m.role_id=r.role_id
	 LEFT JOIN project_channel_links l ON l.id=r.id
	 WHERE r.id=? AND p.id=? AND p.archived=0 AND m.disabled=0 AND r.enabled_at<=?
	 AND ((l.id IS NULL AND ?=0) OR (l.account IS NOT NULL AND r.revision=?))
	 ON CONFLICT(route,message) DO NOTHING`, uuid.NewString(), input.Message, input.Sender, input.Address, input.Body, input.Created, route, project, input.Created, revision, revision)
	return err
}

func (store *Store) Channel(ctx context.Context, owner session.PersonalDataOwner, project, route string) (ChannelState, error) {
	state := ChannelState{Requests: []ChannelRequest{}}
	err := store.db.QueryRowContext(ctx, `SELECT COALESCE(MAX(g.expires),0) FROM project_reply_grants g JOIN project_channel_routes r ON r.id=g.route AND r.revision=g.revision JOIN projects p ON p.id=r.project_id JOIN project_team m ON m.project_id=p.id AND m.role_id=r.role_id WHERE `+owned+` AND p.id=? AND r.id=? AND p.archived=0 AND m.disabled=0 AND g.expires>? AND g.role_version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=p.id AND id=m.role_id)`, owner.Namespace, owner.Environment, owner.User, project, route, nowUnixMilli()).Scan(&state.ReceiptUntil)
	if err != nil {
		return state, err
	}
	state.Development, err = activeDevelopment(ctx, store.db, owner, project, route)
	if err != nil {
		return state, err
	}
	state.Answers, err = activeAnswers(ctx, store.db, owner, project, route)
	if err != nil {
		return state, err
	}
	rows, err := store.db.QueryContext(ctx, `SELECT r.role_id,r.revision,q.id,q.message,q.sender,q.address,q.body,q.created,COALESCE(q.item_id,''),q.reply,
	 CASE WHEN a.request IS NULL THEN '' WHEN a.outbound=1 THEN 'outbound' WHEN a.grant_id<>? THEN 'review' WHEN a.choice>0 THEN 'draft' WHEN a.choice=-1 AND a.started>? THEN 'running' ELSE 'review' END,
	 MAX(0,COALESCE(a.choice,0)),COALESCE(a.digest,''),COALESCE(a.model,''),EXISTS(SELECT 1 FROM project_reply_proofs proof WHERE proof.request=q.id AND q.reply='unknown'),
 CASE WHEN job.request IS NULL AND q.item_id IS NULL AND q.reply='' AND q.body GLOB '/develop *' AND EXISTS(SELECT 1 FROM project_development_grants pending WHERE pending.id=? AND pending.issued<q.created AND pending.after_row<q.rowid) THEN 'queued'
 WHEN job.request IS NULL THEN '' WHEN job.failed=1 OR job.deadline<=? OR job.grant_id<>? THEN 'review' WHEN q.item_id IS NULL THEN 'starting' ELSE 'bound' END
 FROM projects p JOIN project_channel_routes r ON r.project_id=p.id LEFT JOIN project_channel_requests q ON q.route=r.id AND q.revision=r.revision
	 LEFT JOIN project_answer_attempts a ON a.request=q.id LEFT JOIN project_development_jobs job ON job.request=q.id
	 WHERE `+owned+` AND p.id=? AND r.id=? ORDER BY q.created DESC`, answerGrantID(state.Answers), nowUnixMilli()-answerLease, developmentGrantID(state.Development), nowUnixMilli(), developmentGrantID(state.Development), owner.Namespace, owner.Environment, owner.User, project, route)
	if err != nil {
		return state, err
	}
	defer rows.Close()
	for rows.Next() {
		var request ChannelRequest
		var id, message, sender, address, body, reply sql.NullString
		var created sql.NullInt64
		if err := rows.Scan(&state.Role, &state.Revision, &id, &message, &sender, &address, &body, &created, &request.Item, &reply, &request.AnswerStatus, &request.Excerpt, &request.AnswerDigest, &request.AnswerModel, &request.CanVerify, &request.DevelopmentStatus); err != nil {
			return state, err
		}
		if id.Valid {
			state.ReceivedAt = max(state.ReceivedAt, created.Int64)
			if reply.String == "dismissed" {
				continue
			}
			request.ID, request.Message, request.Sender, request.Address, request.Body, request.Created, request.Reply = id.String, message.String, sender.String, address.String, body.String, created.Int64, reply.String
			state.Requests = append(state.Requests, request)
		}
	}
	return state, rows.Err()
}

func (store *Store) CheckChannelRequest(ctx context.Context, owner session.PersonalDataOwner, project, role, request string) error {
	var ready bool
	if err := store.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_channel_requests q JOIN project_channel_routes r ON r.id=q.route AND r.revision=q.revision JOIN projects p ON p.id=r.project_id WHERE `+owned+` AND p.id=? AND p.archived=0 AND r.role_id=? AND q.id=? AND q.item_id IS NULL AND q.reply='')`, owner.Namespace, owner.Environment, owner.User, project, role, request).Scan(&ready); err != nil {
		return err
	}
	if !ready {
		return ErrConflict
	}
	return nil
}

func attachChannelRequest(ctx context.Context, tx *sql.Tx, project, role, request, item string) error {
	return workerChanged(tx.ExecContext(ctx, `UPDATE project_channel_requests AS q SET item_id=? WHERE q.id=? AND q.item_id IS NULL AND q.reply='' AND EXISTS(SELECT 1 FROM project_channel_routes r WHERE r.id=q.route AND r.project_id=? AND r.role_id=? AND r.revision=q.revision)`, item, request, project, role))
}

func (store *Store) DismissChannelRequest(ctx context.Context, owner session.PersonalDataOwner, project, route, request string) error {
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_channel_requests AS q SET reply='dismissed' WHERE id=? AND item_id IS NULL AND reply='' AND EXISTS(SELECT 1 FROM project_channel_routes r JOIN projects p ON p.id=r.project_id WHERE `+owned+` AND p.id=? AND p.archived=0 AND r.id=? AND q.route=r.id AND r.revision=q.revision)`, request, owner.Namespace, owner.Environment, owner.User, project, route))
}

func (store *Store) ClaimChannelReply(ctx context.Context, owner session.PersonalDataOwner, project, route, request string) (ChannelRequest, error) {
	return store.claimReply(ctx, owner, project, route, request, 0, false)
}

func (store *Store) SetReceiptGrant(ctx context.Context, link ChannelLink, enable bool, expected int64) error {
	owner := link.Owner
	if !enable {
		return workerChanged(store.db.ExecContext(ctx, `DELETE FROM project_reply_grants WHERE route=? AND revision=? AND expires=? AND EXISTS(SELECT 1 FROM projects p JOIN project_channel_routes r ON r.project_id=p.id WHERE `+owned+` AND p.id=? AND r.id=? AND r.revision=?)`, link.ID, link.Revision, expected, owner.Namespace, owner.Environment, owner.User, link.Project, link.ID, link.Revision))
	}
	if expected != 0 || link.Role == "" || link.Account == "" {
		return ErrInvalid
	}
	now := nowUnixMilli()
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_reply_grants SELECT r.id,r.revision,(SELECT MAX(version) FROM project_role_versions WHERE project_id=p.id AND id=m.role_id),?,?,(SELECT COALESCE(MAX(rowid),0) FROM project_channel_requests) FROM projects p JOIN project_channel_routes r ON r.project_id=p.id JOIN project_channel_links l ON l.id=r.id JOIN project_team m ON m.project_id=p.id AND m.role_id=r.role_id WHERE `+owned+` AND p.id=? AND p.archived=0 AND r.id=? AND r.revision=? AND r.role_id=? AND l.account=? AND m.disabled=0 ON CONFLICT(route) DO UPDATE SET revision=excluded.revision,role_version=excluded.role_version,issued=excluded.issued,expires=excluded.expires,after_row=excluded.after_row WHERE project_reply_grants.expires<=? OR project_reply_grants.revision<>excluded.revision OR project_reply_grants.role_version<>excluded.role_version`, now, now+(7*24*time.Hour).Milliseconds(), owner.Namespace, owner.Environment, owner.User, link.Project, link.ID, link.Revision, link.Role, link.Account, now))
}

func (store *Store) PendingReceipt(ctx context.Context, link ChannelLink) (string, error) {
	var request string
	err := store.db.QueryRowContext(ctx, `SELECT q.id FROM project_channel_requests q JOIN project_reply_grants g ON g.route=q.route AND g.revision=q.revision JOIN project_work_items i ON i.id=q.item_id WHERE g.route=? AND g.revision=? AND g.expires>? AND q.created>g.issued AND q.rowid>g.after_row AND q.reply='' AND i.accepted_run IS NOT NULL AND i.project_id=? AND i.role_id=? AND g.role_version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=i.project_id AND id=i.role_id) ORDER BY q.created,q.id LIMIT 1`, link.ID, link.Revision, nowUnixMilli(), link.Project, link.Role).Scan(&request)
	return request, err
}

func (store *Store) ClaimManagedReply(ctx context.Context, link ChannelLink, request string, receiptUntil int64, manual bool) (ChannelRequest, error) {
	if manual && receiptUntil != 0 {
		return ChannelRequest{}, ErrInvalid
	}
	return store.claimReply(ctx, link.Owner, link.Project, link.ID, request, receiptUntil, manual)
}

func (store *Store) claimReply(ctx context.Context, owner session.PersonalDataOwner, project, route, request string, receiptUntil int64, manual bool) (ChannelRequest, error) {
	var input ChannelRequest
	err := store.db.QueryRowContext(ctx, `UPDATE project_channel_requests AS q SET reply='unknown' WHERE q.id=? AND q.reply='' AND EXISTS(
	 SELECT 1 FROM project_channel_routes r JOIN projects p ON p.id=r.project_id JOIN project_team m ON m.project_id=p.id AND m.role_id=r.role_id
	 WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.disabled=0 AND r.id=? AND r.id=q.route AND r.revision=q.revision
	 AND (?=0 OR EXISTS(SELECT 1 FROM project_reply_grants g WHERE g.route=r.id AND g.revision=r.revision AND g.expires=? AND g.expires>? AND q.created>g.issued AND q.rowid>g.after_row AND g.role_version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=p.id AND id=m.role_id)))
	 AND ((? AND q.item_id IS NULL) OR (NOT ? AND EXISTS(SELECT 1 FROM project_work_items i WHERE i.project_id=p.id AND i.role_id=m.role_id AND i.id=q.item_id AND i.accepted_thread IS NOT NULL AND i.accepted_run IS NOT NULL AND i.evidence<>'')))) RETURNING id,message,address,sender`, request, owner.Namespace, owner.Environment, owner.User, project, route, receiptUntil, receiptUntil, nowUnixMilli(), manual, manual).Scan(&input.ID, &input.Message, &input.Address, &input.Sender)
	if errors.Is(err, sql.ErrNoRows) {
		return input, ErrConflict
	}
	return input, err
}

func (store *Store) RecordChannelReply(ctx context.Context, route, request, externalID string) error {
	if externalID == "" || len(externalID) > 256 {
		return ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	return recordReply(ctx, tx, route, request, externalID)
}

func recordReply(ctx context.Context, tx *sql.Tx, route, request, externalID string) error {
	if _, err := tx.ExecContext(ctx, `UPDATE project_reply_proofs SET comment=? WHERE request=?`, externalID, request); err != nil {
		return err
	}
	if err := workerChanged(tx.ExecContext(ctx, `UPDATE project_channel_requests SET reply=? WHERE id=? AND route=? AND reply='unknown'`, "sent:"+externalID, request, route)); err != nil {
		return err
	}
	return tx.Commit()
}

func (store *Store) PrepareGitHubReply(ctx context.Context, link ChannelLink, request, body string) error {
	digest := sha256.Sum256([]byte(body))
	return workerChanged(store.db.ExecContext(ctx, `INSERT INTO project_reply_proofs(request,digest,started) SELECT q.id,?,?`+answerRoute+` JOIN project_channel_requests q ON q.route=r.id AND q.revision=r.revision
	 WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.disabled=0 AND r.id=? AND r.revision=? AND l.account=? AND q.id=? AND q.reply='unknown'`, digest[:], nowUnixMilli(), link.Owner.Namespace, link.Owner.Environment, link.Owner.User, link.Project, link.ID, link.Revision, link.Account, request))
}

func (store *Store) ConfirmGitHubReply(ctx context.Context, link ChannelLink, request, comment, body string, created int64) error {
	digest := sha256.Sum256([]byte(body))
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var matched bool
	err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1`+answerRoute+` JOIN project_channel_requests q ON q.route=r.id AND q.revision=r.revision JOIN project_reply_proofs proof ON proof.request=q.id
	 WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.disabled=0 AND r.id=? AND r.revision=? AND l.account=? AND q.id=? AND q.reply='unknown'
	 AND proof.digest=? AND proof.comment IS NULL AND proof.started BETWEEN ? AND ? AND q.message<>?)`, link.Owner.Namespace, link.Owner.Environment, link.Owner.User, link.Project, link.ID, link.Revision, link.Account, request, digest[:], created-60000, created+1000, comment).Scan(&matched)
	if err != nil {
		return err
	}
	if !matched {
		return ErrConflict
	}
	return recordReply(ctx, tx, link.ID, request, comment)
}
