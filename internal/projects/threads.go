package projects

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

type ThreadBinding struct {
	ChatModel   string             `json:"-"`
	Delivery    bool               `json:"delivery,omitempty"`
	Manager     bool               `json:"manager,omitempty"`
	Disabled    bool               `json:"disabled,omitempty"`
	WorkItemID  string             `json:"work_item_id,omitempty"`
	ProjectID   string             `json:"project_id"`
	RoleID      string             `json:"role_id"`
	RoleName    string             `json:"role_name"`
	RoleSoul    string             `json:"-"`
	RoleVersion int64              `json:"role_version"`
	RoleSkills  []string           `json:"-"`
	RoleMCP     []MCPConnectionRef `json:"-"`
	RolePlugins []AgentPluginRef   `json:"-"`
	RoleWorkers []string           `json:"-"`
	ThreadID    string             `json:"thread_id"`
	Created     int64              `json:"created_at_ms"`
	Archived    bool               `json:"archived"`
	Namespace   string             `json:"-"`
	Environment string             `json:"-"`
	Actor       string             `json:"-"`
}

type conversationForkKey struct{}

func WithConversationFork(ctx context.Context, source string) context.Context {
	return context.WithValue(ctx, conversationForkKey{}, source)
}

type ThreadPage struct {
	Threads    []ThreadBinding `json:"threads"`
	NextCursor string          `json:"next_cursor,omitempty"`
}

type threadCursor struct {
	Created  int64  `json:"created"`
	ThreadID string `json:"thread_id"`
}

const maxThreadAssignmentBatch = 250

func encodeThreadCursor(cursor threadCursor) (string, error) {
	body, err := json.Marshal(cursor)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(body), nil
}

func decodeThreadCursor(value string) (threadCursor, error) {
	var cursor threadCursor
	if value == "" {
		return cursor, nil
	}
	body, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil || len(body) > 384 || json.Unmarshal(body, &cursor) != nil || cursor.Created < 1 || strings.TrimSpace(cursor.ThreadID) == "" {
		return threadCursor{}, ErrInvalid
	}
	return cursor, nil
}

func (store *Store) RoleVersion(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID string, version int64) (Role, error) {
	if !validOwner(owner) || uuid.Validate(projectID) != nil || uuid.Validate(roleID) != nil || version < 1 {
		return Role{}, ErrInvalid
	}
	var role Role
	var skills, connections, plugins, workers string
	err := store.db.QueryRowContext(ctx, `SELECT v.id,v.name,v.soul,v.version,e.skills,e.mcp_connections,e.agent_plugins,e.worker_agents,t.manager,t.disabled,t.avatar,b.chat,b.agent,b.model,b.revision FROM projects p JOIN project_role_versions v ON v.project_id=p.id JOIN project_role_extensions e ON e.project_id=v.project_id AND e.role_id=v.id AND e.version=v.version JOIN project_team t ON t.project_id=p.id AND t.role_id=v.id JOIN project_role_models b ON b.project_id=t.project_id AND b.role_id=t.role_id WHERE `+owned+` AND p.id=? AND v.id=? AND v.version=?`, owner.Namespace, owner.Environment, owner.User, projectID, roleID, version).Scan(&role.ID, &role.Name, &role.Soul, &role.Version, &skills, &connections, &plugins, &workers, &role.Manager, &role.Disabled, &role.Avatar, &role.Models.Chat, &role.Models.Agent, &role.Models.Worker, &role.Models.Revision)
	if errors.Is(err, sql.ErrNoRows) {
		return Role{}, ErrMissing
	}
	if err == nil {
		extensions, decodeErr := decodeRoleExtensions(skills, connections, plugins, workers)
		if decodeErr != nil {
			return Role{}, decodeErr
		}
		role.Skills, role.MCPConnections, role.AgentPlugins, role.WorkerAgents = extensions.Skills, extensions.MCPConnections, extensions.AgentPlugins, extensions.WorkerAgents
	}
	return role, err
}

func (store *Store) PrepareThread(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID string, roleVersion int64, requestID string, digest []byte) error {
	requestID = strings.TrimSpace(requestID)
	if !validOwner(owner) || uuid.Validate(projectID) != nil || uuid.Validate(roleID) != nil || roleVersion < 1 || requestID == "" || len(requestID) > 256 || !utf8.ValidString(requestID) || len(digest) != sha256.Size {
		return ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var previousDigest []byte
	itemID, _ := ctx.Value(workItemCreationKey{}).(string)
	if itemID != "" && uuid.Validate(itemID) != nil {
		return ErrInvalid
	}
	var previousProjectID, previousRoleID string
	var previousRoleVersion int64
	err = tx.QueryRowContext(ctx, `SELECT digest,project_id,role_id,role_version FROM project_thread_intents WHERE `+owned+` AND request=?`, owner.Namespace, owner.Environment, owner.User, requestID).Scan(&previousDigest, &previousProjectID, &previousRoleID, &previousRoleVersion)
	if err == nil {
		var previousItem string
		if err := tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT item_id FROM project_work_intents WHERE `+owned+` AND request=?),'')`, owner.Namespace, owner.Environment, owner.User, requestID).Scan(&previousItem); err != nil {
			return err
		}
		if previousItem != itemID || !bytes.Equal(previousDigest, digest) || previousProjectID != projectID || previousRoleID != roleID || previousRoleVersion != roleVersion {
			return ErrConflict
		}
		return tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	project, loadErr := loadProject(ctx, tx, owner, projectID)
	if loadErr != nil {
		return loadErr
	}
	if project.Archived {
		return ErrArchived
	}
	if err := roleEnabled(ctx, tx, projectID, roleID); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `INSERT INTO project_thread_intents(namespace,environment,actor,request,digest,project_id,role_id,role_version,created) SELECT ?,?,?,?,?,p.id,v.id,v.version,? FROM projects p JOIN project_role_versions v ON v.project_id=p.id WHERE `+owned+` AND p.id=? AND p.archived=0 AND v.id=? AND v.version=?`, owner.Namespace, owner.Environment, owner.User, requestID, digest, nowUnixMilli(), owner.Namespace, owner.Environment, owner.User, projectID, roleID, roleVersion)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil {
		return err
	} else if count != 1 {
		return ErrMissing
	}
	if itemID != "" {
		if err := workerChanged(tx.ExecContext(ctx, `INSERT INTO project_work_intents(namespace,environment,actor,request,item_id) SELECT ?,?,?,?,id FROM project_work_items WHERE project_id=? AND role_id=? AND id=?`, owner.Namespace, owner.Environment, owner.User, requestID, projectID, roleID, itemID)); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (store *Store) BindThread(ctx context.Context, owner session.PersonalDataOwner, projectID, roleID string, roleVersion int64, requestID, threadID string) error {
	requestID = strings.TrimSpace(requestID)
	threadID = strings.TrimSpace(threadID)
	if !validOwner(owner) || uuid.Validate(projectID) != nil || uuid.Validate(roleID) != nil || roleVersion < 1 || requestID == "" || len(requestID) > 256 || !utf8.ValidString(requestID) || threadID == "" || len(threadID) > 256 || !utf8.ValidString(threadID) {
		return ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var intentProjectID, intentRoleID string
	var intentRoleVersion int64
	var intentThreadID sql.NullString
	if err := tx.QueryRowContext(ctx, `SELECT project_id,role_id,role_version,thread_id FROM project_thread_intents WHERE `+owned+` AND request=?`, owner.Namespace, owner.Environment, owner.User, requestID).Scan(&intentProjectID, &intentRoleID, &intentRoleVersion, &intentThreadID); errors.Is(err, sql.ErrNoRows) {
		return ErrMissing
	} else if err != nil {
		return err
	}
	if intentProjectID != projectID || intentRoleID != roleID || intentRoleVersion != roleVersion || intentThreadID.Valid && intentThreadID.String != threadID {
		return ErrConflict
	}
	var existingProjectID, existingRoleID string
	var existingVersion int64
	err = tx.QueryRowContext(ctx, `SELECT project_id,role_id,role_version FROM project_threads WHERE thread_id=?`, threadID).Scan(&existingProjectID, &existingRoleID, &existingVersion)
	if err == nil {
		if existingProjectID != projectID || existingRoleID != roleID || existingVersion != roleVersion {
			return ErrConflict
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	} else if err := roleEnabled(ctx, tx, projectID, roleID); err != nil {
		return err
	} else if err := workerChanged(tx.ExecContext(ctx, `INSERT INTO project_threads(project_id,role_id,role_version,thread_id,created) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND archived=0)`, projectID, roleID, roleVersion, threadID, nowUnixMilli(), projectID)); err != nil {
		return err
	}
	if delivery, ok := ctx.Value(deliveryKey{}).(Delivery); ok && !intentThreadID.Valid {
		if err := bindDelivery(ctx, tx, owner, projectID, roleID, threadID, roleVersion, delivery); err != nil {
			return err
		}
	}
	if assignment, ok := ctx.Value(assignmentKey{}).(Assignment); ok {
		if err := bindAssignment(ctx, tx, owner, projectID, roleID, threadID, requestID, assignment); err != nil {
			return err
		}
	}
	var itemID string
	if err := tx.QueryRowContext(ctx, `SELECT item_id FROM project_work_intents WHERE `+owned+` AND request=?`, owner.Namespace, owner.Environment, owner.User, requestID).Scan(&itemID); err == nil {
		var restricted bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_deliveries WHERE item_id=? UNION ALL SELECT 1 FROM project_assignments WHERE item_id=?)`, itemID, itemID).Scan(&restricted); err != nil {
			return err
		}
		if !restricted {
			if err := linkConversation(ctx, tx, projectID, roleID, threadID, itemID); err != nil {
				return err
			}
		} else if err := workerChanged(tx.ExecContext(ctx, `INSERT INTO project_work_threads(thread_id,item_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM projects WHERE id=? AND archived=0) AND NOT EXISTS(SELECT 1 FROM project_conversation_work WHERE conversation_id=?) ON CONFLICT(thread_id) DO UPDATE SET item_id=excluded.item_id WHERE item_id=excluded.item_id`, threadID, itemID, projectID, threadID)); err != nil {
			return err
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if source, ok := ctx.Value(conversationForkKey{}).(string); ok && !intentThreadID.Valid && itemID == "" {
		if _, err := tx.ExecContext(ctx, `INSERT INTO project_conversation_work(conversation_id,item_id) SELECT ?,c.item_id FROM project_conversation_work c JOIN project_threads src ON src.thread_id=c.conversation_id WHERE src.project_id=? AND src.role_id=? AND src.role_version=? AND src.thread_id=? AND NOT EXISTS(SELECT 1 FROM project_work_threads WHERE thread_id=?)`, threadID, projectID, roleID, roleVersion, source, threadID); err != nil {
			return err
		}
	}
	if ctx.Value(roleHomeKey{}) == true {
		if itemID != "" || ctx.Value(conversationForkKey{}) != nil || ctx.Value(deliveryKey{}) != nil || ctx.Value(assignmentKey{}) != nil {
			return ErrConflict
		}
		if err := workerChanged(tx.ExecContext(ctx, "INSERT INTO project_role_homes SELECT ?,?,?,? WHERE ?=(SELECT MAX(version) FROM project_role_versions WHERE project_id=? AND id=?) AND NOT EXISTS(SELECT 1 FROM project_work_threads WHERE thread_id=?) ON CONFLICT(project_id,role_id,role_version) DO UPDATE SET thread_id=excluded.thread_id WHERE thread_id=excluded.thread_id", projectID, roleID, roleVersion, threadID, roleVersion, projectID, roleID, threadID)); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE project_thread_intents SET thread_id=COALESCE(thread_id,?) WHERE `+owned+` AND request=?`, threadID, owner.Namespace, owner.Environment, owner.User, requestID); err != nil {
		return err
	}
	return tx.Commit()
}

const threadSelect = `SELECT pt.project_id,pt.role_id,v.name,v.soul,pt.role_version,e.skills,e.mcp_connections,e.agent_plugins,e.worker_agents,pt.thread_id,pt.created,p.archived,p.namespace,p.environment,p.actor,COALESCE(b.item_id,''),m.manager,m.disabled,COALESCE((SELECT workers FROM project_deliveries WHERE item_id=b.item_id),''),COALESCE(shared.skills,'[]'),COALESCE(shared.mcp_connections,'[]'),COALESCE(shared.agent_plugins,'[]'),active.version,active.skills,active.mcp_connections,active.agent_plugins,models.chat
 FROM project_threads pt JOIN projects p ON p.id=pt.project_id
 JOIN project_role_models models ON models.project_id=p.id AND models.role_id=pt.role_id
 LEFT JOIN project_extensions shared ON shared.project_id=p.id
 JOIN project_role_versions v ON v.project_id=pt.project_id AND v.id=pt.role_id AND v.version=pt.role_version
 JOIN project_role_extensions e ON e.project_id=v.project_id AND e.role_id=v.id AND e.version=v.version
 JOIN project_role_extensions active ON active.project_id=pt.project_id AND active.role_id=pt.role_id AND active.version=(SELECT MAX(version) FROM project_role_versions WHERE project_id=pt.project_id AND id=pt.role_id)
 JOIN project_team m ON m.project_id=pt.project_id AND m.role_id=pt.role_id
 LEFT JOIN project_work_threads b ON b.thread_id=pt.thread_id WHERE `

func scanThread(row interface{ Scan(...any) error }) (ThreadBinding, error) {
	var binding ThreadBinding
	var skills, connections, plugins, workers string
	var ceiling, sharedSkills, sharedServers, sharedPlugins string
	var activeVersion int64
	var activeSkills, activeServers, activePlugins string
	if err := row.Scan(&binding.ProjectID, &binding.RoleID, &binding.RoleName, &binding.RoleSoul, &binding.RoleVersion, &skills, &connections, &plugins, &workers, &binding.ThreadID, &binding.Created, &binding.Archived, &binding.Namespace, &binding.Environment, &binding.Actor, &binding.WorkItemID, &binding.Manager, &binding.Disabled, &ceiling, &sharedSkills, &sharedServers, &sharedPlugins, &activeVersion, &activeSkills, &activeServers, &activePlugins, &binding.ChatModel); err != nil {
		return ThreadBinding{}, err
	}
	extensions, err := decodeRoleExtensions(skills, connections, plugins, workers)
	if err != nil {
		return ThreadBinding{}, err
	}
	binding.RoleSkills, binding.RoleMCP, binding.RolePlugins, binding.RoleWorkers = extensions.Skills, extensions.MCPConnections, extensions.AgentPlugins, extensions.WorkerAgents
	if ceiling != "" {
		var allowed []string
		if err := json.Unmarshal([]byte(ceiling), &allowed); err != nil {
			return ThreadBinding{}, err
		}
		binding.Delivery = true
		binding.RoleSkills, binding.RoleMCP, binding.RolePlugins = nil, nil, nil
		binding.RoleWorkers = slices.DeleteFunc(binding.RoleWorkers, func(id string) bool { return !slices.Contains(allowed, id) })
	} else if !binding.Archived && !binding.Disabled {
		if activeVersion != binding.RoleVersion {
			active, err := decodeRoleExtensions(activeSkills, activeServers, activePlugins, "[]")
			if err != nil {
				return ThreadBinding{}, err
			}
			binding.RoleSkills = slices.DeleteFunc(binding.RoleSkills, func(id string) bool { return !slices.Contains(active.Skills, id) })
			binding.RoleMCP = slices.DeleteFunc(binding.RoleMCP, func(ref MCPConnectionRef) bool { return !slices.Contains(active.MCPConnections, ref) })
			binding.RolePlugins = slices.DeleteFunc(binding.RolePlugins, func(ref AgentPluginRef) bool { return !slices.Contains(active.AgentPlugins, ref) })
		}
		shared, err := decodeRoleExtensions(sharedSkills, sharedServers, sharedPlugins, "[]")
		if err != nil {
			return ThreadBinding{}, err
		}
		binding.inherit(shared)
	}
	return binding, nil
}

func (store *Store) Thread(ctx context.Context, owner session.PersonalDataOwner, threadID string) (ThreadBinding, bool, error) {
	if !validOwner(owner) || strings.TrimSpace(threadID) == "" {
		return ThreadBinding{}, false, ErrInvalid
	}
	binding, err := scanThread(store.db.QueryRowContext(ctx, threadSelect+owned+` AND pt.thread_id=?`, owner.Namespace, owner.Environment, owner.User, threadID))
	if errors.Is(err, sql.ErrNoRows) {
		return ThreadBinding{}, false, nil
	}
	return binding, err == nil, err
}

func (store *Store) ProjectRepository(ctx context.Context, owner session.PersonalDataOwner, projectID, path string) (bool, error) {
	path = filepath.Clean(strings.TrimSpace(path))
	if !validOwner(owner) || uuid.Validate(projectID) != nil || !filepath.IsAbs(path) {
		return false, ErrInvalid
	}
	if err := store.ProjectExists(ctx, owner, projectID, true); err != nil {
		return false, err
	}
	var exists int
	err := store.db.QueryRowContext(ctx, `SELECT 1 FROM project_repositories r JOIN projects p ON p.id=r.project_id WHERE `+owned+` AND p.id=? AND r.path=?`, owner.Namespace, owner.Environment, owner.User, projectID, path).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

func (store *Store) Threads(ctx context.Context, owner session.PersonalDataOwner, projectID string) ([]ThreadBinding, error) {
	if !validOwner(owner) || uuid.Validate(projectID) != nil {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, threadSelect+owned+` AND pt.project_id=? ORDER BY pt.created DESC,pt.thread_id`, owner.Namespace, owner.Environment, owner.User, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []ThreadBinding{}
	for rows.Next() {
		binding, err := scanThread(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, binding)
	}
	return items, rows.Err()
}

func (store *Store) ThreadPage(ctx context.Context, owner session.PersonalDataOwner, projectID string, limit int, rawCursor string) (ThreadPage, error) {
	if !validOwner(owner) || uuid.Validate(projectID) != nil {
		return ThreadPage{}, ErrInvalid
	}
	if limit <= 0 {
		limit = 50
	} else if limit > 200 {
		limit = 200
	}
	cursor, err := decodeThreadCursor(rawCursor)
	if err != nil {
		return ThreadPage{}, err
	}
	if err := store.ProjectExists(ctx, owner, projectID, true); err != nil {
		return ThreadPage{}, err
	}
	query := threadSelect + owned + ` AND pt.project_id=?`
	args := []any{owner.Namespace, owner.Environment, owner.User, projectID}
	if cursor.Created > 0 {
		query += ` AND (pt.created < ? OR (pt.created = ? AND pt.thread_id > ?))`
		args = append(args, cursor.Created, cursor.Created, cursor.ThreadID)
	}
	query += ` ORDER BY pt.created DESC,pt.thread_id ASC LIMIT ?`
	args = append(args, limit+1)
	rows, err := store.db.QueryContext(ctx, query, args...)
	if err != nil {
		return ThreadPage{}, err
	}
	defer rows.Close()
	page := ThreadPage{Threads: []ThreadBinding{}}
	for rows.Next() {
		binding, err := scanThread(rows)
		if err != nil {
			return ThreadPage{}, err
		}
		page.Threads = append(page.Threads, binding)
	}
	if err := rows.Err(); err != nil {
		return ThreadPage{}, err
	}
	if len(page.Threads) <= limit {
		return page, nil
	}
	page.Threads = page.Threads[:limit]
	last := page.Threads[len(page.Threads)-1]
	page.NextCursor, err = encodeThreadCursor(threadCursor{Created: last.Created, ThreadID: last.ThreadID})
	return page, err
}

func (store *Store) ThreadAssignments(ctx context.Context, threadIDs []string) (map[string]ThreadBinding, error) {
	if len(threadIDs) > maxThreadAssignmentBatch {
		return nil, ErrInvalid
	}
	ids := make([]string, 0, len(threadIDs))
	seen := make(map[string]struct{}, len(threadIDs))
	for _, id := range threadIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	out := make(map[string]ThreadBinding, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	args := make([]any, len(ids))
	placeholders := make([]string, len(ids))
	for index, id := range ids {
		args[index] = id
		placeholders[index] = "?"
	}
	rows, err := store.db.QueryContext(ctx, threadSelect+`pt.thread_id IN (`+strings.Join(placeholders, ",")+")", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		binding, err := scanThread(rows)
		if err != nil {
			return nil, err
		}
		out[binding.ThreadID] = binding
	}
	return out, rows.Err()
}

func (store *Store) ProjectExists(ctx context.Context, owner session.PersonalDataOwner, projectID string, allowArchived bool) error {
	if !validOwner(owner) || uuid.Validate(projectID) != nil {
		return ErrInvalid
	}
	var archived bool
	if err := store.db.QueryRowContext(ctx, `SELECT archived FROM projects WHERE `+owned+` AND id=?`, owner.Namespace, owner.Environment, owner.User, projectID).Scan(&archived); errors.Is(err, sql.ErrNoRows) {
		return ErrMissing
	} else if err != nil {
		return err
	}
	if archived && !allowArchived {
		return ErrArchived
	}
	return nil
}

func nowUnixMilli() int64 { return time.Now().UnixMilli() }
