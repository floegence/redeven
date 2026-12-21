package documents

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

func migrateKnowledge(tx *sql.Tx) error {
	if err := verifySchema(tx, 3); err != nil {
		return err
	}
	if err := createTables(tx, 4); err != nil {
		return err
	}
	// Keyset pagination keeps backfill memory independent of library size.
	last := ""
	for {
		var id, title, body string
		var revision int64
		err := tx.QueryRow(`SELECT d.id,d.revision,v.title,v.markdown FROM documents d JOIN versions v ON (v.doc,v.revision)=(d.id,d.revision) WHERE d.id>? ORDER BY d.id LIMIT 1`, last).Scan(&id, &revision, &title, &body)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := indexHead(context.Background(), tx, id, revision, title, body); err != nil {
			return err
		}
		last = id
	}
}

func verifyKnowledge(tx *sql.Tx) error {
	var invalid bool
	err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM documents d LEFT JOIN search_heads h ON h.doc=d.id WHERE d.revision IS NOT h.revision)
 OR EXISTS(SELECT 1 FROM joint_sessions j WHERE (SELECT count(*) FROM joint_sources s WHERE s.session=j.id) NOT BETWEEN 2 AND 5 OR NOT EXISTS(SELECT 1 FROM joint_sources s WHERE s.session=j.id AND s.position=0 AND s.doc=j.root))
 OR EXISTS(SELECT 1 FROM joint_sessions j JOIN joint_sources s ON s.session=j.id JOIN documents d ON d.id=s.doc LEFT JOIN members m ON m.doc=d.id AND m.actor=j.actor WHERE d.archived=1 OR d.revision!=s.revision OR (j.actor!=d.owner AND (m.actor IS NULL OR ((s.position=0 OR s.draft IS NOT NULL) AND m.editable=0))))`).Scan(&invalid)
	if err != nil {
		return err
	}
	if invalid {
		return errors.New("inconsistent document references")
	}
	return nil
}

var markdownParser = goldmark.New(goldmark.WithExtensions(extension.GFM)).Parser()

// Derive text and edges from the same parse. Link destinations, raw HTML,
// inline image data and code that resembles a link cannot create edges.
func indexHead(ctx context.Context, tx *sql.Tx, id string, revision int64, title, body string) error {
	return indexHeadBy(ctx, tx, id, revision, title, body, "")
}
func indexHeadBy(ctx context.Context, tx *sql.Tx, id string, revision int64, title, body, actor string) error {
	mentions := map[string]bool{}
	source := []byte(body)
	root := markdownParser.Parse(text.NewReader(source))
	targets := map[string]bool{}
	var plain strings.Builder
	err := ast.Walk(root, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering {
			return ast.WalkContinue, nil
		}
		if n.Type() == ast.TypeBlock {
			plain.WriteByte(' ')
		}
		switch node := n.(type) {
		case *ast.Link:
			if target, ok := strings.CutPrefix(string(node.Destination), "#member/"); ok && len(target) == 20 {
				mentions[target] = true
			}
			if target, ok := strings.CutPrefix(string(node.Destination), "#docs/"); ok && target != id {
				target = strings.TrimSuffix(target, "/dashboard")
				if base, suffix, found := strings.Cut(target, "/sheet/"); found && validSheetLink(suffix) {
					target = base
				}
				if target == id {
					return ast.WalkContinue, nil
				}
				if u, e := uuid.Parse(target); e == nil && u.Version() == 4 && u.String() == target {
					targets[target] = true
				}
			}
		case *ast.Image:
			plain.WriteByte(' ')
			return ast.WalkSkipChildren, nil
		case *ast.Text:
			value := node.Segment.Value(source)
			if !node.IsRaw() {
				value = util.ResolveEntityNames(util.ResolveNumericReferences(util.UnescapePunctuations(value)))
			}
			plain.Write(value)
			if node.SoftLineBreak() || node.HardLineBreak() {
				plain.WriteByte(' ')
			}
		case *ast.String:
			plain.Write(node.Value)
		case *ast.AutoLink:
			plain.Write(node.Label(source))
		case *ast.CodeBlock, *ast.FencedCodeBlock:
			plain.Write(n.Lines().Value(source))
		}
		return ast.WalkContinue, nil
	})
	if err != nil {
		return err
	}
	if actor != "" {
		if err := syncMentions(ctx, tx, id, actor, mentions); err != nil {
			return err
		}
	}
	value := strings.Join(strings.Fields(plain.String()), " ")
	if _, err := tx.ExecContext(ctx, `INSERT INTO search_heads VALUES(?,?,?,?,?) ON CONFLICT(doc) DO UPDATE SET revision=excluded.revision,title=excluded.title,body=excluded.body,folded=excluded.folded`, id, revision, strings.ToLower(title), value, strings.ToLower(value)); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM doc_links WHERE source=?", id); err != nil {
		return err
	}
	for target := range targets {
		if _, err := tx.ExecContext(ctx, "INSERT INTO doc_links VALUES(?,?)", id, target); err != nil {
			return err
		}
	}
	return nil
}

type SearchQuery struct {
	Kind   string `json:"kind,omitempty"`
	Query  string `json:"query"`
	Filter string `json:"filter"`
	Offset int    `json:"offset"`
}
type Hit struct {
	Summary
	Snippet string `json:"snippet,omitempty"`
}
type Results struct {
	Items []Hit `json:"items"`
	More  bool  `json:"more"`
}

// Literal matching also works for single characters, CJK and punctuation.
// instr and substr count code points. Lowercasing preserves this alignment.
func (s *Store) Search(ctx context.Context, o Owner, q SearchQuery, limit int) (Results, error) {
	out := Results{Items: []Hit{}}
	term := strings.ToLower(strings.TrimSpace(q.Query))
	if key(o) == "" || limit < 1 || limit > 50 || q.Offset < 0 || utf8.RuneCountInString(term) > 160 || strings.ContainsRune(term, 0) {
		return out, ErrInvalid
	}
	archived := q.Filter == "archived"
	filter := ""
	order := "v.updated DESC,d.id"
	args := []any{key(o), term, archived, limit + 1, q.Offset}
	switch q.Filter {
	case "", "all", "archived":
	case "sheetBoards":
		filter = " AND " + hasDashboard
	case "sheetView":
		filter = " AND " + hasWorkbook
	case "shared":
		filter = " AND d.owner!=?1"
	case "recent":
		filter = " AND l.visited>0"
		order = "l.visited DESC,d.id"
	case "favorites":
		filter = " AND l.favorite=1"
	default:
		filter = " AND l.folder=?6"
		if strings.HasPrefix(q.Filter, "s:") {
			filter = " AND team.space=substr(?6,3)"
		} else if strings.HasPrefix(q.Filter, "f:") {
			filter = " AND team.folder=substr(?6,3)"
		}
		args = append(args, q.Filter)
	}
	// Apply the file type inside the selected location before pagination.
	switch q.Kind {
	case "":
	case "dashboard":
		filter += " AND " + hasDashboard
	case "workbook":
		filter += " AND " + hasWorkbook
	case "document":
		filter += " AND NOT " + hasWorkbook + " AND NOT " + hasDashboard
	default:
		return out, ErrInvalid
	}
	// Join the current projection only. Never fetch full bodies for a result page.
	rows, err := s.db.QueryContext(ctx, "SELECT "+fields+`,CASE WHEN ?2!='' AND instr(h.folded,?2)>0 THEN substr(h.body,max(1,instr(h.folded,?2)-24),length(?2)+72) ELSE '' END`+documentJoins+` JOIN search_heads h ON h.doc=d.id AND h.revision=v.revision`+membership+` AND v.revision=d.revision AND d.archived=?3 AND (?2='' OR instr(h.title,?2)>0 OR instr(h.folded,?2)>0)`+filter+` ORDER BY (instr(h.title,?2)>0) DESC,`+order+` LIMIT ?4 OFFSET ?5`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		if len(out.Items) == limit {
			out.More = true
			break
		}
		var h Hit
		if err := rows.Scan(append(h.fields(), &h.Snippet)...); err != nil {
			return Results{}, err
		}
		out.Items = append(out.Items, h)
	}
	return out, rows.Err()
}

type Connections struct {
	Outgoing []Summary `json:"outgoing"`
	Incoming []Summary `json:"incoming"`
}

func (s *Store) Connections(ctx context.Context, o Owner, id string) (Connections, error) {
	out := Connections{Outgoing: []Summary{}, Incoming: []Summary{}}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	root, err := read(ctx, tx, key(o), id, 0)
	if err != nil {
		return out, err
	}
	if root.Archived {
		return out, ErrMissing
	}
	for i, edge := range []string{"SELECT target FROM doc_links WHERE source=?2", "SELECT source FROM doc_links WHERE target=?2"} {
		rows, err := tx.QueryContext(ctx, "SELECT "+fields+visible+" AND d.archived=0 AND v.revision=d.revision AND d.id IN ("+edge+") ORDER BY v.updated DESC,d.id", key(o), id)
		if err != nil {
			return out, err
		}
		for rows.Next() {
			var v Summary
			if err := rows.Scan(v.fields()...); err != nil {
				rows.Close()
				return out, err
			}
			if i == 0 {
				out.Outgoing = append(out.Outgoing, v)
			} else {
				out.Incoming = append(out.Incoming, v)
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return out, err
		}
	}
	return out, tx.Commit()
}
