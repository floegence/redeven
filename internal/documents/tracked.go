package documents

import (
	"context"
	"database/sql"
	"encoding/json"
	"time"
)

// Human suggestions are visible to document readers at their base revision.
// They do not consume private Redi proposals or mutate a head on submission.
type RevisionChange struct {
	ID       string   `json:"id"`
	Action   string   `json:"action"`
	Base     int64    `json:"base"`
	Grant    string   `json:"grant"`
	Content  *Content `json:"content"`
	Selected []int    `json:"selected"`
}
type Revision struct {
	ID        string       `json:"id"`
	Seq       int64        `json:"seq"`
	Base      int64        `json:"base"`
	Created   int64        `json:"created"`
	Author    Person       `json:"author"`
	Mine      bool         `json:"mine"`
	State     string       `json:"state"`
	Reviewer  *Person      `json:"reviewer,omitempty"`
	Decided   int64        `json:"decided,omitempty"`
	Published int64        `json:"published,omitempty"`
	Selected  []int        `json:"selected,omitempty"`
	Parts     []ReviewPart `json:"parts,omitempty"`
}

func (s *Store) Revisions(ctx context.Context, o Owner, id, target string, before int64) ([]Revision, error) {
	actor := key(o)
	if actor == "" || before < 0 {
		return nil, ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, `SELECT r.rowid,r.id,r.base,r.created,r.author,r.state,r.reviewer,r.decided,r.published,r.selection,d.owner,coalesce(a.name,''),coalesce(b.name,'') FROM tracked r JOIN documents d ON r.doc=d.id LEFT JOIN members m ON m.doc=d.id AND m.actor=?1 LEFT JOIN doc_names a ON a.doc=d.id AND a.actor=r.author LEFT JOIN doc_names b ON b.doc=d.id AND b.actor=r.reviewer WHERE r.doc=?2 AND d.archived=0 AND (d.owner=?1 OR m.since<=r.base) AND (?3='' OR r.id=?3) AND (?4=0 OR r.rowid<?4) ORDER BY r.rowid DESC LIMIT 50`, actor, id, target, before)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Revision{}
	for rows.Next() {
		var r Revision
		var author, reviewer, selection, owner, a, b string
		if err := rows.Scan(&r.Seq, &r.ID, &r.Base, &r.Created, &author, &r.State, &reviewer, &r.Decided, &r.Published, &selection, &owner, &a, &b); err != nil {
			return nil, err
		}
		r.Author = person(id, author, a, owner == author)
		r.Mine = actor == author
		if reviewer != "" {
			p := person(id, reviewer, b, owner == reviewer)
			r.Reviewer = &p
		}
		if selection != "" {
			if err := json.Unmarshal([]byte(selection), &r.Selected); err != nil {
				return nil, err
			}
		}
		out = append(out, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if target != "" {
		if len(out) != 1 {
			return nil, ErrMissing
		}
		var base, next Content
		if err := tx.QueryRowContext(ctx, "SELECT v.title,v.markdown,r.title,r.markdown FROM tracked r JOIN versions v ON v.doc=r.doc AND v.revision=r.base WHERE r.id=?", target).Scan(&base.Title, &base.Markdown, &next.Title, &next.Markdown); err != nil {
			return nil, err
		}
		out[0].Parts = ReviewPlan(base, next)
	}
	return out, nil
}

// An empty actor retires all member submissions on a full revocation.
func retireSuggestions(ctx context.Context, tx *sql.Tx, id, actor string) error {
	_, err := tx.ExecContext(ctx, `UPDATE tracked SET state='outdated',decided=?1 WHERE doc=?2 AND state='pending' AND (author=?3 OR (?3='' AND author IN (SELECT actor FROM members WHERE doc=?2)))`, time.Now().UnixMilli(), id, actor)
	return err
}

func (s *Store) ChangeRevision(ctx context.Context, o Owner, id string, c RevisionChange) error {
	if !validID(c.ID) || c.Base <= 0 {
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
	if doc.Dashboard || doc.Spreadsheet || doc.Archived || (!doc.Editable && doc.Role != "commenter") {
		return ErrMissing
	}
	if doc.Grant != c.Grant || doc.Revision != c.Base {
		return ErrConflict
	}
	users, err := audience(ctx, tx, id)
	if err != nil {
		return err
	}
	now := time.Now().UnixMilli()
	base := Content{Title: doc.Title, Markdown: doc.Markdown}
	if c.Action == "submit" {
		if c.Content == nil || !c.Content.valid() || *c.Content == base || c.Selected != nil {
			return ErrInvalid
		}
		result, err := tx.ExecContext(ctx, `INSERT INTO tracked(id,doc,base,author,title,markdown,created,state) VALUES(?,?,?,?,?,?,?,'pending') ON CONFLICT DO NOTHING`, c.ID, id, c.Base, actor, c.Content.Title, c.Content.Markdown, now)
		if err != nil {
			return err
		}
		if n, _ := result.RowsAffected(); n == 0 {
			var same bool
			if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM tracked WHERE id=? AND doc=? AND base=? AND author=? AND title=? AND markdown=?)", c.ID, id, c.Base, actor, c.Content.Title, c.Content.Markdown).Scan(&same); err != nil {
				return err
			}
			if same {
				return nil
			}
			return ErrConflict
		}
		people, err := participants(ctx, tx, id)
		if err != nil {
			return err
		}
		for _, p := range people {
			if p.role == "editor" || p.Owner {
				if err := notify(ctx, tx, id, p.actor, actor, "reviewNotice", c.ID); err != nil {
					return err
				}
			}
		}
	} else {
		if c.Content != nil {
			return ErrInvalid
		}
		var author string
		var next Content
		err := tx.QueryRowContext(ctx, "SELECT author,title,markdown FROM tracked WHERE id=? AND doc=? AND base=? AND state='pending'", c.ID, id, c.Base).Scan(&author, &next.Title, &next.Markdown)
		if err == sql.ErrNoRows {
			return ErrConflict
		}
		if err != nil {
			return err
		}
		var published int64
		selection := ""
		switch c.Action {
		case "accepted":
			if !doc.Editable {
				return ErrMissing
			}
			accepted, err := applySelected(base, next, c.Selected)
			if err != nil {
				return err
			}
			doc.Title = accepted.Title
			doc.Markdown = accepted.Markdown
			published = doc.Revision + 1
			data, err := json.Marshal(c.Selected)
			if err != nil {
				return err
			}
			selection = string(data)
		case "rejected":
			if !doc.Editable {
				return ErrMissing
			}
		case "withdrawn":
			if actor != author {
				return ErrMissing
			}
		default:
			return ErrInvalid
		}
		if _, err := tx.ExecContext(ctx, "UPDATE tracked SET state=?,reviewer=?,decided=?,published=?,selection=? WHERE id=?", c.Action, actor, now, published, selection, c.ID); err != nil {
			return err
		}
		if published > 0 {
			if err := appendSnapshot(ctx, tx, id, published, doc, false, actor, "accepted"); err != nil {
				return err
			}
		}
		if users[author] {
			if err := notify(ctx, tx, id, author, actor, c.Action, c.ID); err != nil {
				return err
			}
		}
	}
	return s.commit(tx, users)
}
