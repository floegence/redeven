package projects

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/floegence/redeven/internal/persistence/sqliteutil"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var (
	ErrInvalid  = errors.New("invalid project request")
	ErrMissing  = errors.New("project object not found")
	ErrConflict = errors.New("project revision conflict")
	ErrArchived = errors.New("project is archived")
)

type Store struct {
	admissions     workerAdmissions
	workerProgress sync.Map
	db             *sql.DB
	blobs          string
	cloning        sync.Map
	keyPath        string
	keyMu          sync.Mutex
	connecting     sync.Map
	uploadMu       sync.Mutex
	closing        bool
	uploads        sync.Map
}

type Project struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Archived    bool   `json:"archived"`
	Revision    int64  `json:"revision"`
	Updated     int64  `json:"updated_at_ms"`
}

type Role struct {
	Models         RoleModels         `json:"models"`
	Manager        bool               `json:"manager,omitempty"`
	Disabled       bool               `json:"disabled,omitempty"`
	Avatar         string             `json:"avatar,omitempty"`
	Greeting       string             `json:"greeting,omitempty"`
	ID             string             `json:"id"`
	Name           string             `json:"name"`
	Soul           string             `json:"soul"`
	Version        int64              `json:"version"`
	Skills         []string           `json:"skills"`
	MCPConnections []MCPConnectionRef `json:"mcp_connections"`
	AgentPlugins   []AgentPluginRef   `json:"agent_plugins"`
	WorkerAgents   []string           `json:"worker_agents"`
}

type MCPConnectionRef struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
}

type AgentPluginRef struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
}

type Repository struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Path string `json:"path"`
}

type AppBinding struct {
	PluginInstanceID string `json:"plugin_instance_id"`
	AddedAt          int64  `json:"added_at_ms"`
}

type ResourceBinding struct {
	Owner   string `json:"resource_owner"`
	ID      string `json:"resource_id"`
	AddedAt int64  `json:"added_at_ms"`
}

type Workspace struct {
	Execution    ExecutionPolicy    `json:"execution"`
	Extensions   Extensions         `json:"extensions"`
	Remotes      []RemoteRepository `json:"remotes"`
	Cloud        []CloudResource    `json:"cloud_resources"`
	Project      Project            `json:"project"`
	Roles        []Role             `json:"roles"`
	Repositories []Repository       `json:"repositories"`
	Materials    []Material         `json:"materials"`
	Apps         []AppBinding       `json:"apps"`
	Resources    []ResourceBinding  `json:"resources"`
}

type Change struct {
	Models           *RoleModels      `json:"models,omitempty"`
	Execution        *ExecutionPolicy `json:"execution,omitempty"`
	PreviousDigest   string           `json:"previous_sha256,omitempty"`
	uploadSize       int64
	RemoteURL        string             `json:"remote_url,omitempty"`
	Cloud            *CloudInput        `json:"cloud,omitempty"`
	Avatar           *string            `json:"avatar,omitempty"`
	Greeting         *string            `json:"greeting,omitempty"`
	Disabled         *bool              `json:"disabled,omitempty"`
	RequestID        string             `json:"request_id"`
	Revision         int64              `json:"revision"`
	Name             string             `json:"name,omitempty"`
	Description      string             `json:"description,omitempty"`
	Soul             string             `json:"soul,omitempty"`
	Skills           []string           `json:"skills,omitempty"`
	MCPConnections   []MCPConnectionRef `json:"mcp_connections,omitempty"`
	AgentPlugins     []AgentPluginRef   `json:"agent_plugins,omitempty"`
	WorkerAgents     []string           `json:"worker_agents,omitempty"`
	Path             string             `json:"path,omitempty"`
	PluginInstanceID string             `json:"plugin_instance_id,omitempty"`
	ResourceOwner    string             `json:"resource_owner,omitempty"`
	ResourceID       string             `json:"resource_id,omitempty"`
	Material         *MaterialInput     `json:"material,omitempty"`
}

var appInstanceIDPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)
var resourceOwnerPattern = regexp.MustCompile(`^[a-z][a-z0-9._-]{0,63}$`)
var resourceIDPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$`)
var roleExtensionIDPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:/\\-]*$`)
var roleMCPIDPattern = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,47}$`)

var schemaV1 = map[string]string{
	"project_materials":      materialsSchema,
	"projects":               `CREATE TABLE projects (id TEXT PRIMARY KEY NOT NULL, namespace TEXT NOT NULL, environment TEXT NOT NULL, actor TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, archived INTEGER NOT NULL CHECK(archived IN (0,1)), revision INTEGER NOT NULL CHECK(revision>=1), updated INTEGER NOT NULL)`,
	"project_role_versions":  `CREATE TABLE project_role_versions (project_id TEXT NOT NULL REFERENCES projects(id), id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>=1), name TEXT NOT NULL, soul TEXT NOT NULL, PRIMARY KEY(project_id,id,version))`,
	"project_repositories":   `CREATE TABLE project_repositories (project_id TEXT NOT NULL REFERENCES projects(id), id TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(project_id,id), UNIQUE(project_id,path))`,
	"project_threads":        `CREATE TABLE project_threads (project_id TEXT NOT NULL REFERENCES projects(id), role_id TEXT NOT NULL, role_version INTEGER NOT NULL, thread_id TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, PRIMARY KEY(project_id,thread_id), FOREIGN KEY(project_id,role_id,role_version) REFERENCES project_role_versions(project_id,id,version))`,
	"project_thread_intents": `CREATE TABLE project_thread_intents (namespace TEXT NOT NULL, environment TEXT NOT NULL, actor TEXT NOT NULL, request TEXT NOT NULL, digest BLOB NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id), role_id TEXT NOT NULL, role_version INTEGER NOT NULL, thread_id TEXT UNIQUE, created INTEGER NOT NULL, PRIMARY KEY(namespace,environment,actor,request), FOREIGN KEY(project_id,role_id,role_version) REFERENCES project_role_versions(project_id,id,version))`,
	"project_receipts":       `CREATE TABLE project_receipts (namespace TEXT NOT NULL, environment TEXT NOT NULL, actor TEXT NOT NULL, request TEXT NOT NULL, digest BLOB NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id), PRIMARY KEY(namespace,environment,actor,request))`,
}

var appBindingsSchema = `CREATE TABLE project_app_bindings (project_id TEXT NOT NULL REFERENCES projects(id), plugin_instance_id TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY(project_id,plugin_instance_id))`
var resourceBindingsSchema = `CREATE TABLE project_resource_bindings (resource_owner TEXT NOT NULL, resource_id TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id), added_at INTEGER NOT NULL, PRIMARY KEY(resource_owner,resource_id,project_id))`
var resourceProjectIndexSchema = `CREATE INDEX project_resource_bindings_project_idx ON project_resource_bindings(project_id,resource_owner,resource_id)`

var schemaV2 = func() map[string]string {
	current := make(map[string]string, len(schemaV1)+1)
	for name, ddl := range schemaV1 {
		current[name] = ddl
	}
	current["project_app_bindings"] = appBindingsSchema
	return current
}()

var schemaV3 = func() map[string]string {
	current := make(map[string]string, len(schemaV2)+2)
	for name, ddl := range schemaV2 {
		current[name] = ddl
	}
	current["project_resource_bindings"] = resourceBindingsSchema
	current["project_resource_bindings_project_idx"] = resourceProjectIndexSchema
	return current
}()

var roleExtensionsSchema = `CREATE TABLE project_role_extensions (project_id TEXT NOT NULL, role_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>=1), skills TEXT NOT NULL, mcp_connections TEXT NOT NULL, agent_plugins TEXT NOT NULL, worker_agents TEXT NOT NULL, PRIMARY KEY(project_id,role_id,version), FOREIGN KEY(project_id,role_id,version) REFERENCES project_role_versions(project_id,id,version))`

var schemaV4 = func() map[string]string {
	current := make(map[string]string, len(schemaV3)+1)
	for name, ddl := range schemaV3 {
		current[name] = ddl
	}
	current["project_role_extensions"] = roleExtensionsSchema
	return current
}()

var schemaV5 = func() map[string]string {
	current := maps.Clone(schemaV4)
	current["project_worker_runs"] = workerRunsSchema
	current["project_worker_inbox_idx"] = workerInboxIndex
	return current
}()

var schemaV6 = func() map[string]string {
	current := maps.Clone(schemaV5)
	maps.Copy(current, workItemSchema)
	return current
}()

func Open(path string) (*Store, error) {
	db, err := sqliteutil.Open(path, sqliteutil.Spec{Kind: "projects", MinimumVersion: 1, CurrentVersion: 30,
		Pragmas: []string{"PRAGMA foreign_keys=ON", "PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=3000"},
		Initialize: func(tx *sql.Tx) error {
			for _, table := range []string{"projects", "project_role_versions", "project_repositories", "project_threads", "project_thread_intents", "project_receipts", "project_materials", "project_app_bindings", "project_resource_bindings", "project_role_extensions"} {
				if _, err := tx.Exec(schema[table]); err != nil {
					return err
				}
			}
			if _, err := tx.Exec(resourceProjectIndexSchema); err != nil {
				return err
			}
			if err := createWorkerRuns(tx); err != nil {
				return err
			}
			if err := createWorkItems(tx); err != nil {
				return err
			}
			if err := createProjectTeams(tx); err != nil {
				return err
			}
			if err := createDeliveries(tx); err != nil {
				return err
			}
			if err := createChannels(tx); err != nil {
				return err
			}
			if err := createSources(tx); err != nil {
				return err
			}
			if err := createConnections(tx); err != nil {
				return err
			}
			if err := createExtensions(tx); err != nil {
				return err
			}
			if err := createChannelLinks(tx); err != nil {
				return err
			}
			if err := createDeliveryScopes(tx); err != nil {
				return err
			}
			if err := createExecution(tx); err != nil {
				return err
			}
			if err := createHandoffs(tx); err != nil {
				return err
			}
			if err := createChannelAnswers(tx); err != nil {
				return err
			}
			if err := createDevelopment(tx); err != nil {
				return err
			}
			if err := createWorkGroups(tx); err != nil {
				return err
			}
			if err := createAssignmentReports(tx); err != nil {
				return err
			}
			if err := createWorkerModels(tx); err != nil {
				return err
			}
			if err := createNativeDeliveries(tx); err != nil {
				return err
			}
			if err := createRediWorkers(tx); err != nil {
				return err
			}
			if err := createConversationWork(tx); err != nil {
				return err
			}
			if err := createRoleHomes(tx); err != nil {
				return err
			}
			if err := createWorkerActivity(tx); err != nil {
				return err
			}
			if err := createRoleGreetings(tx); err != nil {
				return err
			}
			if err := createRoleModels(tx); err != nil {
				return err
			}
			return createQuestions(tx)
		}, Migrations: []sqliteutil.Migration{{FromVersion: 1, ToVersion: 2, Apply: func(tx *sql.Tx) error {
			_, err := tx.Exec(appBindingsSchema)
			return err
		}}, {FromVersion: 2, ToVersion: 3, Apply: func(tx *sql.Tx) error {
			if _, err := tx.Exec(resourceBindingsSchema); err != nil {
				return err
			}
			_, err := tx.Exec(resourceProjectIndexSchema)
			return err
		}}, {FromVersion: 3, ToVersion: 4, Apply: func(tx *sql.Tx) error {
			if _, err := tx.Exec(roleExtensionsSchema); err != nil {
				return err
			}
			_, err := tx.Exec(`INSERT INTO project_role_extensions(project_id,role_id,version,skills,mcp_connections,agent_plugins,worker_agents) SELECT project_id,id,version,'[]','[]','[]','[]' FROM project_role_versions`)
			return err
		}}, {FromVersion: 4, ToVersion: 5, Apply: createWorkerRuns}, {FromVersion: 5, ToVersion: 6, Apply: createWorkItems}, {FromVersion: 6, ToVersion: 7, Apply: createProjectTeams}, {FromVersion: 7, ToVersion: 8, Apply: createDeliveries}, {FromVersion: 8, ToVersion: 9, Apply: createChannels}, {FromVersion: 9, ToVersion: 10, Apply: createSources}, {FromVersion: 10, ToVersion: 11, Apply: createConnections}, {FromVersion: 11, ToVersion: 12, Apply: createExtensions}, {FromVersion: 12, ToVersion: 13, Apply: createChannelLinks}, {FromVersion: 13, ToVersion: 14, Apply: createDeliveryScopes}, {FromVersion: 14, ToVersion: 15, Apply: createExecution}, {FromVersion: 15, ToVersion: 16, Apply: createHandoffs}, {FromVersion: 16, ToVersion: 17, Apply: createChannelAnswers}, {FromVersion: 17, ToVersion: 18, Apply: createDevelopment}, {FromVersion: 18, ToVersion: 19, Apply: createWorkGroups}, {FromVersion: 19, ToVersion: 20, Apply: createAssignmentReports}, {FromVersion: 20, ToVersion: 21, Apply: createWorkerModels}, {FromVersion: 21, ToVersion: 22, Apply: createNativeDeliveries}, {FromVersion: 22, ToVersion: 23, Apply: createRediWorkers}, {FromVersion: 23, ToVersion: 24, Apply: enableDefaultRediWorker}, {FromVersion: 24, ToVersion: 25, Apply: createConversationWork}, {FromVersion: 25, ToVersion: 26, Apply: createRoleHomes}, {FromVersion: 26, ToVersion: 27, Apply: createWorkerActivity}, {FromVersion: 27, ToVersion: 28, Apply: createRoleGreetings}, {FromVersion: 28, ToVersion: 29, Apply: createRoleModels}, {FromVersion: 29, ToVersion: 30, Apply: createQuestions}}, Verify: verify, ValidateExisting: func(tx *sql.Tx) error {
			var version int
			if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
				return err
			}
			if version < 1 || version > 30 {
				return fmt.Errorf("unsupported project database version %d", version)
			}
			var kind string
			if err := tx.QueryRow("SELECT db_kind FROM __redeven_db_meta WHERE singleton=1").Scan(&kind); err != nil {
				return err
			}
			if kind != "projects" {
				return &sqliteutil.WrongDatabaseKindError{ExpectedKind: "projects", ActualKind: kind}
			}
			return verifyVersion(tx, version)
		}})
	if err != nil {
		return nil, err
	}
	return &Store{db: db, blobs: filepath.Join(filepath.Dir(path), "materials"), keyPath: path + ".connections.key"}, nil
}

func verify(tx *sql.Tx) error {
	return verifyVersion(tx, 30)
}

func verifyVersion(tx *sql.Tx, version int) error {
	wantSchema := schema
	if version == 1 {
		wantSchema = schemaV1
	} else if version == 2 {
		wantSchema = schemaV2
	} else if version == 3 {
		wantSchema = schemaV3
	} else if version == 4 {
		wantSchema = schemaV4
	} else if version == 5 {
		wantSchema = schemaV5
	} else if version == 6 {
		wantSchema = schemaV6
	} else if version == 7 {
		wantSchema = schemaV7
	} else if version == 8 {
		wantSchema = schemaV8
	} else if version == 9 {
		wantSchema = schemaV9
	} else if version == 10 {
		wantSchema = schemaV10
	} else if version == 11 {
		wantSchema = schemaV11
	} else if version == 12 {
		wantSchema = schemaV12
	} else if version == 13 {
		wantSchema = schemaV13
	} else if version == 14 {
		wantSchema = schemaV14
	} else if version == 15 {
		wantSchema = schemaV15
	} else if version == 16 {
		wantSchema = schemaV16
	} else if version == 17 {
		wantSchema = schemaV17
	} else if version == 18 {
		wantSchema = schemaV18
	} else if version == 19 {
		wantSchema = schemaV19
	} else if version == 20 {
		wantSchema = schemaV20
	} else if version == 21 {
		wantSchema = schemaV21
	} else if version == 22 {
		wantSchema = schemaV22
	} else if version == 23 || version == 24 {
		wantSchema = schemaV23
	} else if version == 25 {
		wantSchema = schemaV25
	} else if version == 26 {
		wantSchema = schemaV26
	} else if version == 27 {
		wantSchema = schemaV27
	} else if version == 28 {
		wantSchema = schemaV28
	} else if version == 29 {
		wantSchema = schemaV29
	}
	rows, err := tx.Query(`SELECT name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name!='__redeven_db_meta'`)
	if err != nil {
		return err
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var name, ddl string
		if err := rows.Scan(&name, &ddl); err != nil {
			return err
		}
		if expected, ok := wantSchema[name]; !ok || ddl != expected {
			return fmt.Errorf("unexpected project schema object %q", name)
		}
		count++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if count != len(wantSchema) {
		return errors.New("incomplete project schema")
	}
	if version >= 29 {
		var broken bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM project_team t LEFT JOIN project_role_models b ON b.project_id=t.project_id AND b.role_id=t.role_id WHERE b.role_id IS NULL OR (b.agent<>'' AND NOT EXISTS(SELECT 1 FROM json_each((SELECT worker_agents FROM project_role_extensions WHERE project_id=t.project_id AND role_id=t.role_id ORDER BY version DESC LIMIT 1)) WHERE value=b.agent)))`).Scan(&broken); err != nil {
			return err
		}
		if broken {
			return errors.New("inconsistent project role models")
		}
	}
	if version >= 7 {
		var broken bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM projects p WHERE NOT EXISTS(SELECT 1 FROM project_team t WHERE t.project_id=p.id AND t.manager=1)) OR EXISTS(SELECT 1 FROM project_role_versions v WHERE NOT EXISTS(SELECT 1 FROM project_team t WHERE t.project_id=v.project_id AND t.role_id=v.id)) OR EXISTS(SELECT 1 FROM project_team t WHERE NOT EXISTS(SELECT 1 FROM project_role_versions v JOIN project_role_extensions e ON e.project_id=v.project_id AND e.role_id=v.id AND e.version=v.version WHERE v.project_id=t.project_id AND v.id=t.role_id AND v.version=1))`).Scan(&broken); err != nil {
			return err
		}
		if broken {
			return errors.New("incomplete project team")
		}
	}
	return nil
}

func (store *Store) Close() error {
	store.uploadMu.Lock()
	store.closing = true
	store.uploadMu.Unlock()
	store.uploads.Range(func(key, value any) bool {
		store.discardUpload(key.(uploadKey), value.(*materialUpload))
		return true
	})
	return store.db.Close()
}

func validOwner(owner session.PersonalDataOwner) bool {
	return owner.Namespace != "" && owner.Environment != "" && owner.User != ""
}

func validRepoPath(path string) bool {
	return filepath.IsAbs(path) && path == filepath.Clean(path) && !strings.ContainsRune(path, 0)
}

func decodeRoleExtensions(skills, connections, plugins, workers string) (Role, error) {
	var role Role
	if err := json.Unmarshal([]byte(skills), &role.Skills); err != nil {
		return Role{}, err
	}
	if err := json.Unmarshal([]byte(connections), &role.MCPConnections); err != nil {
		return Role{}, err
	}
	if err := json.Unmarshal([]byte(plugins), &role.AgentPlugins); err != nil {
		return Role{}, err
	}
	if err := json.Unmarshal([]byte(workers), &role.WorkerAgents); err != nil {
		return Role{}, err
	}
	return role, nil
}

func normalizeRoleExtensions(change *Change) error {
	if change.Skills != nil {
		if len(change.Skills) > 32 {
			return ErrInvalid
		}
		seen := make(map[string]struct{}, len(change.Skills))
		for _, id := range change.Skills {
			if len(id) > 4096 || !utf8.ValidString(id) || strings.ContainsAny(id, "\x00\r\n") || !strings.Contains(id, ":") {
				return ErrInvalid
			}
			if _, exists := seen[id]; exists {
				return ErrInvalid
			}
			seen[id] = struct{}{}
		}
		sort.Strings(change.Skills)
	}
	if change.MCPConnections != nil {
		if len(change.MCPConnections) > 32 {
			return ErrInvalid
		}
		seen := make(map[string]struct{}, len(change.MCPConnections))
		for _, connection := range change.MCPConnections {
			if !roleMCPIDPattern.MatchString(connection.ID) || connection.Revision < 1 {
				return ErrInvalid
			}
			if _, exists := seen[connection.ID]; exists {
				return ErrInvalid
			}
			seen[connection.ID] = struct{}{}
		}
		sort.Slice(change.MCPConnections, func(i, j int) bool { return change.MCPConnections[i].ID < change.MCPConnections[j].ID })
	}
	if change.AgentPlugins != nil {
		if len(change.AgentPlugins) > 32 {
			return ErrInvalid
		}
		seen := make(map[string]struct{}, len(change.AgentPlugins))
		for _, plugin := range change.AgentPlugins {
			if len(plugin.ID) > 4096 || !roleExtensionIDPattern.MatchString(plugin.ID) || plugin.Revision < 1 {
				return ErrInvalid
			}
			if _, exists := seen[plugin.ID]; exists {
				return ErrInvalid
			}
			seen[plugin.ID] = struct{}{}
		}
		sort.Slice(change.AgentPlugins, func(i, j int) bool { return change.AgentPlugins[i].ID < change.AgentPlugins[j].ID })
	}
	if len(change.WorkerAgents) > 1 || len(change.WorkerAgents) == 1 && !slices.Contains(DevelopmentWorkers(), change.WorkerAgents[0]) {
		return ErrInvalid
	}
	return nil
}

const owned = `namespace=? AND environment=? AND actor=?`
const fields = `id,name,description,archived,revision,updated`

func scan(row interface{ Scan(...any) error }) (Project, error) {
	var project Project
	err := row.Scan(&project.ID, &project.Name, &project.Description, &project.Archived, &project.Revision, &project.Updated)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrMissing
	}
	return project, err
}

func (store *Store) List(ctx context.Context, owner session.PersonalDataOwner) ([]Project, error) {
	if !validOwner(owner) {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT `+fields+` FROM projects WHERE `+owned+` ORDER BY archived,updated DESC,id`, owner.Namespace, owner.Environment, owner.User)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Project{}
	for rows.Next() {
		project, err := scan(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, project)
	}
	return items, rows.Err()
}

func loadProject(ctx context.Context, tx *sql.Tx, owner session.PersonalDataOwner, id string) (Project, error) {
	return scan(tx.QueryRowContext(ctx, `SELECT `+fields+` FROM projects WHERE `+owned+` AND id=?`, owner.Namespace, owner.Environment, owner.User, id))
}

func (store *Store) Workspace(ctx context.Context, owner session.PersonalDataOwner, id string) (Workspace, error) {
	if !validOwner(owner) {
		return Workspace{}, ErrInvalid
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return Workspace{}, err
	}
	defer tx.Rollback()
	project, err := loadProject(ctx, tx, owner, id)
	if err != nil {
		return Workspace{}, err
	}
	out := Workspace{Project: project, Roles: []Role{}, Repositories: []Repository{}, Apps: []AppBinding{}, Resources: []ResourceBinding{}}
	if out.Extensions, err = loadExtensions(ctx, tx, id); err != nil {
		return Workspace{}, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT v.id,v.name,v.soul,v.version,e.skills,e.mcp_connections,e.agent_plugins,e.worker_agents,t.manager,t.disabled,t.avatar,COALESCE(g.greeting,'') FROM project_role_versions v JOIN (SELECT id,MAX(version) version FROM project_role_versions WHERE project_id=? GROUP BY id) latest USING(id,version) JOIN project_role_extensions e ON e.project_id=v.project_id AND e.role_id=v.id AND e.version=v.version JOIN project_team t ON t.project_id=v.project_id AND t.role_id=v.id LEFT JOIN project_role_greetings g ON g.project_id=t.project_id AND g.role_id=t.role_id WHERE v.project_id=? ORDER BY t.manager DESC,v.name,v.id`, id, id)
	if err != nil {
		return Workspace{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var role Role
		var skills, connections, plugins, workers string
		if err := rows.Scan(&role.ID, &role.Name, &role.Soul, &role.Version, &skills, &connections, &plugins, &workers, &role.Manager, &role.Disabled, &role.Avatar, &role.Greeting); err != nil {
			return Workspace{}, err
		}
		if err := json.Unmarshal([]byte(skills), &role.Skills); err != nil {
			return Workspace{}, err
		}
		if err := json.Unmarshal([]byte(connections), &role.MCPConnections); err != nil {
			return Workspace{}, err
		}
		if err := json.Unmarshal([]byte(plugins), &role.AgentPlugins); err != nil {
			return Workspace{}, err
		}
		if err := json.Unmarshal([]byte(workers), &role.WorkerAgents); err != nil {
			return Workspace{}, err
		}
		out.Roles = append(out.Roles, role)
	}
	if err := rows.Err(); err != nil {
		return Workspace{}, err
	}
	repos, err := tx.QueryContext(ctx, `SELECT id,name,path FROM project_repositories WHERE project_id=? ORDER BY name,id`, id)
	if err != nil {
		return Workspace{}, err
	}
	defer repos.Close()
	for repos.Next() {
		var repo Repository
		if err := repos.Scan(&repo.ID, &repo.Name, &repo.Path); err != nil {
			return Workspace{}, err
		}
		out.Repositories = append(out.Repositories, repo)
	}
	if err := repos.Err(); err != nil {
		return Workspace{}, err
	}
	apps, err := tx.QueryContext(ctx, `SELECT plugin_instance_id,added_at FROM project_app_bindings WHERE project_id=? ORDER BY added_at,plugin_instance_id`, id)
	if err != nil {
		return Workspace{}, err
	}
	defer apps.Close()
	for apps.Next() {
		var binding AppBinding
		if err := apps.Scan(&binding.PluginInstanceID, &binding.AddedAt); err != nil {
			return Workspace{}, err
		}
		out.Apps = append(out.Apps, binding)
	}
	if err := apps.Err(); err != nil {
		return Workspace{}, err
	}
	resources, err := tx.QueryContext(ctx, `SELECT resource_owner,resource_id,added_at FROM project_resource_bindings WHERE project_id=? ORDER BY resource_owner,resource_id`, id)
	if err != nil {
		return Workspace{}, err
	}
	defer resources.Close()
	for resources.Next() {
		var binding ResourceBinding
		if err := resources.Scan(&binding.Owner, &binding.ID, &binding.AddedAt); err != nil {
			return Workspace{}, err
		}
		out.Resources = append(out.Resources, binding)
	}
	if err := resources.Err(); err != nil {
		return Workspace{}, err
	}
	out.Materials, err = listMaterials(ctx, tx, id)
	if err != nil {
		return Workspace{}, err
	}
	if err := out.loadSources(ctx, tx, owner); err != nil {
		return Workspace{}, err
	}
	if out.Execution, err = loadExecution(ctx, tx, id); err != nil {
		return Workspace{}, err
	}
	for i := range out.Roles {
		role := &out.Roles[i]
		role.Models = out.Execution.bindings[role.ID]
	}
	return out, tx.Commit()
}

func (store *Store) ProjectApps(ctx context.Context, owner session.PersonalDataOwner, projectID string) ([]AppBinding, error) {
	if !validOwner(owner) || uuid.Validate(projectID) != nil {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT b.plugin_instance_id,b.added_at FROM projects p JOIN project_app_bindings b ON b.project_id=p.id WHERE `+owned+` AND p.id=? ORDER BY b.added_at,b.plugin_instance_id`, owner.Namespace, owner.Environment, owner.User, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []AppBinding{}
	for rows.Next() {
		var binding AppBinding
		if err := rows.Scan(&binding.PluginInstanceID, &binding.AddedAt); err != nil {
			return nil, err
		}
		items = append(items, binding)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		if err := store.ProjectExists(ctx, owner, projectID, true); err != nil {
			return nil, err
		}
	}
	return items, nil
}

func (store *Store) Apply(ctx context.Context, owner session.PersonalDataOwner, projectID, action, objectID string, change Change) (string, error) {
	return store.apply(ctx, owner, projectID, action, objectID, change, nil)
}

func changeDigest(projectID, action, objectID string, change Change) ([32]byte, error) {
	identity := []any{projectID, action, objectID, change}
	if action == "upload" {
		identity = append(identity, change.uploadSize)
	}
	if (action == "roles" || action == "extensions") && (change.Skills != nil || change.MCPConnections != nil || change.AgentPlugins != nil || change.WorkerAgents != nil) {
		identity = append(identity, change.Skills != nil, change.MCPConnections != nil, change.AgentPlugins != nil, change.WorkerAgents != nil)
	}
	data, err := json.Marshal(identity)
	return sha256.Sum256(data), err
}

func (store *Store) apply(ctx context.Context, owner session.PersonalDataOwner, projectID, action, objectID string, change Change, publish func() error) (string, error) {
	if (action == "clone" || action == "upload") != (publish != nil) {
		return "", ErrInvalid
	}
	if !validOwner(owner) || uuid.Validate(change.RequestID) != nil || change.Revision < 0 {
		return "", ErrInvalid
	}
	change.Name = strings.TrimSpace(change.Name)
	if change.Greeting != nil {
		greeting := strings.TrimSpace(*change.Greeting)
		if action != "roles" || utf8.RuneCountInString(greeting) > 240 || strings.ContainsAny(greeting, "\n\r\x00") {
			return "", ErrInvalid
		}
		change.Greeting = &greeting
	}
	if len(change.Description) > 8192 || len(change.Soul) > 65536 || utf8.RuneCountInString(change.Name) > 160 {
		return "", ErrInvalid
	}
	if action == "roles" || action == "extensions" {
		if err := normalizeRoleExtensions(&change); err != nil {
			return "", err
		}
	}
	digest, err := changeDigest(projectID, action, objectID, change)
	if err != nil {
		return "", err
	}
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var knownID string
	var previous []byte
	receiptErr := tx.QueryRowContext(ctx, `SELECT digest,project_id FROM project_receipts WHERE `+owned+` AND request=?`, owner.Namespace, owner.Environment, owner.User, change.RequestID).Scan(&previous, &knownID)
	if receiptErr == nil {
		if string(previous) != string(digest[:]) {
			return "", ErrConflict
		}
		return knownID, nil
	}
	if !errors.Is(receiptErr, sql.ErrNoRows) {
		return "", receiptErr
	}
	now := time.Now().UnixMilli()
	if action == "create" {
		if projectID != "" || change.Name == "" || change.Revision != 0 {
			return "", ErrInvalid
		}
		projectID = uuid.NewString()
		_, err = tx.ExecContext(ctx, `INSERT INTO projects(id,namespace,environment,actor,name,description,archived,revision,updated) VALUES (?,?,?,?,?,?,0,1,?)`, projectID, owner.Namespace, owner.Environment, owner.User, change.Name, change.Description, now)
		if err == nil {
			agents := change.WorkerAgents
			if agents == nil {
				agents = []string{NativeWorker}
			}
			if len(agents) != 1 || !slices.Contains(DevelopmentWorkers(), agents[0]) {
				return "", ErrInvalid
			}
			err = insertManager(ctx, tx, projectID, agents)
			if err == nil {
				_, err = tx.ExecContext(ctx, `INSERT INTO project_role_models SELECT project_id,role_id,'',?,'',0 FROM project_team WHERE project_id=? AND manager=1`, agents[0], projectID)
			}
		}
	} else {
		project, loadErr := loadProject(ctx, tx, owner, projectID)
		if loadErr != nil {
			return "", loadErr
		}
		if project.Revision != change.Revision {
			return "", ErrConflict
		}
		if project.Archived && action != "restore" && action != "resource-remove" && action != "app-remove" {
			return "", ErrArchived
		}
		switch action {
		case "execution":
			err = saveExecution(ctx, tx, projectID, change)
		case "extensions":
			err = applyExtensions(ctx, tx, projectID, change)
		case "remotes", "remote-remove", "local-remove", "cloud":
			err = applySource(ctx, tx, owner, projectID, action, objectID, change, now)
		case "materials":
			err = store.addMaterial(ctx, tx, projectID, "", change)
		case "revise":
			if objectID == "" || change.Material == nil || change.Material.Kind != "document" || len(change.PreviousDigest) != 64 {
				return "", ErrInvalid
			}
			err = store.addMaterial(ctx, tx, projectID, objectID, change)
			if err == nil {
				_, err = tx.ExecContext(ctx, `DELETE FROM project_answer_grants WHERE project_id=? AND document=?`, projectID, objectID)
			}
		case "upload":
			_, err = tx.ExecContext(ctx, `INSERT INTO project_materials(project_id,id,kind,name,address,digest,size) VALUES(?,?,'upload',?,'',?,?)`, projectID, change.RequestID, change.Name, objectID, change.uploadSize)
		case "archive", "restore":
			project.Archived = action == "archive"
			if project.Archived {
				if _, err = tx.ExecContext(ctx, `UPDATE project_questions SET invalidated=1 WHERE project_id=? AND receipt=''`, projectID); err != nil {
					return "", err
				}
			}
			_, err = tx.ExecContext(ctx, `DELETE FROM project_reply_grants WHERE route IN (SELECT id FROM project_channel_routes WHERE project_id=?)`, projectID)
			if err == nil {
				_, err = tx.ExecContext(ctx, `DELETE FROM project_answer_grants WHERE project_id=?`, projectID)
			}
		case "edit":
			if change.Name == "" {
				return "", ErrInvalid
			}
			project.Name, project.Description = change.Name, change.Description
		case "roles":
			grants := change.WorkerAgents
			if change.Models != nil && change.Greeting == nil && change.Name == "" && change.Soul == "" && change.WorkerAgents == nil && change.Skills == nil && change.AgentPlugins == nil && change.MCPConnections == nil && change.Avatar == nil && change.Disabled == nil {
				if err = roleEnabled(ctx, tx, projectID, objectID); err != nil {
					return "", err
				}
				err = saveRoleModels(ctx, tx, projectID, objectID, nil, change)
				break
			}
			if change.Name == "" || strings.TrimSpace(change.Soul) == "" || change.Avatar != nil && !validAvatar(*change.Avatar) {
				return "", ErrInvalid
			}
			var version int64
			var name, soul string
			if objectID == "" {
				objectID = CreatedRoleID(projectID, change.RequestID)
				if _, err = tx.ExecContext(ctx, `INSERT INTO project_team(project_id,role_id) VALUES(?,?)`, projectID, objectID); err != nil {
					return "", err
				}
			} else {
				err = tx.QueryRowContext(ctx, `SELECT version,name,soul FROM project_role_versions WHERE project_id=? AND id=? ORDER BY version DESC LIMIT 1`, projectID, objectID).Scan(&version, &name, &soul)
				if errors.Is(err, sql.ErrNoRows) {
					return "", ErrMissing
				}
				if err != nil {
					return "", err
				}
			}
			if change.Greeting != nil {
				if err = setRoleGreeting(ctx, tx, projectID, objectID, *change.Greeting); err != nil {
					return "", err
				}
			}
			if version > 0 {
				if (change.Avatar != nil || change.Greeting != nil || change.Models != nil) && name == change.Name && soul == change.Soul && change.Disabled == nil && change.Skills == nil && change.MCPConnections == nil && change.AgentPlugins == nil && change.WorkerAgents == nil {
					if change.Avatar != nil {
						err = workerChanged(tx.ExecContext(ctx, `UPDATE project_team SET avatar=? WHERE project_id=? AND role_id=?`, *change.Avatar, projectID, objectID))
					}
					if err == nil && change.Models != nil {
						err = saveRoleModels(ctx, tx, projectID, objectID, nil, change)
					}
					break
				}
				var skills, connections, plugins, workers string
				if err = tx.QueryRowContext(ctx, `SELECT skills,mcp_connections,agent_plugins,worker_agents FROM project_role_extensions WHERE project_id=? AND role_id=? AND version=?`, projectID, objectID, version).Scan(&skills, &connections, &plugins, &workers); err != nil {
					return "", err
				}
				if change.Skills == nil {
					if err = json.Unmarshal([]byte(skills), &change.Skills); err != nil {
						return "", err
					}
				}
				if change.MCPConnections == nil {
					if err = json.Unmarshal([]byte(connections), &change.MCPConnections); err != nil {
						return "", err
					}
				}
				if change.AgentPlugins == nil {
					if err = json.Unmarshal([]byte(plugins), &change.AgentPlugins); err != nil {
						return "", err
					}
				}
				if change.WorkerAgents == nil {
					if err = json.Unmarshal([]byte(workers), &change.WorkerAgents); err != nil {
						return "", err
					}
				}
			}
			if err = workerChanged(tx.ExecContext(ctx, `UPDATE project_team SET avatar=COALESCE(?,avatar),disabled=COALESCE(?,disabled) WHERE project_id=? AND role_id=? AND (manager=0 OR COALESCE(?,0)=0) AND (COALESCE(?,0)=0 OR NOT EXISTS(SELECT 1 FROM project_worker_runs WHERE project_id=? AND role_id=? AND ended=0))`, change.Avatar, change.Disabled, projectID, objectID, change.Disabled, change.Disabled, projectID, objectID)); err != nil {
				return "", err
			}
			if change.Skills == nil {
				change.Skills = []string{}
			}
			if change.MCPConnections == nil {
				change.MCPConnections = []MCPConnectionRef{}
			}
			if change.AgentPlugins == nil {
				change.AgentPlugins = []AgentPluginRef{}
			}
			if change.WorkerAgents == nil {
				// An omitted selection on creation uses the built-in Worker. An
				// explicit list, including an empty one, is the user's full choice.
				change.WorkerAgents = []string{NativeWorker}
			}
			if _, err = tx.ExecContext(ctx, `INSERT INTO project_role_versions(project_id,id,version,name,soul) VALUES(?,?,?,?,?)`, projectID, objectID, version+1, change.Name, change.Soul); err != nil {
				return "", err
			}
			var skillJSON, connectionJSON, pluginJSON, workerJSON []byte
			if skillJSON, err = json.Marshal(change.Skills); err != nil {
				return "", err
			}
			if connectionJSON, err = json.Marshal(change.MCPConnections); err != nil {
				return "", err
			}
			if pluginJSON, err = json.Marshal(change.AgentPlugins); err != nil {
				return "", err
			}
			if workerJSON, err = json.Marshal(change.WorkerAgents); err != nil {
				return "", err
			}
			_, err = tx.ExecContext(ctx, `INSERT INTO project_role_extensions(project_id,role_id,version,skills,mcp_connections,agent_plugins,worker_agents) VALUES(?,?,?,?,?,?,?)`, projectID, objectID, version+1, string(skillJSON), string(connectionJSON), string(pluginJSON), string(workerJSON))
			if err == nil {
				// Copying legacy grants into a new profile version does not confirm a Worker.
				if version == 0 {
					grants = change.WorkerAgents
				}
				err = saveRoleModels(ctx, tx, projectID, objectID, grants, change)
			}
		case "repositories", "clone":
			if change.Name == "" || !validRepoPath(change.Path) || action == "repositories" && objectID != "" {
				return "", ErrInvalid
			}
			if action == "clone" && objectID != "" {
				if err = workerChanged(tx.ExecContext(ctx, `DELETE FROM project_sources WHERE project_id=? AND id=? AND kind='remote' AND address=?`, projectID, objectID, change.RemoteURL)); err != nil {
					return "", err
				}
			}
			res, insertErr := tx.ExecContext(ctx, `INSERT INTO project_repositories(project_id,id,name,path) VALUES(?,?,?,?) ON CONFLICT(project_id,path) DO NOTHING`, projectID, uuid.NewString(), change.Name, change.Path)
			if insertErr != nil {
				return "", insertErr
			}
			if n, _ := res.RowsAffected(); n == 0 {
				return "", ErrConflict
			}
		case "apps":
			if objectID != "" || !appInstanceIDPattern.MatchString(change.PluginInstanceID) {
				return "", ErrInvalid
			}
			if _, err = tx.ExecContext(ctx, `INSERT INTO project_app_bindings(project_id,plugin_instance_id,added_at) VALUES(?,?,?)`, projectID, change.PluginInstanceID, now); err != nil {
				if strings.Contains(strings.ToLower(err.Error()), "unique") {
					return "", ErrConflict
				}
				return "", err
			}
		case "resources":
			if objectID != "" || !resourceOwnerPattern.MatchString(change.ResourceOwner) || !resourceIDPattern.MatchString(change.ResourceID) {
				return "", ErrInvalid
			}
			if change.ResourceOwner == "cloud" {
				var exists bool
				if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM project_cloud_resources WHERE namespace=? AND environment=? AND actor=? AND id=?)`, owner.Namespace, owner.Environment, owner.User, change.ResourceID).Scan(&exists); err != nil {
					return "", err
				}
				if !exists {
					return "", ErrMissing
				}
			}
			if _, err = tx.ExecContext(ctx, `INSERT INTO project_resource_bindings(resource_owner,resource_id,project_id,added_at) VALUES(?,?,?,?)`, change.ResourceOwner, change.ResourceID, projectID, now); err != nil {
				if strings.Contains(strings.ToLower(err.Error()), "unique") {
					return "", ErrConflict
				}
				return "", err
			}
		case "resource-remove":
			if objectID != "" || !resourceOwnerPattern.MatchString(change.ResourceOwner) || !resourceIDPattern.MatchString(change.ResourceID) {
				return "", ErrInvalid
			}
			res, removeErr := tx.ExecContext(ctx, `DELETE FROM project_resource_bindings WHERE project_id=? AND resource_owner=? AND resource_id=?`, projectID, change.ResourceOwner, change.ResourceID)
			if removeErr != nil {
				return "", removeErr
			}
			if count, affectedErr := res.RowsAffected(); affectedErr != nil {
				return "", affectedErr
			} else if count != 1 {
				return "", ErrMissing
			}
		case "app-remove":
			if !appInstanceIDPattern.MatchString(objectID) || change.PluginInstanceID != "" {
				return "", ErrInvalid
			}
			res, removeErr := tx.ExecContext(ctx, `DELETE FROM project_app_bindings WHERE project_id=? AND plugin_instance_id=?`, projectID, objectID)
			if removeErr != nil {
				return "", removeErr
			}
			if count, affectedErr := res.RowsAffected(); affectedErr != nil {
				return "", affectedErr
			} else if count != 1 {
				return "", ErrMissing
			}
		default:
			return "", ErrInvalid
		}
		if err != nil {
			return "", err
		}
		if project.Archived {
			if _, err := tx.ExecContext(ctx, "UPDATE project_development_grants SET revoked=? WHERE project_id=? AND revoked=0", now, projectID); err != nil {
				return "", err
			}
		}
		_, err = tx.ExecContext(ctx, `UPDATE projects SET name=?,description=?,archived=?,revision=revision+1,updated=? WHERE id=?`, project.Name, project.Description, project.Archived, now, projectID)
	}
	if err != nil {
		return "", err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO project_receipts(namespace,environment,actor,request,digest,project_id) VALUES(?,?,?,?,?,?)`, owner.Namespace, owner.Environment, owner.User, change.RequestID, digest[:], projectID)
	if err != nil {
		return "", err
	}
	if publish != nil {
		if err := publish(); err != nil {
			return "", err
		}
	}
	return projectID, tx.Commit()
}

func (store *Store) ProjectsForResource(ctx context.Context, owner session.PersonalDataOwner, resourceOwner, resourceID string) ([]Project, error) {
	if !validOwner(owner) || !resourceOwnerPattern.MatchString(resourceOwner) || !resourceIDPattern.MatchString(resourceID) {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT p.`+strings.ReplaceAll(fields, ",", ",p.")+` FROM projects p JOIN project_resource_bindings b ON b.project_id=p.id WHERE p.namespace=? AND p.environment=? AND p.actor=? AND b.resource_owner=? AND b.resource_id=? ORDER BY p.archived,p.updated DESC,p.id`, owner.Namespace, owner.Environment, owner.User, resourceOwner, resourceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Project{}
	for rows.Next() {
		project, err := scan(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, project)
	}
	return items, rows.Err()
}

func (store *Store) ProjectsForApp(ctx context.Context, owner session.PersonalDataOwner, pluginInstanceID string) ([]Project, error) {
	if !validOwner(owner) || !appInstanceIDPattern.MatchString(pluginInstanceID) {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT p.`+strings.ReplaceAll(fields, ",", ",p.")+` FROM projects p JOIN project_app_bindings b ON b.project_id=p.id WHERE p.namespace=? AND p.environment=? AND p.actor=? AND b.plugin_instance_id=? ORDER BY p.archived,p.updated DESC,p.id`, owner.Namespace, owner.Environment, owner.User, pluginInstanceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Project{}
	for rows.Next() {
		project, err := scan(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, project)
	}
	return items, rows.Err()
}
