package projects

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"maps"
	"regexp"
	"strings"
	"unicode"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var schemaV13 = func() map[string]string {
	current := maps.Clone(schemaV12)
	current["project_channel_accounts"] = `CREATE TABLE project_channel_accounts(id TEXT PRIMARY KEY NOT NULL,namespace TEXT NOT NULL,environment TEXT NOT NULL,actor TEXT NOT NULL,platform TEXT NOT NULL,label TEXT NOT NULL,app INTEGER NOT NULL,sealed BLOB NOT NULL,key_id BLOB NOT NULL)`
	current["project_channel_links"] = `CREATE TABLE project_channel_links(id TEXT PRIMARY KEY NOT NULL REFERENCES project_channel_routes(id),account TEXT REFERENCES project_channel_accounts(id),destination TEXT UNIQUE,plan TEXT NOT NULL,cursor INTEGER NOT NULL,checked INTEGER NOT NULL,fault TEXT NOT NULL)`
	return current
}()

func createChannelLinks(tx *sql.Tx) error {
	for _, name := range []string{"project_channel_accounts", "project_channel_links"} {
		if _, err := tx.Exec(schema[name]); err != nil {
			return err
		}
	}
	return nil
}

type ChannelPlan struct {
	Platform string   `json:"platform"`
	Target   string   `json:"target"`
	Senders  []string `json:"senders"`
	Role     string   `json:"role_id"`
	Mention  string   `json:"mention,omitempty"`
}

type ChannelLink struct {
	ChannelPlan
	ID           string                    `json:"id"`
	Revision     int64                     `json:"revision"`
	Account      string                    `json:"account,omitempty"`
	Label        string                    `json:"label,omitempty"`
	Checked      int64                     `json:"checked,omitempty"`
	Fault        string                    `json:"fault,omitempty"`
	Project      string                    `json:"-"`
	Owner        session.PersonalDataOwner `json:"-"`
	Cursor       int64                     `json:"-"`
	Source       string                    `json:"-"`
	Users        []string                  `json:"-"`
	Installation int64                     `json:"-"`
}

type channelPolicy struct {
	ChannelPlan
	Source       string
	Users        []string
	Installation int64
}

type ChannelAccount struct {
	App      bool   `json:"app"`
	ID       string `json:"id"`
	Platform string `json:"platform"`
	Label    string `json:"label"`
}

var githubRepository = regexp.MustCompile(`^[a-zA-Z0-9-]{1,39}/[a-zA-Z0-9_.-]{1,100}$`)
var githubName = regexp.MustCompile(`^[a-zA-Z0-9-]{1,100}$`)

func (plan ChannelPlan) Valid() bool {
	if uuid.Validate(plan.Role) != nil || (plan.Platform != "github" && plan.Platform != "feishu") || len(plan.Senders) > 16 {
		return false
	}
	if plan.Platform == "github" && (!githubRepository.MatchString(plan.Target) || strings.HasSuffix(plan.Target, "/.") || strings.HasSuffix(plan.Target, "/..") || plan.Mention != "" && !githubName.MatchString(plan.Mention)) {
		return false
	}
	if plan.Platform == "feishu" && (len(plan.Senders) == 0 || len(plan.Mention) > 256) {
		return false
	}
	for _, value := range append([]string{plan.Target}, plan.Senders...) {
		if value == "" || len(value) > 256 || strings.TrimSpace(value) != value || strings.IndexFunc(value, unicode.IsControl) >= 0 {
			return false
		}
	}
	for _, sender := range plan.Senders {
		if plan.Platform == "github" && !githubName.MatchString(sender) {
			return false
		}
	}
	return true
}

func (store *Store) ChannelAccounts(ctx context.Context, owner session.PersonalDataOwner) ([]ChannelAccount, error) {
	rows, err := store.db.QueryContext(ctx, `SELECT id,platform,label,app FROM project_channel_accounts WHERE `+owned+` ORDER BY label,id`, owner.Namespace, owner.Environment, owner.User)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []ChannelAccount{}
	for rows.Next() {
		var account ChannelAccount
		if err := rows.Scan(&account.ID, &account.Platform, &account.Label, &account.App); err != nil {
			return nil, err
		}
		result = append(result, account)
	}
	return result, rows.Err()
}

func (store *Store) channelVault(ctx context.Context) (cipher.AEAD, []byte, error) {
	key, err := store.connectionKey(ctx)
	if err != nil {
		return nil, nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, nil, err
	}
	vault, err := cipher.NewGCMWithRandomNonce(block)
	digest := sha256.Sum256(key)
	return vault, digest[:], err
}

func (store *Store) ChannelCredential(ctx context.Context, owner session.PersonalDataOwner, platform, id string) ([]byte, error) {
	var sealed []byte
	if err := store.db.QueryRowContext(ctx, `SELECT sealed FROM project_channel_accounts WHERE `+owned+` AND platform=? AND id=?`, owner.Namespace, owner.Environment, owner.User, platform, id).Scan(&sealed); err != nil {
		return nil, ErrMissing
	}
	vault, _, err := store.channelVault(ctx)
	if err != nil {
		return nil, err
	}
	value, err := vault.Open(nil, nil, sealed, connectionAAD(owner, id, "channel:"+platform))
	if err != nil {
		return nil, ErrConnectionKey
	}
	return value, nil
}

func (store *Store) ChannelLinks(ctx context.Context, owner session.PersonalDataOwner, project string) ([]ChannelLink, error) {
	if !validOwner(owner) || project == "" {
		return nil, ErrInvalid
	}
	return store.channelLinks(ctx, ` AND p.id=? AND p.namespace=? AND p.environment=? AND p.actor=?`, project, owner.Namespace, owner.Environment, owner.User)
}

func (store *Store) ActiveChannelLinks(ctx context.Context) ([]ChannelLink, error) {
	return store.channelLinks(ctx, ` AND l.account IS NOT NULL AND EXISTS (SELECT 1 FROM project_team m WHERE m.project_id=p.id AND m.role_id=r.role_id AND m.disabled=0)`)
}

func (store *Store) channelLinks(ctx context.Context, filter string, args ...any) ([]ChannelLink, error) {
	rows, err := store.db.QueryContext(ctx, `SELECT p.namespace,p.environment,p.actor,p.id,r.id,r.revision,r.role_id,COALESCE(l.account,''),COALESCE(a.label,''),l.plan,l.cursor,l.checked,l.fault FROM project_channel_links l JOIN project_channel_routes r ON r.id=l.id JOIN projects p ON p.id=r.project_id LEFT JOIN project_channel_accounts a ON a.id=l.account WHERE p.archived=0`+filter+` ORDER BY r.enabled_at DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	links := []ChannelLink{}
	for rows.Next() {
		var link ChannelLink
		var raw, role string
		var policy channelPolicy
		if err := rows.Scan(&link.Owner.Namespace, &link.Owner.Environment, &link.Owner.User, &link.Project, &link.ID, &link.Revision, &role, &link.Account, &link.Label, &raw, &link.Cursor, &link.Checked, &link.Fault); err != nil {
			return nil, err
		}
		if json.Unmarshal([]byte(raw), &policy) != nil {
			return nil, ErrInvalid
		}
		link.ChannelPlan, link.Source, link.Users, link.Installation = policy.ChannelPlan, policy.Source, policy.Users, policy.Installation
		if link.Account != "" {
			link.Role = role
		}
		links = append(links, link)
	}
	return links, rows.Err()
}

func (store *Store) PrepareChannel(ctx context.Context, owner session.PersonalDataOwner, project, id string, plan ChannelPlan) error {
	return store.saveChannel(ctx, ChannelLink{ChannelPlan: plan, ID: id, Project: project, Owner: owner}, nil, true, func() bool { return true })
}

func (store *Store) ConnectChannel(ctx context.Context, link ChannelLink, credential []byte, authorized func() bool) error {
	return store.saveChannel(ctx, link, credential, false, authorized)
}

func (store *Store) saveChannel(ctx context.Context, link ChannelLink, credential []byte, draft bool, authorized func() bool) error {
	owner := link.Owner
	if !validOwner(owner) || uuid.Validate(link.ID) != nil || !link.Valid() || authorized == nil || !authorized() {
		return ErrInvalid
	}
	var sealed, keyID []byte
	var account, destination any
	role := ""
	if !draft {
		if link.Source == "" || len(link.Users) == 0 || len(link.Users) != len(link.Senders) || (link.Account == "") != (len(credential) > 0) {
			return ErrInvalid
		}
		if link.Account == "" {
			vault, digest, err := store.channelVault(ctx)
			if err != nil {
				return err
			}
			link.Account = uuid.NewString()
			keyID = digest
			sealed = vault.Seal(nil, nil, credential, connectionAAD(owner, link.Account, "channel:"+link.Platform))
		}
		role, account = link.Role, link.Account
		identity, _ := json.Marshal([]any{owner, link.Platform, link.Source, strings.ToLower(link.Mention)})
		destination = string(identity)
	}
	raw, err := json.Marshal(channelPolicy{link.ChannelPlan, link.Source, link.Users, link.Installation})
	if err != nil {
		return err
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var allowed bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM projects p JOIN project_team m ON m.project_id=p.id WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.role_id=? AND m.disabled=0)`, owner.Namespace, owner.Environment, owner.User, link.Project, link.Role).Scan(&allowed); err != nil || !allowed {
		return ErrMissing
	}
	var previous sql.NullString
	if link.Revision > 0 {
		if err = tx.QueryRowContext(ctx, `SELECT account FROM project_channel_links JOIN project_channel_routes USING(id) WHERE id=? AND project_id=? AND revision=?`, link.ID, link.Project, link.Revision).Scan(&previous); err != nil {
			return ErrConflict
		}
	}
	if sealed != nil {
		if link.Platform == "feishu" {
			var duplicate bool
			if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_channel_accounts a JOIN project_channel_links l ON a.id=l.account WHERE a.platform='feishu' AND a.label=? AND l.id<>?)`, link.Label, link.ID).Scan(&duplicate); err != nil || duplicate {
				return ErrConflict
			}
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO project_channel_accounts VALUES(?,?,?,?,?,?,?,?,?)`, link.Account, owner.Namespace, owner.Environment, owner.User, link.Platform, link.Label, link.Platform == "feishu" || link.Installation > 0, sealed, keyID); err != nil {
			return err
		}
	} else if !draft {
		if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_channel_accounts WHERE id=? AND platform=? AND `+owned+`)`, link.Account, link.Platform, owner.Namespace, owner.Environment, owner.User).Scan(&allowed); err != nil || !allowed {
			return ErrMissing
		}
	}
	now := nowUnixMilli()
	if link.Revision == 0 {
		if draft {
			var existing string
			err := tx.QueryRowContext(ctx, `SELECT plan FROM project_channel_links JOIN project_channel_routes USING(id) WHERE id=? AND project_id=? AND account IS NULL`, link.ID, link.Project).Scan(&existing)
			if err == nil && existing == string(raw) {
				return nil
			}
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO project_channel_routes VALUES(?,?,?,1,?)`, link.ID, link.Project, role, now); err != nil {
			return ErrConflict
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO project_channel_links VALUES(?,?,?,?,?,0,'')`, link.ID, account, destination, string(raw), now)
	} else {
		if err = workerChanged(tx.ExecContext(ctx, `UPDATE project_channel_routes SET role_id=?,revision=revision+1,enabled_at=? WHERE id=? AND project_id=? AND revision=?`, role, now, link.ID, link.Project, link.Revision)); err != nil {
			return ErrConflict
		}
		err = workerChanged(tx.ExecContext(ctx, `UPDATE project_channel_links SET account=?,destination=?,plan=?,cursor=?,checked=0,fault='' WHERE id=?`, account, destination, string(raw), now, link.ID))
		if err == nil && previous.Valid && previous.String != link.Account {
			err = deleteOrphanAccount(ctx, tx, previous.String)
		}
	}
	if err != nil || !authorized() {
		return ErrConflict
	}
	return tx.Commit()
}

func deleteOrphanAccount(ctx context.Context, tx *sql.Tx, id string) error {
	_, err := tx.ExecContext(ctx, `DELETE FROM project_channel_accounts WHERE id=? AND NOT EXISTS(SELECT 1 FROM project_channel_links WHERE account=?)`, id, id)
	return err
}

func (store *Store) RemoveChannel(ctx context.Context, owner session.PersonalDataOwner, project, id string, revision int64) error {
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = workerChanged(tx.ExecContext(ctx, `UPDATE project_channel_routes SET revision=revision+1,role_id='' WHERE id=? AND project_id=? AND revision=? AND EXISTS(SELECT 1 FROM projects WHERE id=? AND archived=0 AND `+owned+`)`, id, project, revision, project, owner.Namespace, owner.Environment, owner.User)); err != nil {
		return ErrConflict
	}
	var account sql.NullString
	if err = tx.QueryRowContext(ctx, `DELETE FROM project_channel_links WHERE id=? RETURNING account`, id).Scan(&account); err != nil {
		return ErrMissing
	}
	if account.Valid {
		if err = deleteOrphanAccount(ctx, tx, account.String); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (store *Store) ChannelProgress(ctx context.Context, link ChannelLink, cursor int64, fault string) error {
	return workerChanged(store.db.ExecContext(ctx, `UPDATE project_channel_links SET cursor=max(cursor,?),checked=?,fault=? WHERE id=? AND EXISTS(SELECT 1 FROM project_channel_routes WHERE id=? AND revision=?)`, cursor, nowUnixMilli(), fault, link.ID, link.ID, link.Revision))
}
