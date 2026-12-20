package terminal

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/google/uuid"
)

var (
	errInvalidView  = errors.New("invalid terminal view")
	errViewConflict = errors.New("terminal view changed; reload before saving")
	errViewNotFound = errors.New("terminal view not found")
)

type TerminalView struct {
	Home        string `json:"home,omitempty"`
	ID          string `json:"id"`
	Name        string `json:"name"`
	LayoutJSON  string `json:"layout_json"`
	Revision    uint64 `json:"revision"`
	CreatedAtMs int64  `json:"created_at_ms"`
	UpdatedAtMs int64  `json:"updated_at_ms"`
}

// Project panels have always persisted this exact home, including empty layouts.
// Ordinary Workbench widget names containing "project" remain Environment-owned.
func viewProjectID(home string) string {
	id, ok := strings.CutPrefix(home, "widget:project-")
	if ok && len(id) == 36 && uuid.Validate(id) == nil {
		return id
	}
	return ""
}

type TerminalViewSnapshot struct {
	ProjectID string         `json:"project_id,omitempty"`
	Revision  uint64         `json:"revision"`
	Views     []TerminalView `json:"views"`
}

func (s TerminalViewSnapshot) forProject(id string) TerminalViewSnapshot {
	views := make([]TerminalView, 0)
	for _, view := range s.Views {
		if viewProjectID(view.Home) == id {
			views = append(views, view)
		}
	}
	return TerminalViewSnapshot{ProjectID: id, Revision: s.Revision, Views: views}
}

const terminalViewLimit = 64

type viewCatalog struct {
	path     string
	mu       sync.Mutex
	db       *sql.DB
	revision uint64
	views    map[string]TerminalView
}

func newMemoryViewCatalog() *viewCatalog {
	return &viewCatalog{revision: 1, views: make(map[string]TerminalView)}
}

// Validate the serialized published SplitWorkspace contract; placement mechanics remain upstream.
func validateView(view TerminalView) error {
	if view.Home != "" && view.Home != "activity" {
		widget, ok := strings.CutPrefix(view.Home, "widget:")
		if !ok || widget == "" || strings.TrimSpace(widget) != widget || len(widget) > 128 {
			return errInvalidView
		}
	}
	if strings.TrimSpace(view.ID) != view.ID || view.ID == "" || len(view.ID) > 128 || strings.TrimSpace(view.Name) != view.Name || view.Name == "" || utf8.RuneCountInString(view.Name) > 64 || len(view.LayoutJSON) > 65536 {
		return errInvalidView
	}
	seen := map[string]bool{}
	panes := 0
	shells := make(map[string]bool)
	companions := make(map[string]bool)
	var visit func(json.RawMessage, int) error
	visit = func(raw json.RawMessage, depth int) error {
		if depth > 16 {
			return errInvalidView
		}
		var node struct {
			RediFor json.RawMessage `json:"redi_for"`
			Empty   json.RawMessage `json:"empty"`
			Type    string          `json:"type"`
			ID      string          `json:"id"`
			Axis    string          `json:"axis"`
			Ratio   *float64        `json:"ratio"`
			First   json.RawMessage `json:"first"`
			Second  json.RawMessage `json:"second"`
		}
		decoder := json.NewDecoder(strings.NewReader(string(raw)))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&node) != nil || decoder.Decode(new(any)) != io.EOF || node.ID == "" || len(node.ID) > 128 || seen[node.ID] {
			return errInvalidView
		}
		seen[node.ID] = true
		switch node.Type {
		case "pane":
			panes++
			if (strings.HasPrefix(node.ID, "redi:") && node.RediFor == nil) || (len(node.Empty) > 0 && string(node.Empty) != "true") || panes > 32 || node.Axis != "" || node.Ratio != nil || node.First != nil || node.Second != nil {
				return errInvalidView
			}
			// Layout links contain no conversation identity or authority.
			if node.RediFor != nil {
				var source string
				if node.Empty != nil || json.Unmarshal(node.RediFor, &source) != nil || source == "" || node.ID != "redi:"+source || companions[source] {
					return errInvalidView
				}
				companions[source] = true
			} else if node.Empty == nil {
				shells[node.ID] = true
			}
		case "split":
			if node.RediFor != nil || len(node.Empty) > 0 || (node.Axis != "x" && node.Axis != "y") || node.Ratio == nil || *node.Ratio <= 0 || *node.Ratio >= 1 {
				return errInvalidView
			}
			if err := visit(node.First, depth+1); err != nil {
				return err
			}
			return visit(node.Second, depth+1)
		default:
			return errInvalidView
		}
		return nil
	}
	if err := visit(json.RawMessage(view.LayoutJSON), 0); err != nil {
		return err
	}
	for source := range companions {
		if !shells[source] {
			return errInvalidView
		}
	}
	return nil
}

func viewCatalogSchemaSpec() sqliteutil.Spec {
	initialize := func(tx *sql.Tx) error {
		_, err := tx.Exec(`
 CREATE TABLE terminal_view_catalog (singleton_id INTEGER PRIMARY KEY CHECK(singleton_id=1), revision INTEGER NOT NULL CHECK(revision>=1));
 INSERT INTO terminal_view_catalog VALUES(1,1);
 CREATE TABLE terminal_views (id TEXT PRIMARY KEY, name TEXT NOT NULL, layout_json TEXT NOT NULL, revision INTEGER NOT NULL, created_at_ms INTEGER NOT NULL, updated_at_ms INTEGER NOT NULL);
 `)
		return err
	}
	verify := func(tx *sql.Tx, scoped bool) error {
		tables, err := sqliteutil.ListUserTablesTx(tx)
		if err != nil {
			return err
		}
		if !slices.Equal(tables, []string{"terminal_view_catalog", "terminal_views"}) {
			return fmt.Errorf("terminal view table set mismatch: %v", tables)
		}
		for table, expected := range map[string][]string{"terminal_view_catalog": {"singleton_id", "revision"}, "terminal_views": {"id", "name", "layout_json", "revision", "created_at_ms", "updated_at_ms"}} {
			if scoped && table == "terminal_views" {
				expected = append(expected, "home")
			}
			cols, err := sqliteutil.TableColumnNamesTx(tx, table)
			if err != nil {
				return err
			}
			if !slices.Equal(cols, expected) {
				return fmt.Errorf("terminal view column mismatch: %s", table)
			}
		}
		indexes, err := sqliteutil.ListUserIndexesTx(tx)
		if err != nil {
			return err
		}
		if len(indexes) != 0 {
			return fmt.Errorf("terminal view index mismatch: %v", indexes)
		}
		var count int
		var revision uint64
		if err := tx.QueryRow("SELECT COUNT(*),COALESCE(MAX(revision),0) FROM terminal_view_catalog WHERE singleton_id=1").Scan(&count, &revision); err != nil {
			return err
		}
		if count != 1 || revision < 1 {
			return errors.New("invalid terminal view revision")
		}
		homeColumn := "''"
		if scoped {
			homeColumn = "home"
		}
		rows, err := tx.Query("SELECT id,name,layout_json,revision,created_at_ms,updated_at_ms," + homeColumn + " FROM terminal_views")
		if err != nil {
			return err
		}
		defer rows.Close()
		counts := make(map[string]int)
		for rows.Next() {
			var v TerminalView
			if err := rows.Scan(&v.ID, &v.Name, &v.LayoutJSON, &v.Revision, &v.CreatedAtMs, &v.UpdatedAtMs, &v.Home); err != nil {
				return err
			}
			scope := viewProjectID(v.Home)
			counts[scope]++
			if counts[scope] > terminalViewLimit || v.Revision < 1 || v.Revision > revision || v.CreatedAtMs < 1 || v.UpdatedAtMs < v.CreatedAtMs {
				return errInvalidView
			}
			if err := validateView(v); err != nil {
				return err
			}
		}
		return rows.Err()
	}
	upgrade := func(tx *sql.Tx) error {
		if err := verify(tx, false); err != nil {
			return err
		}
		_, err := tx.Exec("ALTER TABLE terminal_views ADD COLUMN home TEXT NOT NULL DEFAULT ''")
		return err
	}
	return sqliteutil.Spec{Kind: "terminal_view_catalog", CurrentVersion: 4, Pragmas: []string{"PRAGMA journal_mode=WAL;", "PRAGMA busy_timeout=3000;"},
		Initialize: func(tx *sql.Tx) error {
			if err := initialize(tx); err != nil {
				return err
			}
			return upgrade(tx)
		},
		Migrations: []sqliteutil.Migration{{FromVersion: 0, ToVersion: 1, Apply: initialize}, {FromVersion: 1, ToVersion: 2, Apply: func(tx *sql.Tx) error {
			if err := verify(tx, false); err != nil {
				return err
			}
			return migrateViewOwnership(tx)
		}}, {FromVersion: 2, ToVersion: 3, Apply: func(tx *sql.Tx) error { return verify(tx, false) }}, {FromVersion: 3, ToVersion: 4, Apply: upgrade}},
		Verify: func(tx *sql.Tx) error {
			if err := verify(tx, true); err != nil {
				return err
			}
			views, err := readViewsTx(tx)
			if err != nil {
				return err
			}
			return validateViewOwnership(views)
		},
	}
}
func openViewCatalog(path string) (*viewCatalog, error) {
	db, err := sqliteutil.Open(path, viewCatalogSchemaSpec())
	if err != nil {
		return nil, err
	}
	c := newMemoryViewCatalog()
	c.path = path
	c.db = db
	if err = db.QueryRow("SELECT revision FROM terminal_view_catalog WHERE singleton_id=1").Scan(&c.revision); err != nil {
		db.Close()
		return nil, err
	}
	rows, err := db.Query("SELECT id,name,layout_json,revision,created_at_ms,updated_at_ms,home FROM terminal_views")
	if err != nil {
		db.Close()
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var v TerminalView
		if err = rows.Scan(&v.ID, &v.Name, &v.LayoutJSON, &v.Revision, &v.CreatedAtMs, &v.UpdatedAtMs, &v.Home); err != nil {
			db.Close()
			return nil, err
		}
		c.views[v.ID] = v
	}
	if err = rows.Err(); err != nil {
		db.Close()
		return nil, err
	}
	return c, nil
}
func (c *viewCatalog) Close() error {
	if c == nil || c.db == nil {
		return nil
	}
	return c.db.Close()
}
func (c *viewCatalog) Snapshot() TerminalViewSnapshot {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.snapshotLocked()
}
func (c *viewCatalog) snapshotLocked() TerminalViewSnapshot {
	views := make([]TerminalView, 0, len(c.views))
	for _, v := range c.views {
		views = append(views, v)
	}
	sort.Slice(views, func(i, j int) bool {
		if views[i].CreatedAtMs != views[j].CreatedAtMs {
			return views[i].CreatedAtMs < views[j].CreatedAtMs
		}
		return views[i].ID < views[j].ID
	})
	return TerminalViewSnapshot{Revision: c.revision, Views: views}
}

type terminalViewChange struct {
	Home         string `json:"home,omitempty"`
	ID           string `json:"id"`
	Name         string `json:"name,omitempty"`
	LayoutJSON   string `json:"layout_json,omitempty"`
	BaseRevision uint64 `json:"base_revision"`
	Delete       bool   `json:"delete,omitempty"`
}

// Apply all affected views atomically, including membership transfers. A stale
// source revision or a conflicting owner rejects the entire operation.
func (c *viewCatalog) Update(changes []terminalViewChange) (TerminalViewSnapshot, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.updateLocked(changes, nil)
}
func (c *viewCatalog) updateLocked(changes []terminalViewChange, canPlace func(string) bool) (TerminalViewSnapshot, error) {
	if len(changes) == 0 {
		return TerminalViewSnapshot{}, errInvalidView
	}
	next := make(map[string]TerminalView, len(c.views))
	for id, view := range c.views {
		next[id] = view
	}
	seen := map[string]bool{}
	now := time.Now().UnixMilli()
	for _, change := range changes {
		if change.ID == "" || seen[change.ID] {
			return TerminalViewSnapshot{}, errInvalidView
		}
		seen[change.ID] = true
		previous, exists := c.views[change.ID]
		if (exists && previous.Revision != change.BaseRevision) || (!exists && change.BaseRevision != 0) {
			return TerminalViewSnapshot{}, errViewConflict
		}
		if change.Delete {
			if !exists {
				return TerminalViewSnapshot{}, errViewNotFound
			}
			delete(next, change.ID)
			continue
		}
		view := TerminalView{ID: change.ID, Name: change.Name, LayoutJSON: change.LayoutJSON, Revision: c.revision + 1, CreatedAtMs: now, UpdatedAtMs: now}
		if exists {
			view.CreatedAtMs = previous.CreatedAtMs
			view.Home = previous.Home
			if change.Home != "" && change.Home != view.Home {
				return TerminalViewSnapshot{}, errViewConflict
			}
		} else {
			view.Home = change.Home
		}
		if err := validateView(view); err != nil {
			return TerminalViewSnapshot{}, err
		}
		if canPlace != nil {
			for _, sessionID := range viewSessionIDs(view.LayoutJSON) {
				if !canPlace(sessionID) {
					return TerminalViewSnapshot{}, errViewConflict
				}
			}
		}
		next[view.ID] = view
	}
	counts := make(map[string]int)
	for _, view := range next {
		scope := viewProjectID(view.Home)
		counts[scope]++
		if counts[scope] > terminalViewLimit {
			return TerminalViewSnapshot{}, errInvalidView
		}
	}
	if err := validateViewOwnership(next); err != nil {
		return TerminalViewSnapshot{}, err
	}
	if c.db != nil {
		tx, err := c.db.Begin()
		if err != nil {
			return TerminalViewSnapshot{}, err
		}
		defer tx.Rollback()
		if err = c.advanceRevisionTx(tx); err != nil {
			return TerminalViewSnapshot{}, err
		}
		for _, change := range changes {
			if change.Delete {
				_, err = tx.Exec("DELETE FROM terminal_views WHERE id=?", change.ID)
			} else {
				err = writeViewTx(tx, next[change.ID])
			}
			if err != nil {
				return TerminalViewSnapshot{}, err
			}
		}
		if err = tx.Commit(); err != nil {
			return TerminalViewSnapshot{}, err
		}
	}
	c.revision++
	c.views = next
	return c.snapshotLocked(), nil
}
func (c *viewCatalog) Put(view TerminalView, base uint64) (TerminalView, error) {
	snapshot, err := c.Update([]terminalViewChange{{ID: view.ID, Name: view.Name, LayoutJSON: view.LayoutJSON, Home: view.Home, BaseRevision: base}})
	if err != nil {
		return TerminalView{}, err
	}
	for _, v := range snapshot.Views {
		if v.ID == view.ID {
			return v, nil
		}
	}
	return TerminalView{}, errViewNotFound
}
func (c *viewCatalog) Delete(id string, base uint64) error {
	_, err := c.Update([]terminalViewChange{{ID: id, BaseRevision: base, Delete: true}})
	return err
}
func writeViewTx(tx *sql.Tx, view TerminalView) error {
	_, err := tx.Exec("INSERT INTO terminal_views(id,name,layout_json,revision,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,layout_json=excluded.layout_json,revision=excluded.revision,updated_at_ms=excluded.updated_at_ms", view.ID, view.Name, view.LayoutJSON, view.Revision, view.CreatedAtMs, view.UpdatedAtMs)
	if err == nil && view.Home != "" {
		_, err = tx.Exec("UPDATE terminal_views SET home=? WHERE id=?", view.Home, view.ID)
	}
	return err
}

// Fail closed if another process changed the persisted catalog after startup.
func (c *viewCatalog) advanceRevisionTx(tx *sql.Tx) error {
	result, err := tx.Exec("UPDATE terminal_view_catalog SET revision=? WHERE singleton_id=1 AND revision=?", c.revision+1, c.revision)
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if count != 1 {
		return errViewConflict
	}
	return nil
}
