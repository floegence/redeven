package projects

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"io"
	"maps"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var schemaV17 = func() map[string]string {
	current := maps.Clone(schemaV16)
	current["project_reply_proofs"] = `CREATE TABLE project_reply_proofs(request TEXT PRIMARY KEY NOT NULL REFERENCES project_channel_requests(id), digest BLOB NOT NULL, started INTEGER NOT NULL, comment TEXT UNIQUE)`
	current["project_answer_grants"] = `CREATE TABLE project_answer_grants(route TEXT PRIMARY KEY NOT NULL REFERENCES project_channel_routes(id), id TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL, revision INTEGER NOT NULL, role_version INTEGER NOT NULL, document TEXT NOT NULL, digest TEXT NOT NULL, model TEXT NOT NULL, profile TEXT NOT NULL, automatic INTEGER NOT NULL, issued INTEGER NOT NULL, expires INTEGER NOT NULL, after_row INTEGER NOT NULL, FOREIGN KEY(project_id,document) REFERENCES project_materials(project_id,id) ON DELETE CASCADE)`
	current["project_answer_attempts"] = `CREATE TABLE project_answer_attempts(request TEXT PRIMARY KEY NOT NULL REFERENCES project_channel_requests(id), project_id TEXT NOT NULL REFERENCES projects(id), grant_id TEXT NOT NULL, started INTEGER NOT NULL, model TEXT NOT NULL, role_version INTEGER NOT NULL, document TEXT NOT NULL, digest TEXT NOT NULL, choice INTEGER NOT NULL DEFAULT -1, outbound INTEGER NOT NULL DEFAULT 0)`
	return current
}()

func createChannelAnswers(tx *sql.Tx) error {
	if _, err := tx.Exec(schema["project_reply_proofs"]); err != nil {
		return err
	}
	if _, err := tx.Exec(schema["project_answer_grants"]); err != nil {
		return err
	}
	_, err := tx.Exec(schema["project_answer_attempts"])
	return err
}

type AnswerScope struct {
	Document  string `json:"document"`
	Digest    string `json:"digest"`
	Version   int64  `json:"version"`
	Model     string `json:"model"`
	Profile   string `json:"profile"`
	Automatic bool   `json:"automatic"`
}

type AnswerPrompt struct {
	Previous int      `json:"previous_reply_index,omitempty"`
	Profile  string   `json:"-"`
	Role     string   `json:"role"`
	Question string   `json:"question"`
	Excerpts []string `json:"excerpts"`
}

type AnswerResult struct {
	Model   string
	Profile string
	Choice  int
}

type AnswerGrant struct {
	AnswerScope
	ID      string `json:"id"`
	Name    string `json:"name"`
	Issued  int64  `json:"issued"`
	Expires int64  `json:"expires"`
	Used    int    `json:"used"`
}

type AnswerJob struct {
	Previous int
	Grant    AnswerGrant
	Request  ChannelRequest
}

func answerGrantID(grant *AnswerGrant) string {
	if grant == nil {
		return ""
	}
	return grant.ID
}

type answerQuery interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

var answerBreak = regexp.MustCompile(`\n[\t ]*\n+`)

func (store *Store) AnswerDocument(ctx context.Context, link ChannelLink, document, digest string) ([]string, error) {
	item, file, err := store.OpenMaterial(ctx, link.Owner, link.Project, document, true)
	if err != nil || file == nil {
		return nil, ErrInvalid
	}
	defer file.Close()
	if item.Kind != "document" || item.Digest != digest || item.Size > 16384 {
		return nil, ErrInvalid
	}
	body, err := io.ReadAll(io.LimitReader(file, 16385))
	sum := sha256.Sum256(body)
	if err != nil || !utf8.Valid(body) || strings.IndexByte(string(body), 0) >= 0 || len(body) != int(item.Size) || hex.EncodeToString(sum[:]) != digest {
		return nil, ErrInvalid
	}
	var excerpts []string
	for _, part := range answerBreak.Split(strings.ReplaceAll(string(body), "\r\n", "\n"), -1) {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if len(part) > 2048 || len(excerpts) >= 32 || link.Platform == "github" && strings.Contains(strings.ToLower(part), "@"+strings.ToLower(link.Mention)) {
			return nil, ErrInvalid
		}
		excerpts = append(excerpts, part)
	}
	if len(excerpts) == 0 {
		return nil, ErrInvalid
	}
	return excerpts, nil
}

const answerRoute = ` FROM projects p JOIN project_channel_routes r ON r.project_id=p.id
 JOIN project_channel_links l ON l.id=r.id JOIN project_team m ON m.project_id=p.id AND m.role_id=r.role_id
 JOIN project_role_versions v ON v.project_id=p.id AND v.id=m.role_id AND v.version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=p.id AND id=m.role_id)`

func (store *Store) AnswerRole(ctx context.Context, link ChannelLink) (Role, error) {
	var role Role
	err := store.db.QueryRowContext(ctx, `SELECT v.id,v.name,v.version`+answerRoute+` WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.disabled=0 AND r.id=? AND r.revision=? AND r.role_id=? AND l.account=?`, link.Owner.Namespace, link.Owner.Environment, link.Owner.User, link.Project, link.ID, link.Revision, link.Role, link.Account).Scan(&role.ID, &role.Name, &role.Version)
	return role, err
}

const answerDay = int64(24 * time.Hour / time.Millisecond)
const answerLease = int64(time.Minute / time.Millisecond)

func activeAnswers(ctx context.Context, query answerQuery, owner session.PersonalDataOwner, project, route string) (*AnswerGrant, error) {
	var grant AnswerGrant
	now := nowUnixMilli()
	err := query.QueryRowContext(ctx, `SELECT g.id,g.role_version,g.document,g.digest,g.model,g.profile,g.automatic,g.issued,g.expires,d.name,
 (SELECT COUNT(*) FROM project_answer_attempts WHERE project_id=p.id AND started>?)`+answerRoute+`
 JOIN project_answer_grants g ON g.route=r.id AND g.project_id=p.id AND g.revision=r.revision AND g.role_version=v.version
 JOIN project_materials d ON d.project_id=p.id AND d.id=g.document AND d.digest=g.digest AND d.kind='document'
 WHERE `+owned+` AND p.id=? AND r.id=? AND p.archived=0 AND m.disabled=0 AND l.account IS NOT NULL AND g.issued<=? AND g.expires>?`, now-answerDay, owner.Namespace, owner.Environment, owner.User, project, route, now, now).Scan(&grant.ID, &grant.Version, &grant.Document, &grant.Digest, &grant.Model, &grant.Profile, &grant.Automatic, &grant.Issued, &grant.Expires, &grant.Name, &grant.Used)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &grant, err
}

func (store *Store) GrantAnswers(ctx context.Context, link ChannelLink, scope AnswerScope) error {
	if scope.Model == "" || scope.Profile == "" || scope.Version <= 0 {
		return ErrInvalid
	}
	if _, err := store.AnswerDocument(ctx, link, scope.Document, scope.Digest); err != nil {
		return err
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	grant, err := activeAnswers(ctx, tx, link.Owner, link.Project, link.ID)
	if err != nil {
		return err
	}
	if grant != nil {
		return ErrConflict
	}
	now := nowUnixMilli()
	err = workerChanged(tx.ExecContext(ctx, `INSERT INTO project_answer_grants SELECT r.id,?,p.id,r.revision,v.version,d.id,d.digest,?,?,?,?,?,(SELECT COALESCE(MAX(rowid),0) FROM project_channel_requests)`+answerRoute+`
 JOIN project_materials d ON d.project_id=p.id AND d.id=? AND d.digest=? AND d.kind='document'
 WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.disabled=0 AND r.id=? AND r.revision=? AND r.role_id=? AND l.account=? AND v.version=?
 ON CONFLICT(route) DO UPDATE SET id=excluded.id, revision=excluded.revision,role_version=excluded.role_version,document=excluded.document,digest=excluded.digest,model=excluded.model,profile=excluded.profile,automatic=excluded.automatic,issued=excluded.issued,expires=excluded.expires,after_row=excluded.after_row`, uuid.NewString(), scope.Model, scope.Profile, scope.Automatic, now, now+7*answerDay, scope.Document, scope.Digest, link.Owner.Namespace, link.Owner.Environment, link.Owner.User, link.Project, link.ID, link.Revision, link.Role, link.Account, scope.Version))
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (store *Store) RevokeAnswers(ctx context.Context, link ChannelLink, id string) error {
	return workerChanged(store.db.ExecContext(ctx, `DELETE FROM project_answer_grants WHERE id=? AND route=? AND revision=? AND project_id IN (SELECT p.id FROM projects p WHERE `+owned+` AND p.id=?)`, id, link.ID, link.Revision, link.Owner.Namespace, link.Owner.Environment, link.Owner.User, link.Project))
}

func (store *Store) BeginAnswer(ctx context.Context, link ChannelLink) (AnswerJob, error) {
	var job AnswerJob
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return job, err
	}
	defer tx.Rollback()
	grant, err := activeAnswers(ctx, tx, link.Owner, link.Project, link.ID)
	if err != nil {
		return job, err
	}
	if grant == nil || grant.Used >= 5 {
		return job, ErrMissing
	}
	job.Grant = *grant
	now := nowUnixMilli()
	request := &job.Request
	err = tx.QueryRowContext(ctx, `SELECT q.id,q.message,q.sender,q.address,q.body,q.created FROM project_channel_requests q JOIN project_answer_grants g ON g.route=q.route AND g.id=?
 JOIN project_channel_routes r ON r.id=g.route JOIN project_channel_links l ON l.id=r.id
 WHERE r.revision=? AND r.role_id=? AND l.account=? AND q.revision=g.revision AND q.created>g.issued AND q.rowid>g.after_row AND q.item_id IS NULL AND q.reply=''
 AND q.body NOT GLOB '/develop *' AND q.body<>'/develop'
 AND NOT EXISTS (SELECT 1 FROM project_answer_attempts WHERE request=q.id)
 AND NOT EXISTS (SELECT 1 FROM project_answer_attempts WHERE project_id=? AND choice=-1 AND started>?)
 ORDER BY q.created,q.rowid LIMIT 1`, grant.ID, link.Revision, link.Role, link.Account, link.Project, now-answerLease).Scan(&request.ID, &request.Message, &request.Sender, &request.Address, &request.Body, &request.Created)
	if errors.Is(err, sql.ErrNoRows) {
		return job, ErrMissing
	}
	if err != nil {
		return job, err
	}
	if !slices.Contains(link.Users, request.Sender) {
		return job, ErrConflict
	}
	if link.Platform == "github" {
		err = tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT a.choice FROM project_channel_requests q JOIN project_answer_attempts a ON a.request=q.id
		 WHERE q.route=? AND q.revision=? AND q.address=? AND q.sender=? AND q.created<? AND q.reply LIKE 'sent:%' AND a.grant_id=? AND a.outbound=1 AND a.started<?
		 ORDER BY q.created DESC,q.rowid DESC LIMIT 1),0)`, link.ID, link.Revision, request.Address, request.Sender, request.Created, grant.ID, request.Created).Scan(&job.Previous)
		if err != nil {
			return job, err
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO project_answer_attempts(request,project_id,grant_id,started,model,role_version,document,digest) VALUES(?,?,?,?,?,?,?,?)`, request.ID, link.Project, grant.ID, now, grant.Model, grant.Version, grant.Document, grant.Digest)
	if err != nil {
		return job, err
	}
	return job, tx.Commit()
}

func checkAnswer(ctx context.Context, query answerQuery, link ChannelLink, job AnswerJob) error {
	grant, err := activeAnswers(ctx, query, link.Owner, link.Project, link.ID)
	if err != nil {
		return err
	}
	if grant == nil || grant.ID != job.Grant.ID || grant.AnswerScope != job.Grant.AnswerScope {
		return ErrConflict
	}
	var current bool
	err = query.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_answer_attempts a JOIN project_channel_requests q ON q.id=a.request JOIN project_channel_routes r ON r.id=q.route JOIN project_channel_links l ON l.id=r.id WHERE a.grant_id=? AND a.request=? AND a.choice=-1 AND a.started>? AND q.route=? AND q.revision=? AND r.revision=q.revision AND r.role_id=? AND l.account=? AND q.item_id IS NULL AND q.reply='')`, grant.ID, job.Request.ID, nowUnixMilli()-answerLease, link.ID, link.Revision, link.Role, link.Account).Scan(&current)
	if err != nil {
		return err
	}
	if !current {
		return ErrConflict
	}
	return nil
}

func (store *Store) AnswerCurrent(ctx context.Context, link ChannelLink, job AnswerJob) bool {
	return checkAnswer(ctx, store.db, link, job) == nil
}

func (store *Store) FinishAnswer(ctx context.Context, job AnswerJob, choice int) error {
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_answer_attempts SET choice=? WHERE request=? AND grant_id=? AND choice=-1`, choice, job.Request.ID, job.Grant.ID))
}

func (store *Store) ClaimAnswer(ctx context.Context, link ChannelLink, job AnswerJob, choice int) (ChannelRequest, error) {
	var row ChannelRequest
	if !job.Grant.Automatic || choice < 1 {
		return row, ErrInvalid
	}
	parts, err := store.AnswerDocument(ctx, link, job.Grant.Document, job.Grant.Digest)
	if err != nil || choice > len(parts) {
		return row, ErrConflict
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return row, err
	}
	defer tx.Rollback()
	if err = checkAnswer(ctx, tx, link, job); err != nil {
		return row, err
	}
	err = tx.QueryRowContext(ctx, `UPDATE project_channel_requests SET reply='unknown' WHERE id=? AND reply='' AND item_id IS NULL RETURNING id,message,address,sender`, job.Request.ID).Scan(&row.ID, &row.Message, &row.Address, &row.Sender)
	if err != nil {
		return row, err
	}
	if err = workerChanged(tx.ExecContext(ctx, `UPDATE project_answer_attempts SET choice=?,outbound=1 WHERE request=? AND choice=-1`, choice, row.ID)); err != nil {
		return row, err
	}
	row.Body = parts[choice-1]
	return row, tx.Commit()
}
