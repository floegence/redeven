package projects

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var ErrMaterialBudget = errors.New("selected text exceeds the material budget")

const maxInlineMaterialBytes = 8 << 20
const materialsSchema = `CREATE TABLE project_materials (project_id TEXT NOT NULL REFERENCES projects(id), id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('document','link','upload')), name TEXT NOT NULL, address TEXT NOT NULL, digest TEXT NOT NULL, size INTEGER NOT NULL CHECK(size>=0), PRIMARY KEY(project_id,id))`

type Material struct {
	Path   string `json:"path,omitempty"`
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Name   string `json:"name"`
	URL    string `json:"url,omitempty"`
	Digest string `json:"sha256,omitempty"`
	Size   int64  `json:"size"`
}

type MaterialInput struct {
	Path  string `json:"path,omitempty"`
	Kind  string `json:"kind"`
	URL   string `json:"url,omitempty"`
	Text  string `json:"text,omitempty"`
	Bytes []byte `json:"bytes"`
}

func listMaterials(ctx context.Context, tx *sql.Tx, id string) ([]Material, error) {
	rows, err := tx.QueryContext(ctx, `SELECT id,kind,name,address,digest,size FROM project_materials WHERE project_id=? ORDER BY name,id`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Material{}
	for rows.Next() {
		var item Material
		if err := rows.Scan(&item.ID, &item.Kind, &item.Name, &item.URL, &item.Digest, &item.Size); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (store *Store) addMaterial(ctx context.Context, tx *sql.Tx, projectID, replace string, change Change) error {
	input := change.Material
	if input == nil || change.Name == "" {
		return ErrInvalid
	}
	var data []byte
	if input.Path != "" && input.Kind != "file" && input.Kind != "directory" {
		return ErrInvalid
	}
	switch input.Kind {
	case "file", "directory":
		if !validRepoPath(input.Path) || input.URL != "" || input.Bytes != nil || input.Text != "" {
			return ErrInvalid
		}
		return insertSource(ctx, tx, projectID, input.Kind, change.Name, input.Path)
	case "link":
		address, err := url.ParseRequestURI(input.URL)
		if err != nil || (address.Scheme != "https" && address.Scheme != "http") || address.Hostname() == "" || address.User != nil || len(input.URL) > 8192 || input.Text != "" || input.Bytes != nil {
			return ErrInvalid
		}
	case "document":
		if input.URL != "" || input.Bytes != nil {
			return ErrInvalid
		}
		data = []byte(input.Text)
	case "upload":
		if input.URL != "" || input.Text != "" || input.Bytes == nil {
			return ErrInvalid
		}
		data = input.Bytes
	default:
		return ErrInvalid
	}
	if len(data) > maxInlineMaterialBytes {
		return ErrInvalid
	}
	var digest string
	if input.Kind != "link" {
		sum := sha256.Sum256(data)
		digest = hex.EncodeToString(sum[:])
		directory := filepath.Join(store.blobs, projectID)
		if err := os.MkdirAll(directory, 0700); err != nil {
			return err
		}
		tmp, err := os.CreateTemp(directory, ".upload-*")
		if err != nil {
			return err
		}
		defer os.Remove(tmp.Name())
		_, writeErr := tmp.Write(data)
		if writeErr == nil {
			writeErr = tmp.Sync()
		}
		closeErr := tmp.Close()
		if writeErr != nil {
			return writeErr
		}
		if closeErr != nil {
			return closeErr
		}
		if err = os.Rename(tmp.Name(), filepath.Join(directory, digest)); err != nil {
			return err
		}
	}
	if replace != "" {
		return workerChanged(tx.ExecContext(ctx, `UPDATE project_materials SET name=?,digest=?,size=? WHERE project_id=? AND id=? AND kind='document' AND digest=?`, change.Name, digest, len(data), projectID, replace, change.PreviousDigest))
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO project_materials(project_id,id,kind,name,address,digest,size) VALUES(?,?,?,?,?,?,?)`, projectID, uuid.NewString(), input.Kind, change.Name, input.URL, digest, len(data))
	return err
}

func (store *Store) MaterialPage(ctx context.Context, owner session.PersonalDataOwner, project, id, digest string, offset int) (any, error) {
	if offset < 0 || store.ProjectExists(ctx, owner, project, false) != nil {
		return nil, ErrInvalid
	}
	if id == "" {
		if digest != "" {
			return nil, ErrInvalid
		}
		rows, err := store.db.QueryContext(ctx, `SELECT id,kind,name,digest,size FROM project_materials WHERE project_id=? AND kind IN ('document','upload') ORDER BY name,id LIMIT 17 OFFSET ?`, project, offset)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		items := []Material{}
		for rows.Next() {
			var item Material
			if err := rows.Scan(&item.ID, &item.Kind, &item.Name, &item.Digest, &item.Size); err != nil {
				return nil, err
			}
			items = append(items, item)
		}
		count := min(16, len(items))
		return map[string]any{"items": items[:count], "has_more": len(items) > count, "next_offset": offset + count}, rows.Err()
	}
	item, data, err := store.WorkerMaterialText(ctx, owner, project, id, digest, maxInlineMaterialBytes)
	if err != nil {
		return nil, err
	}
	if offset > len(data) || offset < len(data) && !utf8.RuneStart(data[offset]) {
		return nil, ErrInvalid
	}
	end := min(len(data), offset+8192)
	for end < len(data) && !utf8.RuneStart(data[end]) {
		end--
	}
	return map[string]any{"source": item, "text": string(data[offset:end]), "offset": offset, "next_offset": end, "has_more": end < len(data)}, nil
}

func (store *Store) WorkerMaterialText(ctx context.Context, owner session.PersonalDataOwner, project, id, digest string, remaining int) (Material, []byte, error) {
	if id == "" || digest == "" || remaining < 0 || store.ProjectExists(ctx, owner, project, false) != nil {
		return Material{}, nil, ErrInvalid
	}
	item, file, err := store.OpenMaterial(ctx, owner, project, id, true)
	if err != nil {
		return Material{}, nil, err
	}
	if file == nil {
		return Material{}, nil, ErrInvalid
	}
	defer file.Close()
	if digest != item.Digest {
		return Material{}, nil, ErrConflict
	}
	if item.Size > int64(min(remaining, maxInlineMaterialBytes)) {
		return Material{}, nil, ErrMaterialBudget
	}
	data, err := io.ReadAll(io.LimitReader(file, item.Size+1))
	sum := sha256.Sum256(data)
	if err != nil || int64(len(data)) != item.Size || hex.EncodeToString(sum[:]) != digest || !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		return Material{}, nil, ErrInvalid
	}
	var current bool
	err = store.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_materials m JOIN projects p ON p.id=m.project_id WHERE `+owned+` AND p.id=? AND p.archived=0 AND m.id=? AND m.digest=?)`, owner.Namespace, owner.Environment, owner.User, project, id, digest).Scan(&current)
	if err != nil || !current {
		return Material{}, nil, ErrConflict
	}
	return item, data, nil
}

func (store *Store) OpenMaterial(ctx context.Context, owner session.PersonalDataOwner, projectID, materialID string, partial bool) (Material, *os.File, error) {
	if !validOwner(owner) {
		return Material{}, nil, ErrInvalid
	}
	var item Material
	err := store.db.QueryRowContext(ctx, `SELECT m.id,m.kind,m.name,m.address,m.digest,m.size FROM project_materials m JOIN projects p ON p.id=m.project_id WHERE `+owned+` AND p.id=? AND m.id=?`, owner.Namespace, owner.Environment, owner.User, projectID, materialID).Scan(&item.ID, &item.Kind, &item.Name, &item.URL, &item.Digest, &item.Size)
	if errors.Is(err, sql.ErrNoRows) {
		return Material{}, nil, ErrMissing
	}
	if err != nil {
		return Material{}, nil, err
	}
	if item.Kind == "link" {
		return item, nil, nil
	}
	want, err := hex.DecodeString(item.Digest)
	if err != nil || len(want) != sha256.Size || item.Size < 0 || uuid.Validate(projectID) != nil || strings.ContainsAny(projectID, `/\`) {
		return Material{}, nil, ErrInvalid
	}
	file, err := os.Open(filepath.Join(store.blobs, projectID, item.Digest))
	if err != nil {
		return Material{}, nil, err
	}
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() != item.Size {
		file.Close()
		return Material{}, nil, errors.New("project material size mismatch")
	}
	if !partial {
		sum := sha256.New()
		if _, err := io.Copy(sum, io.NewSectionReader(file, 0, item.Size)); err != nil || !bytes.Equal(sum.Sum(nil), want) {
			file.Close()
			return Material{}, nil, errors.New("project material checksum mismatch")
		}
	}
	return item, file, nil
}
