package documents

import (
	"context"
	"database/sql"
	"encoding/json"
)

// Origin is supplied by the admitted execution, never by model arguments.
type Origin struct{ Thread, Run string }
type Link struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	ProposalID string `json:"proposal_id,omitempty"`
}

func linkChat(ctx context.Context, tx *sql.Tx, actor, id, proposal string, origin Origin) error {
	if origin.Thread == "" || origin.Run == "" {
		return ErrInvalid
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO chat_links(actor,thread,run,doc,proposal) VALUES(?,?,?,?,?)
 ON CONFLICT(actor,thread,run,doc) DO UPDATE SET proposal=excluded.proposal WHERE excluded.proposal!=''`, actor, origin.Thread, origin.Run, id, proposal)
	return err
}

// Links hydrates one bounded conversation page in one query. A resolved or
// superseded review leads only to the document, never to a different review.
func (s *Store) Links(ctx context.Context, o Owner, thread string, runs []string) (map[string][]Link, error) {
	if len(runs) == 0 {
		return nil, nil
	}
	actor := key(o)
	if actor == "" || thread == "" {
		return nil, ErrInvalid
	}
	encoded, _ := json.Marshal(runs)
	rows, err := s.db.QueryContext(ctx, `WITH ranked AS (
 SELECT l.run,d.id,substr(v.title,1,100) AS title,coalesce(p.id,'') AS proposal,
 row_number() OVER (PARTITION BY l.run ORDER BY (p.id IS NOT NULL) DESC, l.rowid DESC) AS position
 FROM chat_links l JOIN documents d ON l.doc=d.id JOIN versions v ON v.doc=d.id AND v.revision=d.revision
 LEFT JOIN members m ON m.actor=l.actor AND m.doc=d.id
 LEFT JOIN proposals p ON p.actor=l.actor AND p.doc=d.id AND p.id=l.proposal
 WHERE l.actor=? AND l.thread=? AND l.run IN (SELECT value FROM json_each(?))
 AND (d.owner=l.actor OR (d.archived=0 AND m.since<=d.revision)))
 SELECT run,id,title,proposal FROM ranked WHERE position<=5 ORDER BY run,position`, actor, thread, string(encoded))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string][]Link)
	for rows.Next() {
		var run string
		var link Link
		if err := rows.Scan(&run, &link.ID, &link.Title, &link.ProposalID); err != nil {
			return nil, err
		}
		out[run] = append(out[run], link)
	}
	return out, rows.Err()
}
