package automation

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"time"
)

const maxEditBytes = 8 << 20
const maxEditOperations = 512

// NodePath uses local identities at each nesting level, never array positions.
type EditTarget struct {
	NodePath []string    `json:"node_path"`
	Member   *EditMember `json:"member,omitempty"`
}
type EditMember struct {
	Collection string  `json:"collection"`
	ID         string  `json:"id,omitempty"`
	Value      *string `json:"value,omitempty"`
}
type EditExpectation struct {
	Exists bool            `json:"exists"`
	Value  json.RawMessage `json:"value,omitempty"`
}
type EditDestination struct {
	Target   EditTarget `json:"target"`
	Path     string     `json:"path"`
	BeforeID string     `json:"before_id,omitempty"`
}
type EditOperation struct {
	Op          string           `json:"op"`
	Target      EditTarget       `json:"target"`
	Path        string           `json:"path,omitempty"`
	Value       json.RawMessage  `json:"value,omitempty"`
	OldString   string           `json:"old_string,omitempty"`
	NewString   string           `json:"new_string,omitempty"`
	BeforeID    string           `json:"before_id,omitempty"`
	Expect      *EditExpectation `json:"expect,omitempty"`
	Destination *EditDestination `json:"destination,omitempty"`
}
type EditRequest struct {
	ValidateModels   ModelValidator `json:"-"`
	designerRevision *int64
	restoreVersion   int64
	undoOf           string
	RequestID        string          `json:"request_id"`
	ExpectedRevision int64           `json:"expected_revision"`
	Summary          string          `json:"summary"`
	Operations       []EditOperation `json:"operations"`
}
type UndoEditRequest struct {
	RequestID        string `json:"request_id"`
	ExpectedRevision int64  `json:"expected_revision"`
	EditRequestID    string `json:"edit_request_id"`
}
type DefinitionChange struct {
	Target EditTarget       `json:"target"`
	Path   string           `json:"path"`
	Kind   string           `json:"kind"`
	Before *EditExpectation `json:"before"`
	After  *EditExpectation `json:"after"`
	From   *EditTarget      `json:"from,omitempty"`
}
type EditReceipt struct {
	RestoredVersion int64              `json:"restored_version,omitempty"`
	UndoOf          string             `json:"undo_of,omitempty"`
	RequestID       string             `json:"request_id"`
	WorkflowID      string             `json:"workflow_id"`
	BaseRevision    int64              `json:"base_revision"`
	Revision        int64              `json:"revision"`
	Changed         bool               `json:"changed"`
	Summary         string             `json:"summary"`
	Changes         []DefinitionChange `json:"changes"`
	Validation      []ValidationIssue  `json:"validation"`
	CreatedAt       time.Time          `json:"created_at"`
}
type storedEdit struct {
	Receipt EditReceipt     `json:"receipt"`
	Inverse []EditOperation `json:"inverse"`
}
type EditError struct {
	Operation int        `json:"operation"`
	Target    EditTarget `json:"target"`
	Path      string     `json:"path"`
	Reason    string     `json:"reason"`
}

func (e *EditError) Error() string {
	return fmt.Sprintf("%s: operation %d at %s%s: %s", ErrInvalid, e.Operation, strings.Join(e.Target.NodePath, "/"), e.Path, e.Reason)
}
func (e *EditError) Unwrap() error                { return ErrInvalid }
func (e *EditError) InvalidArgumentsCode() string { return "automation.edit" }
func (e *EditError) InvalidArgumentsMeta() map[string]any {
	return map[string]any{"operation": e.Operation, "target": e.Target, "path": e.Path, "reason": e.Reason}
}

func decodeEditJSON(raw []byte, out any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	dec.DisallowUnknownFields()
	if err := dec.Decode(out); err != nil {
		return err
	}
	if dec.Decode(new(any)) != io.EOF {
		return ErrInvalid
	}
	return nil
}
func jsonValue(v any) any { var out any; _ = decodeEditJSON([]byte(jsonText(v)), &out); return out }
func expectation(v any, exists bool) *EditExpectation {
	e := &EditExpectation{Exists: exists}
	if exists {
		e.Value = json.RawMessage(jsonText(v))
	}
	return e
}
func equalJSON(a, b any) bool { return reflect.DeepEqual(a, b) }

type editLocation struct {
	value  any
	exists bool
	write  func(any, bool) error
}

func memberID(v any) string {
	if obj, ok := v.(map[string]any); ok {
		id, _ := obj["id"].(string)
		return id
	}
	return ""
}
func fieldLocation(parent map[string]any, key string) editLocation {
	value, exists := parent[key]
	return editLocation{value, exists, func(v any, present bool) error {
		if present {
			parent[key] = v
		} else {
			delete(parent, key)
		}
		return nil
	}}
}
func collectionMember(container editLocation, match func(any) bool) (editLocation, error) {
	values, ok := container.value.([]any)
	if !ok {
		return editLocation{}, fmt.Errorf("collection is missing or not an array")
	}
	index := -1
	for i, v := range values {
		if match(v) {
			if index != -1 {
				return editLocation{}, fmt.Errorf("ambiguous identity")
			}
			index = i
		}
	}
	if index < 0 {
		return editLocation{}, fmt.Errorf("member does not exist")
	}
	return editLocation{values[index], true, func(v any, present bool) error {
		if present {
			values[index] = v
		} else {
			values = append(values[:index:index], values[index+1:]...)
		}
		return container.write(values, true)
	}}, nil
}
func locateTarget(root map[string]any, t EditTarget) (editLocation, error) {
	current := editLocation{root, true, func(any, bool) error { return fmt.Errorf("cannot replace the definition root") }}
	for i, id := range t.NodePath {
		if !identityPattern.MatchString(id) {
			return editLocation{}, fmt.Errorf("invalid node identity")
		}
		obj, ok := current.value.(map[string]any)
		if !ok {
			return editLocation{}, fmt.Errorf("invalid parent")
		}
		collection := "steps"
		if i == 0 {
			collection = "nodes"
		}
		var err error
		current, err = collectionMember(fieldLocation(obj, collection), func(v any) bool { return memberID(v) == id })
		if err != nil {
			return current, err
		}
	}
	if t.Member != nil {
		m := t.Member
		obj, ok := current.value.(map[string]any)
		if !ok {
			return editLocation{}, fmt.Errorf("invalid collection owner")
		}
		if (m.Collection == "depends_on" || m.Collection == "attachment_ids") && len(t.NodePath) > 0 && m.Value != nil && m.ID == "" {
			return collectionMember(fieldLocation(obj, m.Collection), func(v any) bool { return v == *m.Value })
		}
		if (m.Collection != "references" && m.Collection != "items" && !(m.Collection == "attachments" && len(t.NodePath) == 0)) || m.Value != nil || !identityPattern.MatchString(m.ID) || m.Collection == "items" && len(t.NodePath) == 0 {
			return editLocation{}, fmt.Errorf("invalid member selector")
		}
		return collectionMember(fieldLocation(obj, m.Collection), func(v any) bool { return memberID(v) == m.ID })
	}
	return current, nil
}
func pointerParts(path string) ([]string, error) {
	if path == "" {
		return nil, nil
	}
	if !strings.HasPrefix(path, "/") {
		return nil, fmt.Errorf("expected JSON Pointer")
	}
	parts := strings.Split(path[1:], "/")
	for i, p := range parts {
		for j := 0; j < len(p); j++ {
			if p[j] == '~' {
				if j+1 == len(p) || (p[j+1] != '0' && p[j+1] != '1') {
					return nil, fmt.Errorf("invalid JSON Pointer escape")
				}
				j++
			}
		}
		parts[i] = strings.ReplaceAll(strings.ReplaceAll(p, "~1", "/"), "~0", "~")
	}
	return parts, nil
}
func locateField(base editLocation, path string) (editLocation, bool, error) {
	parts, err := pointerParts(path)
	if err != nil {
		return base, false, err
	}
	indexed := false
	for _, part := range parts {
		switch parent := base.value.(type) {
		case map[string]any:
			base = fieldLocation(parent, part)
		case []any:
			indexed = true
			index, err := strconv.Atoi(part)
			if err != nil || index < 0 || index >= len(parent) || strconv.Itoa(index) != part {
				return base, indexed, fmt.Errorf("array index does not exist")
			}
			container := base
			base = editLocation{parent[index], true, func(v any, present bool) error {
				if present {
					parent[index] = v
				} else {
					parent = append(parent[:index:index], parent[index+1:]...)
				}
				return container.write(parent, true)
			}}
		default:
			return base, indexed, fmt.Errorf("parent does not exist or is not a container")
		}
	}
	return base, indexed, nil
}
func checkExpectation(loc editLocation, expected *EditExpectation) error {
	if expected == nil {
		return nil
	}
	if loc.exists != expected.Exists {
		return fmt.Errorf("expected field presence changed")
	}
	if expected.Exists {
		var value any
		if len(expected.Value) == 0 || decodeEditJSON(expected.Value, &value) != nil || !equalJSON(value, loc.value) {
			return fmt.Errorf("expected value changed")
		}
	}
	return nil
}
func writableField(t EditTarget, path string) error {
	parts, err := pointerParts(path)
	if err != nil {
		return err
	}
	if t.Member != nil {
		if len(parts) == 0 || parts[0] == "id" || parts[0] == "content" || parts[0] == "digest" {
			return fmt.Errorf("member identity and captured content are not editable")
		}
		return nil
	}
	if len(parts) == 0 {
		return fmt.Errorf("use structural operations for nodes")
	}
	switch parts[0] {
	case "id", "format", "nodes", "steps", "origin", "groups", "assigned_item", "iteration":
		return fmt.Errorf("identity, structure and runtime fields are not assignable")
	}
	if (parts[0] == "references" || parts[0] == "attachments" || parts[0] == "attachment_ids" || parts[0] == "items" || parts[0] == "depends_on") && len(parts) > 1 {
		return fmt.Errorf("use a stable member selector")
	}

	return nil
}
func inverseField(op EditOperation, before, after editLocation) EditOperation {
	inverse := EditOperation{Op: "remove", Target: op.Target, Path: op.Path, Expect: expectation(after.value, after.exists)}
	if before.exists {
		inverse.Op = "set"
		inverse.Value = json.RawMessage(jsonText(before.value))
	}
	return inverse
}
func insertMember(root map[string]any, op EditOperation) ([]EditOperation, error) {
	base, err := locateTarget(root, op.Target)
	if err != nil {
		return nil, err
	}
	if op.Target.Member != nil {
		return nil, fmt.Errorf("insert requires a collection owner")
	}
	collection := strings.TrimPrefix(op.Path, "/")
	if op.Path != "/"+collection || !(collection == "references" || collection == "attachments" && len(op.Target.NodePath) == 0 || collection == "attachment_ids" && len(op.Target.NodePath) > 0 || collection == "items" && len(op.Target.NodePath) > 0 || collection == "depends_on" && len(op.Target.NodePath) > 0 || collection == "nodes" && len(op.Target.NodePath) == 0 || collection == "steps" && len(op.Target.NodePath) > 0) {
		return nil, fmt.Errorf("unsupported structural collection")
	}
	obj := base.value.(map[string]any)
	loc := fieldLocation(obj, collection)
	if err = checkExpectation(loc, op.Expect); err != nil {
		return nil, err
	}
	values, ok := loc.value.([]any)
	if loc.exists && loc.value != nil && !ok {
		return nil, fmt.Errorf("collection is not an array")
	}
	var value any
	if len(op.Value) == 0 || decodeEditJSON(op.Value, &value) != nil {
		return nil, fmt.Errorf("invalid value")
	}
	id := memberID(value)
	if collection == "depends_on" || collection == "attachment_ids" {
		id, _ = value.(string)
	}
	if !identityPattern.MatchString(id) {
		return nil, fmt.Errorf("member requires a stable identity")
	}
	at := len(values)
	found := op.BeforeID == ""
	for i, v := range values {
		key := memberID(v)
		if collection == "depends_on" || collection == "attachment_ids" {
			key, _ = v.(string)
		}
		if key == id {
			return nil, fmt.Errorf("identity already exists")
		}
		if key == op.BeforeID {
			at = i
			found = true
		}
	}
	if !found {
		return nil, fmt.Errorf("insertion anchor does not exist")
	}
	next := append([]any{}, values[:at]...)
	next = append(next, value)
	next = append(next, values[at:]...)
	if err = loc.write(next, true); err != nil {
		return nil, err
	}
	target := op.Target
	switch collection {
	case "nodes", "steps":
		target.NodePath = append(append([]string{}, target.NodePath...), id)
	default:
		target.Member = &EditMember{Collection: collection, ID: id}
		if collection == "depends_on" || collection == "attachment_ids" {
			target.Member.ID = ""
			target.Member.Value = &id
		}
	}
	inverse := []EditOperation{{Op: "remove", Target: target, Expect: expectation(value, true)}}
	if !loc.exists || loc.value == nil {
		inverse = append(inverse, EditOperation{Op: "restore_collection", Target: op.Target, Path: op.Path, Value: json.RawMessage(jsonText(loc.value)), Expect: expectation([]any{}, true), OldString: strconv.FormatBool(loc.exists)})
	}
	return inverse, nil
}
func removeMember(root map[string]any, op EditOperation) ([]EditOperation, error) {
	loc, err := locateTarget(root, op.Target)
	if err != nil {
		return nil, err
	}
	if err = checkExpectation(loc, op.Expect); err != nil {
		return nil, err
	}
	parent := op.Target
	collection := ""
	id := ""
	if op.Target.Member != nil {
		collection = op.Target.Member.Collection
		id = op.Target.Member.ID
		if op.Target.Member.Value != nil {
			id = *op.Target.Member.Value
		}
		parent.Member = nil
	} else if len(op.Target.NodePath) > 0 {
		last := len(parent.NodePath) - 1
		id = parent.NodePath[last]
		parent.NodePath = append([]string{}, parent.NodePath[:last]...)
		collection = "steps"
		if last == 0 {
			collection = "nodes"
		}
	} else {
		return nil, fmt.Errorf("cannot remove definition")
	}
	owner, err := locateTarget(root, parent)
	if err != nil {
		return nil, err
	}
	values := owner.value.(map[string]any)[collection].([]any)
	anchor := ""
	for i, v := range values {
		key := memberID(v)
		if collection == "depends_on" || collection == "attachment_ids" {
			key, _ = v.(string)
		}
		if key == id && i+1 < len(values) {
			anchor = memberID(values[i+1])
			if collection == "depends_on" || collection == "attachment_ids" {
				anchor, _ = values[i+1].(string)
			}
		}
	}
	if err = loc.write(nil, false); err != nil {
		return nil, err
	}
	return []EditOperation{{Op: "insert", Target: parent, Path: "/" + collection, Value: json.RawMessage(jsonText(loc.value)), BeforeID: anchor}}, nil
}
func applyEdit(root map[string]any, op EditOperation, internal bool) ([]EditOperation, error) {
	if !internal {
		if err := validateEditOperation(op); err != nil {
			return nil, err
		}
	}

	if op.Op == "insert" {
		return insertMember(root, op)
	}
	if op.Op == "remove" && op.Path == "" {
		return removeMember(root, op)
	}
	if op.Op == "move" {
		if op.Path != "" || op.Destination == nil {
			return nil, fmt.Errorf("move requires a structural target and destination")
		}
		source, err := locateTarget(root, op.Target)
		if err != nil {
			return nil, err
		}
		if err = checkExpectation(source, op.Expect); err != nil {
			return nil, err
		}
		before, err := removeMember(root, op)
		if err != nil {
			return nil, err
		}
		dest := op.Destination
		after, err := insertMember(root, EditOperation{Op: "insert", Target: dest.Target, Path: dest.Path, BeforeID: dest.BeforeID, Value: json.RawMessage(jsonText(source.value))})
		if err != nil {
			return nil, err
		}
		return append(after, before...), nil
	}
	base, err := locateTarget(root, op.Target)
	if err != nil {
		return nil, err
	}
	if (op.Op == "restore_collection" || op.Op == "restore_field") && internal {
		loc, _, err := locateField(base, op.Path)
		if err != nil {
			return nil, err
		}
		if err = checkExpectation(loc, op.Expect); err != nil {
			return nil, err
		}
		var value any
		_ = decodeEditJSON(op.Value, &value)
		inverse := EditOperation{Op: "restore_field", Target: op.Target, Path: op.Path, Value: json.RawMessage(jsonText(loc.value)), OldString: fmt.Sprint(loc.exists), Expect: expectation(value, op.OldString == "true")}
		return []EditOperation{inverse}, loc.write(value, op.OldString == "true")
	}
	if err = writableField(op.Target, op.Path); err != nil {
		return nil, err
	}
	loc, indexed, err := locateField(base, op.Path)
	if err != nil {
		return nil, err
	}
	if indexed && op.Expect == nil {
		return nil, fmt.Errorf("positional business array edits require an expected value")
	}
	if err = checkExpectation(loc, op.Expect); err != nil {
		return nil, err
	}
	var arrayParent *editLocation
	var arrayBefore any
	parentPath := ""
	if op.Op == "remove" && indexed {
		last := strings.LastIndex(op.Path, "/")
		parentPath = op.Path[:last]
		parent, _, e := locateField(base, parentPath)
		if e != nil {
			return nil, e
		}
		if _, ok := parent.value.([]any); ok {
			arrayParent = &parent
			arrayBefore = jsonValue(parent.value)
		}
	}
	before := editLocation{jsonValue(loc.value), loc.exists, nil}
	var value any
	exists := true
	switch op.Op {
	case "set":
		if len(op.Value) == 0 || decodeEditJSON(op.Value, &value) != nil {
			return nil, fmt.Errorf("invalid value")
		}
	case "remove":
		if !loc.exists {
			return nil, fmt.Errorf("field does not exist")
		}
		exists = false
	case "replace_text":
		text, ok := loc.value.(string)
		if !ok || op.OldString == "" {
			return nil, fmt.Errorf("nonempty old_string and a string field are required")
		}
		matches := strings.Count(text, op.OldString)
		if matches != 1 {
			return nil, fmt.Errorf("old_string must match once; found %d matches", matches)
		}
		value = strings.Replace(text, op.OldString, op.NewString, 1)
	default:
		return nil, fmt.Errorf("unsupported operation")
	}
	if err = loc.write(value, exists); err != nil {
		return nil, err
	}
	if arrayParent != nil {
		after, _, e := locateField(base, parentPath)
		if e != nil {
			return nil, e
		}
		return []EditOperation{{Op: "set", Target: op.Target, Path: parentPath, Value: json.RawMessage(jsonText(arrayBefore)), Expect: expectation(after.value, true)}}, nil
	}
	return []EditOperation{inverseField(op, before, editLocation{value, exists, nil})}, nil
}

// Edit and full Save share validateDraftChange and the same write lock. A receipt
// is committed with the definition, so a lost reply never creates another edit.
func (s *Store) Edit(ctx context.Context, o Owner, id string, req EditRequest) (EditReceipt, error) {
	return s.edit(ctx, o, id, req, false, "")
}

func (s *Store) EditAsDesigner(ctx context.Context, o Owner, id string, req EditRequest, observedRevision int64) (EditReceipt, error) {
	req.designerRevision = &observedRevision
	return s.Edit(ctx, o, id, req)
}
func (s *Store) edit(ctx context.Context, o Owner, id string, req EditRequest, internal bool, fingerprint string) (EditReceipt, error) {
	if !identityPattern.MatchString(req.RequestID) || req.ExpectedRevision < 1 || len(req.Summary) > 2000 || len(req.Operations) == 0 || len(req.Operations) > maxEditOperations || len(jsonText(req)) > maxEditBytes {
		return EditReceipt{}, ErrInvalid
	}
	if fingerprint == "" {
		fingerprint = stableID("", jsonText(req))
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	w, err := s.Get(ctx, o, id)
	if err != nil {
		return EditReceipt{}, err
	}
	var previous, hash string
	err = s.db.QueryRowContext(ctx, "SELECT body,request_hash FROM workflow_edits WHERE workflow_id=? AND request_id=?", id, req.RequestID).Scan(&previous, &hash)
	if err == nil {
		if hash != fingerprint {
			return EditReceipt{}, ErrConflict
		}
		var saved storedEdit
		if json.Unmarshal([]byte(previous), &saved) != nil {
			return EditReceipt{}, ErrInvalid
		}
		return saved.Receipt, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return EditReceipt{}, err
	}
	if w.Archived || w.Revision != req.ExpectedRevision {
		return EditReceipt{}, ErrConflict
	}
	if w.Definition.Format != FlowFormat || w.Plugin != nil {
		return EditReceipt{}, ErrUnauthorized
	}
	if req.designerRevision != nil && *req.designerRevision != req.ExpectedRevision {
		return EditReceipt{}, definitionArgumentError{ErrInvalid, "automation.edit.unobserved_revision", "expected_revision", "Read the current draft with automation_read_definition {} before editing. Use the returned revision as expected_revision; never guess it."}
	}
	root := jsonValue(w.Definition.withNodeArray()).(map[string]any)
	inverse := []EditOperation{}
	for i, op := range req.Operations {
		// Retained undo receipts may contain the retired placement field.
		// Their business edits remain usable without restoring physical roots.
		if internal && len(op.Target.NodePath) == 0 && (op.Path == "/output_directory" || op.Path == "/working_directory") {
			continue
		}
		if len(op.Target.NodePath) == 0 && op.Path == "/working_directory" {
			return EditReceipt{}, ErrInvalid
		}
		undo, e := applyEdit(root, op, internal)
		if e != nil {
			return EditReceipt{}, &EditError{Operation: i, Target: op.Target, Path: op.Path, Reason: e.Error()}
		}
		inverse = append(undo, inverse...)
	}
	var definition Definition
	if err = decodeEditJSON([]byte(jsonText(root)), &definition); err != nil {
		return EditReceipt{}, fmt.Errorf("%w: %s", ErrInvalid, err)
	}
	preserveUnchangedJSON(w.Definition, &definition)
	if req.designerRevision != nil {
		// Linking an existing selection is fine. Only the user can bind a new
		// local source or change its capture mode through the canvas.
		type source struct{ kind, path, mode string }
		owned := map[source]bool{}
		for _, refs := range definitionReferences(w.Definition) {
			for _, r := range refs {
				owned[source{r.Kind, r.Value, r.Mode}] = true
			}
		}
		for _, refs := range definitionReferences(definition) {
			for _, r := range refs {
				if (r.Kind == "file" || r.Kind == "directory") && !owned[source{r.Kind, r.Value, r.Mode}] {
					return EditReceipt{}, fmt.Errorf("add the local input in workflow settings first: %w", ErrUnauthorized)
				}
			}
		}
	}
	if err = validateDraftChange(w, definition); err != nil {
		return EditReceipt{}, err
	}
	changes := DiffDefinitions(w.Definition, definition)
	changes = describeMoves(changes, req.Operations, w.Definition, definition)
	receipt := EditReceipt{RestoredVersion: req.restoreVersion, UndoOf: req.undoOf, RequestID: req.RequestID, WorkflowID: id, BaseRevision: w.Revision, Revision: w.Revision, Changed: len(changes) > 0, Summary: req.Summary, Changes: changes, Validation: definition.Validate(), CreatedAt: time.Now().UTC()}
	if req.ValidateModels != nil {
		receipt.Validation = append(receipt.Validation, req.ValidateModels(definition)...)
	}
	if receipt.Changed {
		w.Definition = definition.withNodeArray()
		w.Revision++
		w.UpdatedAt = receipt.CreatedAt
		receipt.Revision = w.Revision
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return receipt, err
	}
	defer func() { _ = tx.Rollback() }()
	if receipt.Changed {
		if _, err = tx.ExecContext(ctx, "UPDATE workflows SET body=? WHERE id=?", encodeWorkflow(w), id); err != nil {
			return receipt, err
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO workflow_edits(workflow_id,request_id,request_hash,body) VALUES(?,?,?,?)", id, req.RequestID, fingerprint, jsonText(storedEdit{Receipt: receipt, Inverse: inverse}))
	if err != nil {
		return receipt, err
	}
	return receipt, tx.Commit()
}
func validateDraftChange(w Workflow, d Definition) error {
	if err := d.checkDraft(); err != nil {
		return err
	}
	if w.Plugin != nil {
		allowed := w.Definition
		allowed.Model = d.Model
		allowed.WorkingDirectory = d.WorkingDirectory
		if jsonText(allowed) != jsonText(d) {
			return ErrUnauthorized
		}
	}
	return nil
}
func (s *Store) EditReceipt(ctx context.Context, o Owner, id, requestID string) (EditReceipt, error) {
	if _, err := s.Get(ctx, o, id); err != nil {
		return EditReceipt{}, err
	}
	record, err := decodeRow[storedEdit](s.db.QueryRowContext(ctx, "SELECT body FROM workflow_edits WHERE workflow_id=? AND request_id=?", id, requestID))
	return record.Receipt, err
}
func (s *Store) LatestEdit(ctx context.Context, o Owner, id string) (*EditReceipt, error) {
	if _, err := s.Get(ctx, o, id); err != nil {
		return nil, err
	}
	record, err := decodeRow[storedEdit](s.db.QueryRowContext(ctx, "SELECT body FROM workflow_edits WHERE workflow_id=? ORDER BY rowid DESC LIMIT 1", id))
	if errors.Is(err, ErrNotFound) {
		return nil, nil
	}
	return &record.Receipt, err
}
func (s *Store) UndoEdit(ctx context.Context, o Owner, id string, req UndoEditRequest) (EditReceipt, error) {
	if _, err := s.Get(ctx, o, id); err != nil {
		return EditReceipt{}, err
	}
	record, err := decodeRow[storedEdit](s.db.QueryRowContext(ctx, "SELECT body FROM workflow_edits WHERE workflow_id=? AND request_id=?", id, req.EditRequestID))
	if err != nil {
		return EditReceipt{}, err
	}
	return s.edit(ctx, o, id, EditRequest{undoOf: req.EditRequestID, RequestID: req.RequestID, ExpectedRevision: req.ExpectedRevision, Summary: "Undo change", Operations: record.Inverse}, true, stableID("undo", jsonText(req)))
}

func pointerKey(key string) string {
	return strings.ReplaceAll(strings.ReplaceAll(key, "~", "~0"), "/", "~1")
}
func DiffDefinitions(before, after Definition) []DefinitionChange {
	if before.Format == FlowFormat && after.Format == FlowFormat {
		before.WorkingDirectory, after.WorkingDirectory = "", ""
	}
	before.OutputDirectory = ""
	after.OutputDirectory = ""
	out := []DefinitionChange{}
	var walk func(any, bool, any, bool, EditTarget, string)
	walk = func(a any, ae bool, b any, be bool, target EditTarget, path string) {
		if ae == be && equalJSON(a, b) {
			return
		}
		am, aok := a.(map[string]any)
		bm, bok := b.(map[string]any)
		if ae && be && aok && bok {
			keys := map[string]bool{}
			for key := range am {
				keys[key] = true
			}
			for key := range bm {
				keys[key] = true
			}
			ordered := []string{}
			for key := range keys {
				ordered = append(ordered, key)
			}
			sort.Strings(ordered)
			for _, key := range ordered {
				av, ax := am[key]
				bv, bx := bm[key]
				walk(av, ax, bv, bx, target, path+"/"+pointerKey(key))
			}
			return
		}
		av, aa := a.([]any)
		bv, ba := b.([]any)
		structural := target.Member == nil && (path == "/nodes" || path == "/steps" || path == "/references" || path == "/attachments" || path == "/items")
		if structural && (!ae || a == nil) && ba && len(bv) > 0 {
			av = []any{}
			aa = true
		}
		if structural && (!be || b == nil) && aa && len(av) > 0 {
			bv = []any{}
			ba = true
		}
		if aa && ba && target.Member == nil && (path == "/nodes" || path == "/steps" || path == "/references" || path == "/attachments" || path == "/items") {
			ids := []string{}
			left, right := map[string]any{}, map[string]any{}
			for _, v := range av {
				id := memberID(v)
				ids = append(ids, id)
				left[id] = v
			}
			for _, v := range bv {
				id := memberID(v)
				if _, exists := left[id]; !exists {
					ids = append(ids, id)
				}
				right[id] = v
			}
			for _, id := range ids {
				next := target
				if path == "/nodes" || path == "/steps" {
					next.NodePath = append(append([]string{}, target.NodePath...), id)
				} else {
					next.Member = &EditMember{Collection: path[1:], ID: id}
				}
				x, xe := left[id]
				y, ye := right[id]
				walk(x, xe, y, ye, next, "")
			}
			// Collection order is user-visible even when all members are unchanged.
			oldOrder, newOrder := []string{}, []string{}
			for _, v := range av {
				if _, ok := right[memberID(v)]; ok {
					oldOrder = append(oldOrder, memberID(v))
				}
			}
			for _, v := range bv {
				if _, ok := left[memberID(v)]; ok {
					newOrder = append(newOrder, memberID(v))
				}
			}
			if !reflect.DeepEqual(oldOrder, newOrder) {
				out = append(out, DefinitionChange{Target: target, Path: path, Kind: "order", Before: expectation(oldOrder, true), After: expectation(newOrder, true)})
			}
			return
		}
		if aa && ba && path == "/depends_on" && target.Member == nil {
			for _, v := range av {
				if !sliceContains(bv, v) {
					out = append(out, DefinitionChange{Target: target, Path: path, Kind: "removed_dependency", Before: expectation(v, true), After: expectation(nil, false)})
				}
			}
			for _, v := range bv {
				if !sliceContains(av, v) {
					out = append(out, DefinitionChange{Target: target, Path: path, Kind: "added_dependency", Before: expectation(nil, false), After: expectation(v, true)})
				}
			}
			return
		}
		if aa && ba && !structural && len(av) == len(bv) && path != "/depends_on" {
			for i := range av {
				walk(av[i], true, bv[i], true, target, path+"/"+strconv.Itoa(i))
			}
			return
		}
		kind := "modified"
		if !ae {
			kind = "added"
		}
		if !be {
			kind = "removed"
		}
		out = append(out, DefinitionChange{Target: target, Path: path, Kind: kind, Before: expectation(a, ae), After: expectation(b, be)})
	}
	walk(jsonValue(before.withNodeArray()), true, jsonValue(after.withNodeArray()), true, EditTarget{NodePath: []string{}}, "")
	return out
}
func sliceContains(values []any, value any) bool {
	for _, v := range values {
		if equalJSON(v, value) {
			return true
		}
	}
	return false
}
