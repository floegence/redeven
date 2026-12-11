package marketstats

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
)

type Store struct{ db *sql.DB }
type Event struct {
	EventID    string `json:"event_id"`
	Kind       string `json:"kind"`
	ItemID     string `json:"item_id"`
	OccurredAt int64  `json:"occurred_at"`
}

const schema = `CREATE TABLE identity (id INTEGER PRIMARY KEY CHECK(id=1),secret BLOB NOT NULL CHECK(length(secret)=32));
CREATE TABLE adoptions (kind TEXT NOT NULL CHECK(kind IN ('plugin','template')),item_id TEXT NOT NULL,event_id TEXT NOT NULL UNIQUE CHECK(length(event_id)=64),occurred_at INTEGER NOT NULL CHECK(occurred_at>0),state TEXT NOT NULL CHECK(state IN ('pending','sent','excluded')),next_attempt_at INTEGER NOT NULL DEFAULT 0 CHECK(next_attempt_at>=0),PRIMARY KEY(kind,item_id));`

func publicAdoptionKind(stored string) string {
	if stored == "plugin" {
		return "app"
	}
	if stored == "template" {
		return stored
	}
	return ""
}

func Open(path string) (*Store, error) {
	if strings.TrimSpace(path) == "" {
		return nil, errors.New("statistics store path is required")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "market_adoptions_v1", CurrentVersion: 1, MinimumVersion: 1, Pragmas: []string{"PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=3000"}, Initialize: func(tx *sql.Tx) error {
		if _, e := tx.Exec(schema); e != nil {
			return e
		}
		secret := make([]byte, 32)
		if _, e := rand.Read(secret); e != nil {
			return e
		}
		_, e := tx.Exec("INSERT INTO identity VALUES(1,?)", secret)
		return e
	}, ValidateExisting: verifyExisting, Verify: verify})
	if err != nil {
		return nil, err
	}
	return &Store{db}, nil
}
func verifyExisting(tx *sql.Tx) error {
	var kind string
	if err := tx.QueryRow("SELECT db_kind FROM __redeven_db_meta WHERE singleton=1").Scan(&kind); err != nil {
		return err
	}
	if kind != "market_adoptions_v1" {
		return errors.New("unexpected adoption database kind")
	}
	var version int
	if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version != 1 {
		return errors.New("unsupported adoption database version")
	}
	return verify(tx)
}

func verify(tx *sql.Tx) error {
	tables, e := sqliteutil.ListUserTablesTx(tx)
	if e != nil {
		return e
	}
	if len(tables) != 2 || tables[0] != "adoptions" || tables[1] != "identity" {
		return errors.New("invalid adoption database tables")
	}
	// This unreleased v1 has one exact schema, including constraints. Reject
	// drift before reading identities or replaying any receipt.
	for _, ddl := range strings.Split(schema, ";") {
		ddl = strings.TrimSpace(ddl)
		if ddl == "" {
			continue
		}
		name := strings.Fields(ddl)[2]
		var actual string
		if err := tx.QueryRow("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", name).Scan(&actual); err != nil {
			return err
		}
		if strings.Join(strings.Fields(actual), " ") != strings.Join(strings.Fields(ddl), " ") {
			return errors.New("invalid adoption database schema")
		}
	}
	var extra int
	if err := tx.QueryRow("SELECT count(*) FROM sqlite_master WHERE type IN ('view','trigger') OR (type='index' AND name NOT LIKE 'sqlite_%')").Scan(&extra); err != nil {
		return err
	}
	if extra != 0 {
		return errors.New("unexpected adoption database objects")
	}
	var count int
	if e := tx.QueryRow("SELECT count(*) FROM identity WHERE id=1 AND typeof(secret)='blob' AND length(secret)=32").Scan(&count); e != nil {
		return e
	}
	if count != 1 {
		return errors.New("invalid adoption identity")
	}
	var secret []byte
	if err := tx.QueryRow("SELECT secret FROM identity WHERE id=1").Scan(&secret); err != nil {
		return err
	}
	rows, err := tx.Query("SELECT kind,item_id,event_id,occurred_at,state,next_attempt_at FROM adoptions")
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var kind, id, eventID, state string
		var at, nextAttempt int64
		if err := rows.Scan(&kind, &id, &eventID, &at, &state, &nextAttempt); err != nil {
			return err
		}
		h := hmac.New(sha256.New, secret)
		h.Write([]byte(kind + "\x00" + id))
		if eventID != hex.EncodeToString(h.Sum(nil)) {
			return errors.New("invalid stored adoption identity")
		}
		decoded, err := hex.DecodeString(eventID)
		if !ValidID(publicAdoptionKind(kind), id) || err != nil || len(decoded) != 32 || eventID != strings.ToLower(eventID) || at <= 0 || nextAttempt < 0 || (state != "pending" && state != "sent" && state != "excluded") {
			return errors.New("invalid stored adoption")
		}
	}
	return rows.Err()
}
func (s *Store) Close() error {
	if s == nil {
		return nil
	}
	return s.db.Close()
}

// Record persists the first success only. Kept rows make reinstall and upgrade
// idempotent; an item-scoped HMAC avoids publishing a cross-item environment ID.
func (s *Store) Record(ctx context.Context, kind, id string, at int64) error {
	if !ValidID(kind, id) || at <= 0 {
		return errors.New("invalid adoption event")
	}
	if kind == "app" {
		kind = "plugin"
	}
	var secret []byte
	if err := s.db.QueryRowContext(ctx, "SELECT secret FROM identity WHERE id=1").Scan(&secret); err != nil {
		return err
	}
	h := hmac.New(sha256.New, secret)
	h.Write([]byte(kind + "\x00" + id))
	eventID := hex.EncodeToString(h.Sum(nil))
	_, err := s.db.ExecContext(ctx, "INSERT INTO adoptions(kind,item_id,event_id,occurred_at,state) VALUES(?,?,?,?, 'pending') ON CONFLICT(kind,item_id) DO NOTHING", kind, id, eventID, at)
	return err
}
func (s *Store) pending(ctx context.Context) ([]Event, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT event_id,kind,item_id,occurred_at FROM adoptions WHERE state='pending' AND next_attempt_at<=? ORDER BY occurred_at,item_id LIMIT 30", time.Now().UnixMilli())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Event{}
	for rows.Next() {
		var e Event
		if err := rows.Scan(&e.EventID, &e.Kind, &e.ItemID, &e.OccurredAt); err != nil {
			return nil, err
		}
		e.Kind = publicAdoptionKind(e.Kind)
		out = append(out, e)
	}
	return out, rows.Err()
}
func (s *Store) settle(ctx context.Context, id, state string) error {
	_, err := s.db.ExecContext(ctx, "UPDATE adoptions SET state=? WHERE event_id=?", state, id)
	return err
}

func (s *Store) deferUnknown(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "UPDATE adoptions SET next_attempt_at=? WHERE event_id=? AND state='pending'", time.Now().Add(15*time.Minute).UnixMilli(), id)
	return err
}
