package automation

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"strings"
)

const recordTable = `CREATE TABLE run_records(run_id TEXT NOT NULL REFERENCES runs(id), kind TEXT NOT NULL, position INTEGER NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)), PRIMARY KEY(run_id,kind,position)) WITHOUT ROWID`
const queueIndex = `CREATE INDEX runs_entry ON runs(workflow_id,json_extract(body,'$.entry'),json_extract(body,'$.queue_order')) WHERE ` + activeRunPredicate

type recordKey struct {
	kind     string
	position int
}
type records map[recordKey]string

// Store only the parts that differ from the frozen publication. Step wiring is
// retained verbatim because older attempts can have different physical IDs.
type instance struct {
	ID, Origin, ItemsFrom, ConditionSource, ItemID string
	Groups, DependsOn                              []string
	Branches                                       map[string]string
	Iteration                                      int
	ItemRef                                        int
}

func splitRun(r Run) (string, records) {
	parts := records{}
	add := func(k string, i int, v any) { parts[recordKey{k, i}] = jsonText(v) }
	if len(r.Input) > 0 {
		add("input", 0, r.Input)
	}
	items := map[*Item]int{}
	dynamic := map[string]int{}
	for i, n := range r.Execution {
		if len(n.Groups) == 0 {
			continue
		}
		x := instance{ID: n.ID, Origin: n.Origin, Groups: n.Groups, DependsOn: n.DependsOn, Branches: n.Branches, Iteration: n.Iteration, ItemsFrom: n.ItemsFrom}
		if n.Condition != nil {
			x.ConditionSource = n.Condition.NodeID
		}
		if a := n.AssignedItem; a != nil {
			x.ItemID = a.ID
			if ref, ok := items[a]; ok {
				x.ItemRef = ref
			} else {
				// A static item already lives in the publication. Dynamic material has
				// one shared record, including when a legacy snapshot repeated its bytes.
				static := false
				for _, g := range n.Groups {
					if parent, ok := r.Node(g); ok {
						for _, v := range parent.Items {
							if v.ID == a.ID && v.Label == a.Label && bytes.Equal(v.Data, a.Data) {
								static = true
								break
							}
						}
					}
				}
				if !static {
					raw := jsonText(a)
					ref := dynamic[raw]
					if ref == 0 {
						ref = len(dynamic) + 1
						dynamic[raw] = ref
						parts[recordKey{"item", ref}] = raw
					}
					x.ItemRef = ref
				}
				items[a] = x.ItemRef
			}
		}
		add("step", i, x)
	}
	results := map[string]json.RawMessage{}
	for i, a := range r.Attempts {
		add("attempt", i, a)
		results[a.ID] = a.Result
	}
	for i, c := range r.Contributions {
		if c.Kind == "result" && len(c.Data) > 0 && string(c.Data) == string(results[c.AttemptID]) {
			c.Data = nil
		}
		add("evidence", i, c)
	}
	for i, a := range r.Artifacts {
		add("artifact", i, a)
	}
	for i, q := range r.Retries {
		add("retry", i, q)
	}
	return runHeader(r), parts
}
func runHeader(r Run) string {
	r.Definition = Definition{Title: r.Definition.Title}
	r.Input = nil
	r.Execution = nil
	r.Attempts = nil
	r.Artifacts = nil
	r.Retries = nil
	r.Contributions = nil
	return jsonText(r)
}
func writeRecords(ctx context.Context, tx *sql.Tx, id string, old, next records) error {
	for k, raw := range next {
		if old[k] == raw {
			continue
		}
		if raw == "" {
			return ErrInvalid
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO run_records VALUES(?,?,?,?) ON CONFLICT(run_id,kind,position) DO UPDATE SET body=excluded.body`, id, k.kind, k.position, raw); err != nil {
			return err
		}
	}
	for k := range old {
		if _, present := next[k]; !present {
			if _, err := tx.ExecContext(ctx, `DELETE FROM run_records WHERE run_id=? AND kind=? AND position=?`, id, k.kind, k.position); err != nil {
				return err
			}
		}
	}
	return nil
}
func restoreSteps(r *Run, steps []instance, items map[int]*Item) error {
	if r.Definition.Format != FlowFormat {
		if len(steps) > 0 {
			return ErrInvalid
		}
		return nil
	}
	r.Execution = append([]Node{}, r.Definition.Nodes...)
	byID := map[string]Node{}
	for _, n := range r.Execution {
		byID[n.ID] = n
	}
	for _, x := range steps {
		if len(x.Groups) == 0 {
			return ErrInvalid
		}
		parent, ok := byID[x.Groups[len(x.Groups)-1]]
		if !ok {
			return ErrInvalid
		}
		var n Node
		for _, child := range parent.Steps {
			if strings.HasSuffix(x.Origin, "/"+child.ID) {
				n = child
				break
			}
		}
		if n.ID == "" {
			return ErrInvalid
		}
		n.ID = x.ID
		n.Origin = x.Origin
		n.Groups = x.Groups
		n.DependsOn = x.DependsOn
		n.Branches = x.Branches
		n.Iteration = x.Iteration
		n.ItemsFrom = x.ItemsFrom
		if n.Condition != nil {
			c := *n.Condition
			c.NodeID = x.ConditionSource
			n.Condition = &c
		}
		if x.ItemID != "" {
			n.AssignedItem = items[x.ItemRef]
			if x.ItemRef == 0 {
				for i := len(x.Groups) - 1; i >= 0 && n.AssignedItem == nil; i-- {
					g := byID[x.Groups[i]]
					for j := range g.Items {
						if g.Items[j].ID == x.ItemID {
							n.AssignedItem = &g.Items[j]
							break
						}
					}
				}
			}
			if n.AssignedItem == nil || n.AssignedItem.ID != x.ItemID {
				return ErrInvalid
			}
		}
		if _, exists := byID[n.ID]; exists {
			return ErrConflict
		}
		byID[n.ID] = n
		r.Execution = append(r.Execution, n)
	}
	return nil
}
func readRun(ctx context.Context, tx *sql.Tx, o Owner, id string, original records) (Run, error) {
	r, err := decodeRow[Run](tx.QueryRowContext(ctx, "SELECT body FROM runs WHERE id=? AND owner_user=? AND owner_env=?", id, o.User, o.Environment))
	if err != nil {
		return r, err
	}
	if !runInScope(r, o) {
		return Run{}, ErrNotFound
	}
	p, err := decodeRow[Published](tx.QueryRowContext(ctx, "SELECT body FROM publications WHERE workflow_id=? AND version=?", r.WorkflowID, r.DefinitionVersion))
	if err != nil {
		return r, err
	}
	if p.Version != r.DefinitionVersion || p.WorkflowID != r.WorkflowID || r.ID != id || p.ProjectID != o.ProjectID || p.ProjectNamespace != o.Namespace {
		return r, ErrInvalid
	}
	r.Definition = p.Definition
	rows, err := tx.QueryContext(ctx, "SELECT kind,position,body FROM run_records WHERE run_id=? ORDER BY kind,position", id)
	if err != nil {
		return r, err
	}
	defer rows.Close()
	r.Attempts = []Attempt{}
	r.Contributions = []Contribution{}
	r.Artifacts = []Artifact{}
	items := map[int]*Item{}
	results := map[string]json.RawMessage{}
	var steps []instance
	positions := map[string]int{"item": 1, "step": len(p.Definition.Nodes)}
	for rows.Next() {
		var kind string
		var pos int
		var raw []byte
		if err = rows.Scan(&kind, &pos, &raw); err != nil {
			return r, err
		}
		if pos != positions[kind] {
			return r, fmt.Errorf("%w: missing %s record", ErrInvalid, kind)
		}
		positions[kind]++
		if original != nil {
			original[recordKey{kind, pos}] = string(raw)
		}
		switch kind {
		case "input":
			if pos != 0 {
				return r, ErrInvalid
			}
			r.Input = raw
		case "item":
			v := new(Item)
			err = json.Unmarshal(raw, v)
			items[pos] = v
		case "attempt":
			var a Attempt
			err = json.Unmarshal(raw, &a)
			if _, exists := results[a.ID]; exists || a.ID == "" {
				return r, ErrInvalid
			}
			results[a.ID] = a.Result
			r.Attempts = append(r.Attempts, a)
		case "evidence":
			var c Contribution
			err = json.Unmarshal(raw, &c)
			if c.Kind == "result" && c.Data == nil {
				data, ok := results[c.AttemptID]
				if !ok {
					return r, ErrInvalid
				}
				c.Data = data
			}
			r.Contributions = append(r.Contributions, c)
		case "artifact":
			var a Artifact
			err = json.Unmarshal(raw, &a)
			r.Artifacts = append(r.Artifacts, a)
		case "retry":
			var q RetryRequest
			err = json.Unmarshal(raw, &q)
			r.Retries = append(r.Retries, q)
		case "step":
			var x instance
			err = json.Unmarshal(raw, &x)
			steps = append(steps, x)
		default:
			return r, ErrInvalid
		}
		if err != nil {
			return r, err
		}
	}
	if err = rows.Err(); err != nil {
		return r, err
	}
	err = restoreSteps(&r, steps, items)
	return r, err
}
func (s *Store) updateRecords(ctx context.Context, r Run, old records, change func(*Run) error) (Run, error) {
	before := runHeader(r)
	if err := change(&r); err != nil {
		return r, err
	}
	r.Unresolved = false
	for _, a := range r.Attempts {
		if a.State == "unknown" {
			r.Unresolved = true
		}
	}
	raw, next := splitRun(r)
	if raw == before && maps.Equal(old, next) {
		return r, nil
	}
	r.Revision++
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return r, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "UPDATE runs SET body=? WHERE id=?", runHeader(r), r.ID); err != nil {
		return r, err
	}
	if err = writeRecords(ctx, tx, r.ID, old, next); err != nil {
		return r, err
	}
	return r, tx.Commit()
}
func migrateRuns(tx *sql.Tx) error {
	var last int64
	ctx := context.Background()
	for {
		var raw, id, workflow string
		var o Owner
		err := tx.QueryRow("SELECT rowid,id,workflow_id,owner_user,owner_env,body FROM runs WHERE rowid>? ORDER BY rowid LIMIT 1", last).Scan(&last, &id, &workflow, &o.User, &o.Environment, &raw)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		var r Run
		if json.Unmarshal([]byte(raw), &r) != nil || r.ID != id || r.WorkflowID != workflow || !o.valid() {
			return ErrInvalid
		}
		if r.Status == "queued" {
			r.QueueOrder = last
		}
		if t := triggerFor(r.Definition, r.Entry); t != nil {
			r.Capacity = t.Capacity
		} else if r.Entry == "" && (r.Source == "schedule" || r.Source == "completion") {
			r.Capacity = 1
		}
		for i := range r.Attempts {
			a := &r.Attempts[i]
			n, found := r.Node(a.NodeID)
			if found && remoteNode(n) && a.FixedInvocation == nil && (a.ThreadID != "" || a.State == "failed" || a.State == "completed") {
				var count int
				if err = tx.QueryRow("SELECT coalesce(json_array_length(body,'$.tools'),0) FROM grants WHERE workflow_id=? AND version=?", workflow, r.DefinitionVersion).Scan(&count); err != nil {
					return err
				}
				a.HistoricalEffectsUnverified = count > 0 || n.Tool != ""
			}
			if a.State == "unknown" {
				r.Unresolved = true
			}
			if a.State == "unknown" && terminal(r.Status) {
				r.Status = "blocked"
			}
		}
		body, parts := splitRun(r)
		if _, err = tx.Exec("UPDATE runs SET body=? WHERE id=?", body, id); err != nil {
			return err
		}
		if err = writeRecords(ctx, tx, id, nil, parts); err != nil {
			return err
		}
		got, err := readRun(ctx, tx, o, id, nil)
		if err != nil {
			return err
		}
		if jsonText(got.Definition) != jsonText(r.Definition) || jsonText(got.Execution) != jsonText(r.Execution) || jsonText(got.Input) != jsonText(r.Input) || !sameRecords(got.Attempts, r.Attempts) || !sameRecords(got.Artifacts, r.Artifacts) || !sameRecords(got.Contributions, r.Contributions) || !sameRecords(got.Retries, r.Retries) {
			return fmt.Errorf("%w: inconsistent run %s", ErrInvalid, id)
		}
	}
}

func sameRecords[T any](a, b []T) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if jsonText(a[i]) != jsonText(b[i]) {
			return false
		}
	}
	return true
}
