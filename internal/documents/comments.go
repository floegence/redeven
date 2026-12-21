package documents

import (
	"context"
	"database/sql"
	"errors"
	"sort"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/google/uuid"
)

type Comment struct {
	ID      string `json:"id"`
	Author  Person `json:"author"`
	Message string `json:"message"`
	Created int64  `json:"created"`
	Seq     int    `json:"seq"`
}
type Discussion struct {
	Cell       string  `json:"cell,omitempty"`
	ID         string  `json:"id"`
	Quote      string  `json:"quote"`
	Offset     int     `json:"offset"`
	Version    int     `json:"version"`
	Resolved   bool    `json:"resolved"`
	Total      int     `json:"total"`
	CanResolve bool    `json:"can_resolve"`
	First      Comment `json:"first"`
}
type DiscussionList struct {
	Revision int64        `json:"revision"`
	Items    []Discussion `json:"items"`
}
type CommentChange struct {
	Cell     string `json:"cell,omitempty"`
	ID       string `json:"id"`
	Thread   string `json:"thread,omitempty"`
	Revision int64  `json:"revision"`
	Version  int    `json:"version,omitempty"`
	Message  string `json:"message,omitempty"`
	Quote    string `json:"quote,omitempty"`
	Offset   int    `json:"offset,omitempty"`
	Resolved *bool  `json:"resolved,omitempty"`
}

// The editor reports UTF-16 offsets. Persistent anchors use exact byte
// offsets into saved Markdown. Reject positions inside a surrogate pair.
func byteOffset(text string, units int) int {
	for i, r := range text {
		if units == 0 {
			return i
		}
		units -= utf16.RuneLen(r)
		if units < 0 {
			return -1
		}
	}
	if units == 0 {
		return len(text)
	}
	return -1
}
func textOffset(text string) int {
	n := 0
	for _, r := range text {
		n += utf16.RuneLen(r)
	}
	return n
}

// Preserve repeated occurrences in unchanged prefix/suffix regions. In the
// modified region only a unique surviving quote can be reattached.
func moveDiscussions(ctx context.Context, tx *sql.Tx, id string, revision int64, next string) error {
	var old string
	err := tx.QueryRowContext(ctx, "SELECT markdown FROM versions WHERE doc=?1 AND revision=?2 AND EXISTS(SELECT 1 FROM discussions WHERE doc=?1 AND offset>=0)", id, revision).Scan(&old)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if old == next {
		return nil
	}
	prefix, suffix := 0, 0
	for prefix < min(len(old), len(next)) && old[prefix] == next[prefix] {
		prefix++
	}
	for suffix < min(len(old), len(next))-prefix && old[len(old)-1-suffix] == next[len(next)-1-suffix] {
		suffix++
	}
	rows, err := tx.QueryContext(ctx, "SELECT id,quote,offset FROM discussions WHERE doc=? AND offset>=0", id)
	if err != nil {
		return err
	}
	defer rows.Close()
	updates := map[string]int{}
	for rows.Next() {
		var thread, quote string
		var at int
		if err := rows.Scan(&thread, &quote, &at); err != nil {
			return err
		}
		if at+len(quote) <= prefix {
			continue
		}
		moved := -1
		if at >= len(old)-suffix {
			moved = at + len(next) - len(old)
		} else if found := strings.Index(next, quote); found >= 0 && strings.LastIndex(next, quote) == found && strings.Index(old, quote) == strings.LastIndex(old, quote) {
			moved = found
		}
		updates[thread] = moved
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for thread, at := range updates {
		if _, err := tx.ExecContext(ctx, "UPDATE discussions SET offset=? WHERE id=?", at, thread); err != nil {
			return err
		}
	}
	return nil
}

const commentAuthor = `c.id,c.author,c.message,c.created,c.seq,coalesce(n.name,''),d.owner=c.author`
const commentFrom = ` FROM discussions t JOIN documents d ON t.doc=d.id JOIN comments c ON c.discussion=t.id LEFT JOIN doc_names n ON n.doc=t.doc AND n.actor=c.author LEFT JOIN members m ON m.doc=t.doc AND m.actor=?1 WHERE t.doc=?2 AND d.archived=0 AND (d.owner=?1 OR m.since<=t.base)`

func (c *Comment) scan(row *sql.Rows, id string, extra ...any) error {
	var actor, name string
	var owner bool
	if err := row.Scan(append(extra, &c.ID, &actor, &c.Message, &c.Created, &c.Seq, &name, &owner)...); err != nil {
		return err
	}
	c.Author = person(id, actor, name, owner)
	return nil
}
func (s *Store) Discussions(ctx context.Context, o Owner, id string) (DiscussionList, error) {
	out := DiscussionList{Items: []Discussion{}}
	actor := key(o)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	doc, err := read(ctx, tx, actor, id, 0)
	if err != nil {
		return out, err
	}
	if doc.Archived {
		return out, ErrMissing
	}
	out.Revision = doc.Revision
	rows, err := tx.QueryContext(ctx, `SELECT t.id,t.quote,t.offset,t.version,t.resolved,(SELECT count(*) FROM comments r WHERE r.discussion=t.id),c.author=?1,`+commentAuthor+commentFrom+` AND c.seq=1 ORDER BY t.resolved,t.updated DESC,t.id`, actor, id)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	var anchored []int
	for rows.Next() {
		var t Discussion
		var mine bool
		if err := t.First.scan(rows, id, &t.ID, &t.Quote, &t.Offset, &t.Version, &t.Resolved, &t.Total, &mine); err != nil {
			return out, err
		}
		if doc.Spreadsheet {
			tab, cell, _ := strings.Cut(t.Quote, "!")
			t.Cell = t.Quote
			t.Quote = cell
			if sheet := (rectangle{tab: tab}).sheet(doc.Workbook); sheet != nil {
				t.Quote = sheet.Name + " · " + cell
				t.Offset = 0
			}
		} else if t.Offset >= 0 {
			if t.Offset > len(doc.Markdown) || !strings.HasPrefix(doc.Markdown[t.Offset:], t.Quote) {
				return out, ErrConflict
			}
			anchored = append(anchored, len(out.Items))
		}
		t.CanResolve = doc.Editable || mine && doc.Role == "commenter"
		out.Items = append(out.Items, t)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	// Preserve recency order for the panel while scanning the Markdown at
	// most once, even when many comments share a long prefix.
	sort.Slice(anchored, func(i, j int) bool { return out.Items[anchored[i]].Offset < out.Items[anchored[j]].Offset })
	at, units := 0, 0
	for _, i := range anchored {
		next := out.Items[i].Offset
		units += textOffset(doc.Markdown[at:next])
		out.Items[i].Offset = units
		at = next
	}
	return out, nil
}
func (s *Store) Replies(ctx context.Context, o Owner, id, thread string, before int) ([]Comment, error) {
	if key(o) == "" || before < 0 {
		return nil, ErrInvalid
	}
	rows, err := s.db.QueryContext(ctx, "SELECT "+commentAuthor+commentFrom+" AND t.id=?3 AND c.seq>1 AND (?4=0 OR c.seq<?4) ORDER BY c.seq DESC LIMIT 50", key(o), id, thread, before)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Comment{}
	for rows.Next() {
		var c Comment
		if err := c.scan(rows, id); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}
func (s *Store) Discuss(ctx context.Context, o Owner, id string, c CommentChange) error {
	c.Message = strings.TrimSpace(c.Message)
	if c.Revision <= 0 || len(c.Message) > 4096 || strings.ContainsRune(c.Message, 0) || !utf8.ValidString(c.Message) {
		return ErrInvalid
	}
	if c.Resolved != nil {
		if c.Thread == "" || c.ID != "" || c.Message != "" {
			return ErrInvalid
		}
	} else if uuid.Validate(c.ID) != nil || c.Message == "" {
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
	if doc.Dashboard || doc.Archived || (!doc.Editable && doc.Role != "commenter") {
		return ErrMissing
	}
	if c.Cell != "" && (!doc.Spreadsheet || c.Thread != "" || c.Quote != "" || c.Offset != 0) {
		return ErrInvalid
	}
	// A retry after a lost response may confirm its own committed message.
	// A different author, target or body cannot reuse that identity.
	if c.Resolved == nil {
		var thread, message, quote string
		err = tx.QueryRowContext(ctx, "SELECT t.id,c.message,t.quote"+commentFrom+" AND c.id=?3 AND c.author=?1", actor, id, c.ID).Scan(&thread, &message, &quote)
		if err == nil {
			if message == c.Message && ((c.Thread == "" && thread == c.ID && (!doc.Spreadsheet || quote == c.Cell)) || (c.Thread != "" && thread == c.Thread && thread != c.ID)) {
				return nil
			}
			return ErrConflict
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
	}
	if doc.Revision != c.Revision {
		return ErrConflict
	}
	now := time.Now().UnixMilli()
	seq := 1
	if c.Thread == "" {
		at := byteOffset(doc.Markdown, c.Offset)
		if doc.Spreadsheet {
			// Spreadsheet threads follow a tab identity and a physical address, even
			// when its value changes. A deleted tab leaves a detached discussion.
			tab, cell, _ := strings.Cut(c.Cell, "!")
			if c.Version != 0 || !validAddress(cell) || (rectangle{tab: tab}).sheet(doc.Workbook) == nil {
				return ErrInvalid
			}
			c.Quote = c.Cell
			at = -1
		} else if c.Version != 0 || at < 0 || strings.TrimSpace(c.Quote) == "" || len(c.Quote) > 4096 || !strings.HasPrefix(doc.Markdown[at:], c.Quote) {
			return ErrInvalid
		}
		c.Thread = c.ID
		result, err := tx.ExecContext(ctx, "INSERT INTO discussions(id,doc,base,quote,offset,updated) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING", c.Thread, id, c.Revision, c.Quote, at, now)
		if err != nil {
			return err
		}
		if n, _ := result.RowsAffected(); n != 1 {
			return ErrConflict
		}
	} else {
		if c.Quote != "" || c.Offset != 0 || c.Version <= 0 {
			return ErrInvalid
		}
		var version int
		var resolved, mine bool
		err = tx.QueryRowContext(ctx, "SELECT t.version,t.resolved,c.author=?1,(SELECT count(*)+1 FROM comments r WHERE r.discussion=t.id)"+commentFrom+" AND t.id=?3 AND c.seq=1", actor, id, c.Thread).Scan(&version, &resolved, &mine, &seq)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrMissing
		}
		if err != nil {
			return err
		}
		if version != c.Version {
			return ErrConflict
		}
		if c.Resolved != nil {
			if !doc.Editable && !mine {
				return ErrMissing
			}
			if *c.Resolved == resolved {
				return ErrConflict
			}
			resolved = *c.Resolved
		} else if resolved {
			return ErrConflict
		}
		if _, err := tx.ExecContext(ctx, "UPDATE discussions SET version=version+1,resolved=?,updated=? WHERE id=?", resolved, now, c.Thread); err != nil {
			return err
		}
	}
	if c.Resolved == nil {
		result, err := tx.ExecContext(ctx, "INSERT INTO comments VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING", c.ID, c.Thread, actor, c.Message, now, seq)
		if err != nil {
			return err
		}
		if n, _ := result.RowsAffected(); n != 1 {
			return ErrConflict
		}
	}
	if err := commentActivity(ctx, tx, id, actor, c); err != nil {
		return err
	}
	users, err := audience(ctx, tx, id)
	if err != nil {
		return err
	}
	return s.commit(tx, users)
}
