package projects

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"os"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/projectaccess"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var schemaV11 = func() map[string]string {
	current := maps.Clone(schemaV10)
	current["project_connections"] = `CREATE TABLE project_connections(id TEXT PRIMARY KEY NOT NULL REFERENCES project_cloud_resources(id) ON DELETE CASCADE,driver TEXT NOT NULL,target TEXT NOT NULL,verified INTEGER NOT NULL,sealed BLOB NOT NULL,key_id BLOB NOT NULL)`
	return current
}()

func createConnections(tx *sql.Tx) error {
	_, err := tx.Exec(schema["project_connections"])
	return err
}

var ErrConnectionKey = errors.New("connection key unavailable")
var ErrSharedConnection = errors.New("connection still in use")
var ErrConnectionName = errors.New("connection name already taken")

type ConnectionSummary struct {
	Driver   string `json:"driver"`
	Target   string `json:"target"`
	Verified int64  `json:"verified_at_ms"`
}

type ConnectionRequest struct {
	VerifySQLite func(context.Context, string) (string, error) `json:"-"`
	RequestID    string                                        `json:"request_id"`
	Revision     int64                                         `json:"revision"`
	Action       string                                        `json:"action"`
	ID           string                                        `json:"id,omitempty"`
	Name         string                                        `json:"name,omitempty"`
	Config       *projectaccess.Config                         `json:"config,omitempty"`
}

type ConnectionResult struct {
	Fingerprint string `json:"fingerprint,omitempty"`
}

func (store *Store) connectionKey(ctx context.Context) ([]byte, error) {
	store.keyMu.Lock()
	defer store.keyMu.Unlock()
	var expected []byte
	err := store.db.QueryRowContext(ctx, `SELECT key_id FROM project_connections UNION ALL SELECT key_id FROM project_channel_accounts LIMIT 1`).Scan(&expected)
	empty := errors.Is(err, sql.ErrNoRows)
	if err != nil && !empty {
		return nil, err
	}
	info, err := os.Lstat(store.keyPath)
	key := make([]byte, 32)
	if errors.Is(err, os.ErrNotExist) && empty {
		rand.Read(key)
		file, err := os.OpenFile(store.keyPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return nil, ErrConnectionKey
		}
		_, err = file.Write(key)
		if err == nil {
			err = file.Sync()
		}
		if closeErr := file.Close(); err != nil || closeErr != nil {
			return nil, ErrConnectionKey
		}
		return key, nil
	}
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() != 32 {
		return nil, ErrConnectionKey
	}
	file, err := os.Open(store.keyPath)
	if err != nil {
		return nil, ErrConnectionKey
	}
	defer file.Close()
	actual, err := file.Stat()
	if err != nil || !os.SameFile(info, actual) {
		return nil, ErrConnectionKey
	}
	if _, err = io.ReadFull(file, key); err != nil {
		return nil, ErrConnectionKey
	}
	digest := sha256.Sum256(key)
	if !empty && !hmac.Equal(expected, digest[:]) {
		return nil, ErrConnectionKey
	}
	return key, nil
}

func connectionAAD(owner session.PersonalDataOwner, id, driver string) []byte {
	data, _ := json.Marshal([]string{"project-connection-v1", owner.Namespace, owner.Environment, owner.User, id, driver})
	return data
}

func (store *Store) Connection(ctx context.Context, owner session.PersonalDataOwner, project string, input ConnectionRequest, authorized func() bool) (ConnectionResult, error) {
	var result ConnectionResult
	if !validOwner(owner) || uuid.Validate(input.RequestID) != nil || uuid.Validate(project) != nil || input.Revision < 1 {
		return result, ErrInvalid
	}
	input.Name = strings.TrimSpace(input.Name)
	switch input.Action {
	case "connect":
		if input.ID != "" || input.Config == nil || input.Name == "" || utf8.RuneCountInString(input.Name) > 160 || strings.IndexFunc(input.Name, unicode.IsControl) >= 0 {
			return result, ErrInvalid
		}
	case "check", "disconnect":
		if uuid.Validate(input.ID) != nil || input.Name != "" || input.Config != nil {
			return result, ErrInvalid
		}
	default:
		return result, ErrInvalid
	}
	if authorized == nil || !authorized() {
		return result, os.ErrPermission
	}
	if err := store.ProjectExists(ctx, owner, project, false); err != nil {
		return result, err
	}
	lock := struct {
		Owner   session.PersonalDataOwner
		Request string
	}{owner, input.RequestID}
	if _, busy := store.connecting.LoadOrStore(lock, true); busy {
		return result, ErrConflict
	}
	defer store.connecting.Delete(lock)
	var key []byte
	var vault cipher.AEAD
	if input.Action != "disconnect" {
		var err error
		key, err = store.connectionKey(ctx)
		if err != nil {
			return result, err
		}
		block, err := aes.NewCipher(key)
		if err != nil {
			return result, ErrConnectionKey
		}
		vault, err = cipher.NewGCMWithRandomNonce(block)
		if err != nil {
			return result, ErrConnectionKey
		}
	}
	mac := hmac.New(sha256.New, key)
	if err := json.NewEncoder(mac).Encode([]any{"project-connection", project, input}); err != nil {
		return result, ErrInvalid
	}
	digest := mac.Sum(nil)
	var previous []byte
	receiptErr := store.db.QueryRowContext(ctx, `SELECT digest FROM project_receipts WHERE `+owned+` AND request=?`, owner.Namespace, owner.Environment, owner.User, input.RequestID).Scan(&previous)
	if receiptErr == nil {
		if !hmac.Equal(previous, digest) {
			return result, ErrConflict
		}
		return result, nil
	}
	if !errors.Is(receiptErr, sql.ErrNoRows) {
		return result, receiptErr
	}
	var revision int64
	if err := store.db.QueryRowContext(ctx, `SELECT revision FROM projects WHERE id=? AND `+owned+` AND archived=0`, project, owner.Namespace, owner.Environment, owner.User).Scan(&revision); err != nil || revision != input.Revision {
		return result, ErrConflict
	}
	var err error
	var config projectaccess.Config
	var verification projectaccess.Verification
	var target string
	if input.Action == "connect" {
		config = *input.Config
	} else {
		var driver string
		var sealed []byte
		err = store.db.QueryRowContext(ctx, `SELECT driver,target,sealed FROM project_connections JOIN project_cloud_resources USING(id) JOIN project_resource_bindings ON resource_id=id AND resource_owner='cloud' WHERE project_id=? AND id=? AND `+owned, project, input.ID, owner.Namespace, owner.Environment, owner.User).Scan(&driver, &target, &sealed)
		if errors.Is(err, sql.ErrNoRows) {
			return result, ErrMissing
		}
		if err != nil {
			return result, err
		}
		if input.Action == "check" {
			data, err := vault.Open(nil, nil, sealed, connectionAAD(owner, input.ID, driver))
			if err != nil || json.Unmarshal(data, &config) != nil || config.Driver != driver {
				return result, ErrConnectionKey
			}
		}
	}
	if !authorized() {
		return result, os.ErrPermission
	}
	if input.Action != "disconnect" {
		if config.Driver == "sqlite" {
			if input.VerifySQLite == nil || config.Database == "" || config != (projectaccess.Config{Driver: "sqlite", Database: config.Database}) {
				return result, ErrInvalid
			}
			path, verifyErr := input.VerifySQLite(ctx, config.Database)
			if verifyErr != nil {
				return result, verifyErr
			}
			config.Database = path
			verification = projectaccess.Verification{Kind: "database", Provider: "SQLite", Target: path}
		} else {
			verification, err = config.Verify(ctx)
		}
		if !authorized() {
			return result, os.ErrPermission
		}
		if errors.Is(err, projectaccess.ErrHostKey) && input.Action == "connect" {
			return ConnectionResult{Fingerprint: verification.Fingerprint}, nil
		}
		if err != nil {
			return result, err
		}
		if input.Action == "check" && target != verification.Target {
			return result, projectaccess.ErrIdentity
		}
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return result, err
	}
	defer tx.Rollback()
	now := time.Now().UnixMilli()
	if err = workerChanged(tx.ExecContext(ctx, `UPDATE projects SET revision=revision+1,updated=? WHERE id=? AND `+owned+` AND revision=? AND archived=0`, now, project, owner.Namespace, owner.Environment, owner.User, input.Revision)); err != nil {
		return result, err
	}
	switch input.Action {
	case "connect":
		id := uuid.NewString()
		data, err := json.Marshal(config)
		if err != nil {
			return result, ErrInvalid
		}
		sealed := vault.Seal(nil, nil, data, connectionAAD(owner, id, config.Driver))
		keyID := sha256.Sum256(key)
		err = workerChanged(tx.ExecContext(ctx, `INSERT INTO project_cloud_resources(namespace,environment,actor,id,kind,name,provider,region,console_url,revision) VALUES(?,?,?,?,?,?,?,'','',1) ON CONFLICT DO NOTHING`, owner.Namespace, owner.Environment, owner.User, id, verification.Kind, input.Name, verification.Provider))
		if errors.Is(err, ErrConflict) {
			return result, ErrConnectionName
		}
		if err != nil {
			return result, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO project_connections(id,driver,target,verified,sealed,key_id) VALUES(?,?,?,?,?,?)`, id, config.Driver, verification.Target, now, sealed, keyID[:]); err != nil {
			return result, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO project_resource_bindings(resource_owner,resource_id,project_id,added_at) VALUES('cloud',?,?,?)`, id, project, now); err != nil {
			return result, err
		}
	case "check":
		if err = workerChanged(tx.ExecContext(ctx, `UPDATE project_connections SET verified=? WHERE id=?`, now, input.ID)); err != nil {
			return result, err
		}
	case "disconnect":
		if err = workerChanged(tx.ExecContext(ctx, `DELETE FROM project_resource_bindings WHERE resource_owner='cloud' AND resource_id=? AND project_id=?`, input.ID, project)); err != nil {
			return result, err
		}
		err = workerChanged(tx.ExecContext(ctx, `DELETE FROM project_cloud_resources WHERE id=? AND `+owned+` AND NOT EXISTS(SELECT 1 FROM project_resource_bindings WHERE resource_owner='cloud' AND resource_id=?)`, input.ID, owner.Namespace, owner.Environment, owner.User, input.ID))
		if errors.Is(err, ErrConflict) {
			return result, ErrSharedConnection
		}
		if err != nil {
			return result, err
		}
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO project_receipts(namespace,environment,actor,request,digest,project_id) VALUES(?,?,?,?,?,?)`, owner.Namespace, owner.Environment, owner.User, input.RequestID, digest, project); err != nil {
		return result, err
	}
	if !authorized() {
		return result, os.ErrPermission
	}
	return result, tx.Commit()
}
