package documents

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

type Folder struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Placement struct {
	Folder   string `json:"folder,omitempty"`
	Pinned   bool   `json:"pinned,omitempty"`
	Favorite bool   `json:"favorite,omitempty"`
	Visited  int64  `json:"visited,omitempty"`
}

type PlacementChange struct {
	Folder   *string `json:"folder,omitempty"`
	Pinned   *bool   `json:"pinned,omitempty"`
	Favorite *bool   `json:"favorite,omitempty"`
	Visit    bool    `json:"visit,omitempty"`
}

type Library struct {
	Spaces  []Space   `json:"spaces"`
	Unread  int       `json:"unread"`
	Items   []Summary `json:"items"`
	Folders []Folder  `json:"folders"`
}

// Folders and placement always come from the same private snapshot.
func (s *Store) Library(ctx context.Context, o Owner) (Library, error) {
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Library{}, err
	}
	defer tx.Rollback()
	items, err := list(ctx, tx, actor, "", 0)
	if err != nil {
		return Library{}, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT id,name FROM folders WHERE actor=? ORDER BY name,id", actor)
	if err != nil {
		return Library{}, err
	}
	defer rows.Close()
	out := Library{Items: items, Folders: []Folder{}}
	for rows.Next() {
		var f Folder
		if err := rows.Scan(&f.ID, &f.Name); err != nil {
			return Library{}, err
		}
		out.Folders = append(out.Folders, f)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Spaces, err = spaces(ctx, tx, actor)
	if err != nil {
		return out, err
	}
	err = tx.QueryRowContext(ctx, "SELECT count(*) FROM notices WHERE recipient=? AND seen=0", actor).Scan(&out.Unread)
	return out, err
}

func validID(id string) bool {
	u, err := uuid.Parse(id)
	return err == nil && u.Version() == 4 && u.String() == id
}

// An empty previous name creates a folder. An empty new name removes only
// the folder, atomically returning its documents to the unfiled library.
func (s *Store) ChangeFolder(ctx context.Context, o Owner, id, previous, name string) error {
	actor := key(o)
	name = strings.TrimSpace(name)
	if actor == "" || !validID(id) || previous == "" && name == "" || strings.ContainsAny(name, "\x00\n\r") || utf8.RuneCountInString(name) > 100 {
		return ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var existing string
	err = tx.QueryRowContext(ctx, "SELECT name FROM folders WHERE actor=? AND id=?", actor, id).Scan(&existing)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if previous != existing {
		return ErrConflict
	}
	if name == "" {
		if _, err = tx.ExecContext(ctx, "UPDATE placements SET folder=NULL WHERE actor=? AND folder=?", actor, id); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "DELETE FROM folders WHERE actor=? AND id=?", actor, id)
	} else {
		var taken bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM folders WHERE actor=? AND name=? AND id!=?)", actor, name, id).Scan(&taken); err != nil {
			return err
		}
		if taken {
			return ErrConflict
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO folders(actor,id,name) VALUES(?,?,?) ON CONFLICT(actor,id) DO UPDATE SET name=excluded.name", actor, id, name)
	}
	if err != nil {
		return err
	}
	return s.commit(tx, map[string]bool{actor: true})
}

func place(ctx context.Context, tx *sql.Tx, actor, id string, c PlacementChange) error {
	if c.Folder != nil && *c.Folder != "" {
		var ok bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM folders WHERE actor=? AND id=?)", actor, *c.Folder).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return ErrMissing
		}
	}
	// Patch only fields supplied by the caller so an access event on another
	// device never resets a favorite, folder or pin.
	var visited int64
	if c.Visit {
		visited = time.Now().UnixMilli()
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO placements(actor,doc,folder,pinned,favorite,visited)
 VALUES(?1,?2,nullif(?3,''),coalesce(?4,0),coalesce(?5,0),?6)
 ON CONFLICT(actor,doc) DO UPDATE SET folder=nullif(coalesce(?3,folder),''),pinned=coalesce(?4,pinned),favorite=coalesce(?5,favorite),visited=max(visited,?6)`, actor, id, c.Folder, c.Pinned, c.Favorite, visited)
	return err
}

func (s *Store) Organize(ctx context.Context, o Owner, id string, c PlacementChange) error {
	if c.Folder == nil && c.Favorite == nil && c.Pinned == nil && !c.Visit {
		return ErrInvalid
	}
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return err
	}
	if doc.Archived {
		return ErrMissing
	}
	if err = place(ctx, tx, actor, id, c); err != nil {
		return err
	}
	return s.commit(tx, map[string]bool{actor: true})
}
