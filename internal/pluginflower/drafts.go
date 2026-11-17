package pluginflower

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// Composer data is user intent, never canonical messages or execution state.
// It belongs to the binding and survives the sandbox's deliberately fresh origin.
type Draft struct {
	ScopeID  string          `json:"scope_id"`
	ThreadID string          `json:"thread_id"`
	Revision int64           `json:"revision"`
	Value    json.RawMessage `json:"value"`
}
type DraftFile struct {
	ScopeID string `json:"scope_id"`
	FileID  string `json:"file_id"`
	Digest  string `json:"digest"`
	Size    int64  `json:"size"`
	Offset  int64  `json:"offset"`
	Bytes   []byte `json:"bytes"`
}

func validDraftKey(key string) bool {
	return key != "" && len(key) <= 256 && !strings.ContainsRune(key, 0)
}
func (s *Store) draftBinding(ctx context.Context, owner Owner, binding string) error {
	b, err := s.Get(ctx, owner, binding)
	if err != nil {
		return err
	}
	if b.Lifecycle != "active" {
		return ErrUnavailable
	}
	return nil
}
func (s *Store) Drafts(ctx context.Context, owner Owner, binding string) ([]Draft, error) {
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT scope_id,thread_id,revision,value_json FROM composer_drafts WHERE binding_id=? ORDER BY updated_at DESC`, binding)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Draft{}
	for rows.Next() {
		var d Draft
		var raw string
		if err := rows.Scan(&d.ScopeID, &d.ThreadID, &d.Revision, &raw); err != nil {
			return nil, err
		}
		d.Value = json.RawMessage(raw)
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *Store) SaveDraft(ctx context.Context, owner Owner, binding string, draft Draft) (Draft, error) {
	if !validDraftKey(draft.ScopeID) || draft.Revision < 0 {
		return Draft{}, ErrInvalid
	}
	value, err := canonicalObject(draft.Value, 256<<10)
	if err != nil {
		return Draft{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return Draft{}, err
	}
	if draft.ThreadID != "" {
		var active int
		if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM conversations WHERE binding_id=? AND thread_id=? AND lifecycle IN ('active','archived')`, binding, draft.ThreadID).Scan(&active); err != nil {
			return Draft{}, err
		}
		if active != 1 {
			return Draft{}, ErrUnavailable
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Draft{}, err
	}
	defer tx.Rollback()
	var previous string
	var revision int64
	err = tx.QueryRowContext(ctx, `SELECT revision,value_json FROM composer_drafts WHERE binding_id=? AND scope_id=?`, binding, draft.ScopeID).Scan(&revision, &previous)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return Draft{}, err
	}
	if revision != draft.Revision {
		if revision == draft.Revision+1 && previous == string(value) {
			draft.Revision = revision
			draft.Value = value
			return draft, nil
		}
		return Draft{}, ErrConflict
	}
	var count, total int
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(CASE WHEN value_json<>'{}' THEN 1 ELSE 0 END),0),COALESCE(SUM(length(value_json)),0) FROM composer_drafts WHERE binding_id=?`, binding).Scan(&count, &total); err != nil {
		return Draft{}, err
	}
	if string(value) != "{}" && (revision == 0 || previous == "{}") && count >= 32 || total-len(previous)+len(value) > 1<<20 {
		return Draft{}, errors.New("composer draft quota exceeded")
	}
	draft.Revision++
	draft.Value = value
	_, err = tx.ExecContext(ctx, `INSERT INTO composer_drafts VALUES(?,?,?,?,?,?) ON CONFLICT(binding_id,scope_id) DO UPDATE SET thread_id=excluded.thread_id,revision=excluded.revision,value_json=excluded.value_json,updated_at=excluded.updated_at`, binding, draft.ScopeID, draft.ThreadID, draft.Revision, string(value), time.Now().UnixMilli())
	if err != nil {
		return Draft{}, err
	}
	return draft, tx.Commit()
}

func (s *Store) WriteDraftFile(ctx context.Context, owner Owner, binding string, file DraftFile) (int64, error) {
	if !validDraftKey(file.ScopeID) || !validDraftKey(file.FileID) || len(file.Digest) != 64 || file.Size < 0 || file.Size > 10<<20 || file.Offset < 0 || len(file.Bytes) > 256<<10 || file.Offset+int64(len(file.Bytes)) > file.Size {
		return 0, ErrInvalid
	}
	if _, err := hex.DecodeString(file.Digest); err != nil {
		return 0, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return 0, err
	}
	var draftExists int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM composer_drafts d WHERE d.binding_id=? AND d.scope_id=? AND d.value_json<>'{}' AND (d.thread_id='' OR EXISTS(SELECT 1 FROM conversations c WHERE c.binding_id=d.binding_id AND c.thread_id=d.thread_id AND c.lifecycle IN ('active','archived')))`, binding, file.ScopeID).Scan(&draftExists); err != nil {
		return 0, err
	}
	if draftExists != 1 {
		return 0, ErrUnavailable
	}
	var digest string
	var size int64
	var data []byte
	err := s.db.QueryRowContext(ctx, `SELECT digest,size,content FROM composer_files WHERE binding_id=? AND scope_id=? AND file_id=?`, binding, file.ScopeID, file.FileID).Scan(&digest, &size, &data)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	if err == nil && (digest != file.Digest || size != file.Size) {
		return 0, ErrConflict
	}
	if file.Offset != int64(len(data)) {
		end := file.Offset + int64(len(file.Bytes))
		if end <= int64(len(data)) && bytes.Equal(data[file.Offset:end], file.Bytes) {
			return int64(len(data)), nil
		}
		return 0, ErrConflict
	}
	var total, count int
	if err = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(length(content)),0),COUNT(*) FROM composer_files WHERE binding_id=?`, binding).Scan(&total, &count); err != nil {
		return 0, err
	}
	if total+len(file.Bytes) > 64<<20 || digest == "" && count >= 128 {
		return 0, errors.New("composer file quota exceeded")
	}
	var global int
	if err = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(length(content)),0) FROM composer_files`).Scan(&global); err != nil {
		return 0, err
	}
	if global+len(file.Bytes) > 256<<20 {
		return 0, errors.New("composer storage quota exceeded")
	}
	data = append(data, file.Bytes...)
	if int64(len(data)) == file.Size {
		hash := sha256.Sum256(data)
		if hex.EncodeToString(hash[:]) != file.Digest {
			return 0, ErrInvalid
		}
	}
	if data == nil {
		data = []byte{}
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO composer_files VALUES(?,?,?,?,?,?,?) ON CONFLICT(binding_id,scope_id,file_id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at`, binding, file.ScopeID, file.FileID, file.Digest, file.Size, data, time.Now().UnixMilli())
	return int64(len(data)), err
}

func (s *Store) ReadDraftFile(ctx context.Context, owner Owner, binding, scope, id string, offset int64) (DraftFile, error) {
	if !validDraftKey(scope) || !validDraftKey(id) || offset < 0 {
		return DraftFile{}, ErrInvalid
	}
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return DraftFile{}, err
	}
	file := DraftFile{ScopeID: scope, FileID: id, Offset: offset}
	var length int64
	err := s.db.QueryRowContext(ctx, `SELECT digest,size,length(content),substr(content,?,?) FROM composer_files WHERE binding_id=? AND scope_id=? AND file_id=?`, offset+1, 256<<10, binding, scope, id).Scan(&file.Digest, &file.Size, &length, &file.Bytes)
	if err != nil {
		return DraftFile{}, ErrUnavailable
	}
	if length != file.Size || offset > length {
		return DraftFile{}, ErrUnavailable
	}
	if file.Bytes == nil {
		file.Bytes = []byte{}
	}
	return file, nil
}

func (s *Store) PruneDraftFiles(ctx context.Context, owner Owner, binding, scope string, keep []string) error {
	if !validDraftKey(scope) || len(keep) > 128 {
		return ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.draftBinding(ctx, owner, binding); err != nil {
		return err
	}
	args := []any{binding, scope}
	query := `DELETE FROM composer_files WHERE binding_id=? AND scope_id=?`
	if len(keep) > 0 {
		query += ` AND file_id NOT IN (` + strings.TrimSuffix(strings.Repeat("?,", len(keep)), ",") + `)`
		for _, id := range keep {
			if !validDraftKey(id) {
				return ErrInvalid
			}
			args = append(args, id)
		}
	}
	_, err := s.db.ExecContext(ctx, query, args...)
	return err
}
