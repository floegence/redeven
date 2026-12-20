package documents

import (
	"context"
	"database/sql"
	"errors"
	"sort"
	"sync"
	"time"

	"github.com/google/uuid"
)

// A cursor is a UTF-16 range or sheet rectangle at a saved revision. The
// server never accepts a peer name, identity or role from a cursor update.
type Cursor struct {
	Revision int64  `json:"revision"`
	Cells    string `json:"cells,omitempty"`
	Start    int    `json:"start"`
	End      int    `json:"end"`
}
type Peer struct {
	Person
	Session string  `json:"session"`
	Role    string  `json:"role"`
	Cursor  *Cursor `json:"cursor,omitempty"`
}
type Roster struct {
	Self  Person `json:"self"`
	Peers []Peer `json:"peers"`
}
type Presence struct {
	store                              *Store
	doc, actor, client, grant, session string
	cursor                             *Cursor
	expires                            time.Time
	changed                            chan struct{}
	once                               sync.Once
}

func (p *Presence) Changes() <-chan struct{} {
	if p == nil {
		return nil
	}
	return p.changed
}
func (s *Store) notifyRoom(id string) {
	for p := range s.rooms[id] {
		select {
		case p.changed <- struct{}{}:
		default:
		}
	}
}
func (p *Presence) Leave() {
	if p == nil {
		return
	}
	p.once.Do(func() {
		s := p.store
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.rooms[p.doc], p)
		if len(s.rooms[p.doc]) == 0 {
			delete(s.rooms, p.doc)
		} else {
			s.notifyRoom(p.doc)
		}
	})
}

const accessQuery = `SELECT d.revision,coalesce(m.grant_id,'') FROM documents d LEFT JOIN members m ON m.doc=d.id AND m.actor=?1 WHERE d.id=?2 AND d.archived=0 AND (d.owner=?1 OR m.since<=d.revision)`

func (s *Store) Enter(ctx context.Context, o Owner, id, client string) (*Presence, error) {
	if key(o) == "" || uuid.Validate(client) != nil || uuid.Validate(id) != nil {
		return nil, ErrInvalid
	}
	p := &Presence{store: s, doc: id, actor: key(o), client: client, session: uuid.NewString(), changed: make(chan struct{}, 1), expires: time.Now().Add(35 * time.Second)}
	var revision int64
	if err := s.db.QueryRowContext(ctx, accessQuery, p.actor, id).Scan(&revision, &p.grant); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrMissing
		}
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.rooms[id] == nil {
		s.rooms[id] = map[*Presence]struct{}{}
	}
	for old := range s.rooms[id] {
		if old.actor == p.actor && old.client == client {
			delete(s.rooms[id], old)
		}
	}
	s.rooms[id][p] = struct{}{}
	s.notifyRoom(id)
	return p, nil
}
func (s *Store) Move(ctx context.Context, o Owner, id, client string, c Cursor) error {
	actor := key(o)
	if actor == "" || c.Start < 0 || c.End < c.Start || c.End > MaxBytes || c.Revision < 0 {
		return ErrInvalid
	}
	var revision int64
	var grant string
	rect, ok := sheetRect(c.Cells)
	if c.Cells != "" && (!ok || c.Start != 0 || c.End != 0 || c.Revision == 0) {
		return ErrInvalid
	}
	var valid bool
	// Resolve the matching tab and grant in one snapshot. Do not load cell
	// values into the room or fan out workbook content to other sessions.
	err := s.db.QueryRowContext(ctx, `SELECT a.*, CASE WHEN w.doc IS NULL THEN ?3='' ELSE ?3!='' AND EXISTS(SELECT 1 FROM json_each(w.data,'$.sheets') t WHERE t.value ->> 'id'=?3) END FROM (`+accessQuery+`) a LEFT JOIN workbook_versions w ON w.doc=?2 AND w.revision=a.revision`, actor, id, rect.tab).Scan(&revision, &grant, &valid)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrMissing
	}
	if err != nil {
		return err
	}
	if c.Revision == revision && !valid {
		return ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for p := range s.rooms[id] {
		if actor == p.actor && client == p.client && grant == p.grant {
			if c.Revision != revision {
				if p.cursor == nil {
					return nil
				}
				p.cursor = nil
			} else {
				if p.cursor != nil && *p.cursor == c {
					return nil
				}
				p.cursor = &c
			}
			s.notifyRoom(id)
			return nil
		}
	}
	return ErrMissing
}

// Resolve the complete audience from one current database snapshot. A queued
// event can never revive a departed grant or disclose an earlier selection.
func (p *Presence) Roster(ctx context.Context) (Roster, error) {
	s := p.store
	out := Roster{Peers: []Peer{}}
	rows, err := s.db.QueryContext(ctx, `SELECT d.owner,'owner','',coalesce(n.name,''),d.revision FROM documents d LEFT JOIN doc_names n ON n.doc=d.id AND n.actor=d.owner WHERE d.id=?1 AND d.archived=0 UNION ALL SELECT m.actor,m.role,m.grant_id,coalesce(n.name,''),d.revision FROM members m JOIN documents d ON d.id=m.doc LEFT JOIN doc_names n ON n.doc=m.doc AND n.actor=m.actor WHERE m.doc=?1 AND d.archived=0`, p.doc)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	grants := map[string]Member{}
	var revision int64
	for rows.Next() {
		var actor, name string
		var m Member
		if err := rows.Scan(&actor, &m.Role, &m.Grant, &name, &revision); err != nil {
			return out, err
		}
		m.Person = person(p.doc, actor, name, m.Role == "owner")
		grants[actor] = m
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	self, ok := grants[p.actor]
	if !ok || self.Grant != p.grant {
		return out, ErrMissing
	}
	out.Self = self.Person
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.rooms[p.doc][p]; !ok {
		return out, ErrMissing
	}
	now := time.Now()
	p.expires = now.Add(35 * time.Second)
	for other := range s.rooms[p.doc] {
		m, ok := grants[other.actor]
		if !ok || other.grant != m.Grant || other == p || now.After(other.expires) {
			continue
		}
		peer := Peer{Person: m.Person, Role: m.Role, Session: other.session}
		if other.cursor != nil && other.cursor.Revision == revision {
			peer.Cursor = other.cursor
		}
		out.Peers = append(out.Peers, peer)
	}
	sort.Slice(out.Peers, func(i, j int) bool { return out.Peers[i].Session < out.Peers[j].Session })
	return out, nil
}
