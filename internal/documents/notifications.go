package documents

import (
	"context"
	"database/sql"
	"regexp"
	"time"
)

type participant struct {
	Person
	actor, role string
	since       int64
}

func participants(ctx context.Context, tx *sql.Tx, id string) ([]participant, error) {
	rows, err := tx.QueryContext(ctx, `SELECT p.actor,p.role,p.since,coalesce(n.name,'') FROM (SELECT owner actor,'owner' role,1 since FROM documents WHERE id=?1 UNION ALL SELECT actor,role,since FROM members WHERE doc=?1) p LEFT JOIN doc_names n ON n.doc=?1 AND n.actor=p.actor ORDER BY p.since,p.actor`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []participant{}
	for rows.Next() {
		var p participant
		var name string
		if err := rows.Scan(&p.actor, &p.role, &p.since, &name); err != nil {
			return nil, err
		}
		p.Person = person(id, p.actor, name, p.role == "owner")
		out = append(out, p)
	}
	return out, rows.Err()
}

// Include offline collaborators, never grant handles or personal identities.
func (s *Store) Directory(ctx context.Context, o Owner, id, thread string) ([]Person, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	actor := key(o)
	doc, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return nil, err
	}
	if doc.Archived || (!doc.Editable && doc.Role != "commenter") {
		return nil, ErrMissing
	}
	base := doc.Revision
	if thread != "" {
		err = tx.QueryRowContext(ctx, "SELECT t.base"+commentFrom+" AND t.id=?3 AND c.seq=1", actor, id, thread).Scan(&base)
		if err == sql.ErrNoRows {
			return nil, ErrMissing
		}
		if err != nil {
			return nil, err
		}
	}
	people, err := participants(ctx, tx, id)
	if err != nil {
		return nil, err
	}
	out := []Person{}
	for _, p := range people {
		if p.actor != actor && p.since <= base {
			out = append(out, p.Person)
		}
	}
	return out, nil
}

func notify(ctx context.Context, tx *sql.Tx, id, recipient, actor, kind, target string) error {
	if recipient == actor {
		return nil
	}
	_, err := tx.ExecContext(ctx, "INSERT INTO notices(recipient,doc,actor,kind,target,created) VALUES(?,?,?,?,?,?)", recipient, id, actor, kind, target, time.Now().UnixMilli())
	return err
}
func syncMentions(ctx context.Context, tx *sql.Tx, id, actor string, mentions map[string]bool) error {
	rows, err := tx.QueryContext(ctx, "SELECT person FROM body_mentions WHERE doc=?", id)
	if err != nil {
		return err
	}
	defer rows.Close()
	previous := map[string]bool{}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return err
		}
		previous[p] = true
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for p := range previous {
		if !mentions[p] {
			if _, err := tx.ExecContext(ctx, "DELETE FROM body_mentions WHERE doc=? AND person=?", id, p); err != nil {
				return err
			}
		} else {
			delete(mentions, p)
		}
	}
	if len(mentions) == 0 {
		return nil
	}
	people, err := participants(ctx, tx, id)
	if err != nil {
		return err
	}
	for _, p := range people {
		if mentions[p.ID] {
			if _, err := tx.ExecContext(ctx, "INSERT INTO body_mentions VALUES(?,?)", id, p.ID); err != nil {
				return err
			}
			if err := notify(ctx, tx, id, p.actor, actor, "bodyMention", p.ID); err != nil {
				return err
			}
		}
	}
	return nil
}

var commentMention = regexp.MustCompile(`\[@[^\]\r\n]{1,80}\]\(#member/([0-9a-f]{20})\)`)

func commentActivity(ctx context.Context, tx *sql.Tx, id, actor string, c CommentChange) error {
	var base int64
	if err := tx.QueryRowContext(ctx, "SELECT base FROM discussions WHERE doc=? AND id=?", id, c.Thread).Scan(&base); err != nil {
		return err
	}
	people, err := participants(ctx, tx, id)
	if err != nil {
		return err
	}
	mentioned := map[string]bool{}
	for _, match := range commentMention.FindAllStringSubmatch(c.Message, -1) {
		mentioned[match[1]] = true
	}
	rows, err := tx.QueryContext(ctx, "SELECT DISTINCT author FROM comments WHERE discussion=?", c.Thread)
	if err != nil {
		return err
	}
	defer rows.Close()
	involved := map[string]bool{}
	for rows.Next() {
		var who string
		if err := rows.Scan(&who); err != nil {
			return err
		}
		involved[who] = true
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, p := range people {
		if p.since > base || p.actor == actor {
			continue
		}
		kind := "replyNotice"
		switch {
		case mentioned[p.ID]:
			kind = "commentMention"
		case !p.Owner && !involved[p.actor]:
			continue
		case c.Resolved != nil:
			kind = "reopenedNotice"
			if *c.Resolved {
				kind = "resolvedNotice"
			}
		case c.ID == c.Thread:
			kind = "commentNotice"
		}
		if err := notify(ctx, tx, id, p.actor, actor, kind, c.Thread); err != nil {
			return err
		}
	}
	return nil
}

type Notice struct {
	Seq     int64  `json:"seq"`
	Doc     string `json:"doc"`
	Author  Person `json:"author"`
	Kind    string `json:"kind"`
	Target  string `json:"target"`
	Seen    bool   `json:"seen"`
	Created int64  `json:"created"`
}

func (s *Store) Inbox(ctx context.Context, o Owner, before int64, unread bool) ([]Notice, error) {
	actor := key(o)
	if actor == "" || before < 0 {
		return nil, ErrInvalid
	}
	rows, err := s.db.QueryContext(ctx, `SELECT n.seq,n.doc,n.actor,n.kind,n.target,n.seen,n.created,d.owner=n.actor,coalesce(l.name,'') FROM notices n JOIN documents d ON d.id=n.doc LEFT JOIN members m ON m.doc=n.doc AND m.actor=?1 LEFT JOIN doc_names l ON l.doc=n.doc AND l.actor=n.actor WHERE n.recipient=?1 AND d.archived=0 AND (d.owner=?1 OR m.actor IS NOT NULL) AND (?2=0 OR n.seq<?2) AND (?3=0 OR n.seen=0) ORDER BY n.seq DESC LIMIT 50`, actor, before, unread)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Notice{}
	for rows.Next() {
		var n Notice
		var who, name string
		var owner bool
		if err := rows.Scan(&n.Seq, &n.Doc, &who, &n.Kind, &n.Target, &n.Seen, &n.Created, &owner, &name); err != nil {
			return nil, err
		}
		n.Author = person(n.Doc, who, name, owner)
		out = append(out, n)
	}
	return out, rows.Err()
}
func (s *Store) MarkSeen(ctx context.Context, o Owner, seq int64, all bool) error {
	actor := key(o)
	if actor == "" || seq <= 0 {
		return ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, "UPDATE notices SET seen=1 WHERE recipient=? AND seen=0 AND (seq=? OR (? AND seq<?))", actor, seq, all, seq)
	if err != nil {
		return err
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return nil
	}
	return s.commit(tx, map[string]bool{actor: true})
}
