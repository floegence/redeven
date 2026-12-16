package automation

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"github.com/floegence/redeven/internal/storagecontract"
)

// StorageLocations reads bounded owner-authorized canonical records. It never
// opens the referenced directories or derives history from a second catalog.
func (s *Store) StorageLocations(ctx context.Context, o Owner, source, cursor, stateDir string) (storagecontract.BindingPage, error) {
	out := storagecontract.BindingPage{Entries: []storagecontract.Binding{}}
	if !o.valid() {
		return out, ErrUnauthorized
	}
	after := int64(0)
	if cursor != "" {
		var err error
		after, err = strconv.ParseInt(cursor, 10, 64)
		if err != nil || after < 0 {
			return out, ErrInvalid
		}
	}
	var query string
	switch source {
	case "workflows":
		query = `SELECT rowid,id,body FROM workflows WHERE owner_user=? AND owner_env=? AND rowid>? ORDER BY rowid LIMIT 51`
	case "publications":
		query = `SELECT p.rowid,p.workflow_id,p.body FROM publications p JOIN workflows w ON w.id=p.workflow_id WHERE w.owner_user=? AND w.owner_env=? AND p.rowid>? ORDER BY p.rowid LIMIT 51`
	case "runs":
		query = `SELECT r.rowid,r.id,json_set(r.body,'$.definition',json_extract(p.body,'$.definition')) FROM runs r JOIN publications p ON p.workflow_id=r.workflow_id AND p.version=json_extract(r.body,'$.definition_version') WHERE r.owner_user=? AND r.owner_env=? AND r.rowid>? ORDER BY r.rowid LIMIT 51`
	default:
		return out, ErrInvalid
	}
	rows, err := s.db.QueryContext(ctx, query, o.User, o.Environment, after)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	count, last := 0, int64(0)
	for rows.Next() {
		var row int64
		var id, raw string
		if err := rows.Scan(&row, &id, &raw); err != nil {
			return out, err
		}
		if count == 50 {
			out.NextCursor = strconv.FormatInt(last, 10)
			break
		}
		count++
		last = row
		var d Definition
		runPath := ""
		switch source {
		case "workflows":
			var v Workflow
			if err := json.Unmarshal([]byte(raw), &v); err != nil {
				return out, err
			}
			d = v.Definition
		case "publications":
			var v Published
			if err := json.Unmarshal([]byte(raw), &v); err != nil {
				return out, err
			}
			d = v.Definition
		case "runs":
			var v Run
			if err := json.Unmarshal([]byte(raw), &v); err != nil {
				return out, err
			}
			d = v.Definition
			runPath = v.Directory
		}
		for _, ref := range []struct{ role, path string }{{"project", d.WorkingDirectory}, {"run_files", d.OutputDirectory}, {"run_files", runPath}} {
			if strings.TrimSpace(ref.path) == "" || !storagecontract.External(ref.path, stateDir) {
				continue
			}
			out.Entries = append(out.Entries, storagecontract.Binding{ID: fmt.Sprintf("%s:%d:%s:%s", id, row, ref.role, ref.path), Owner: "automation", Path: ref.path, Role: ref.role, Backup: "external"})
		}
	}
	return out, rows.Err()
}
