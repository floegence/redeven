package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"slices"

	"github.com/floegence/redeven/internal/session"
)

var schemaV12 = func() map[string]string {
	current := maps.Clone(schemaV11)
	current["project_extensions"] = `CREATE TABLE project_extensions(project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id),skills TEXT NOT NULL,mcp_connections TEXT NOT NULL,agent_plugins TEXT NOT NULL)`
	current["project_resource_guides"] = `CREATE TABLE project_resource_guides(id TEXT PRIMARY KEY NOT NULL REFERENCES project_cloud_resources(id) ON DELETE CASCADE,guide TEXT NOT NULL)`
	return current
}()

func createExtensions(tx *sql.Tx) error {
	for _, name := range []string{"project_extensions", "project_resource_guides"} {
		if _, err := tx.Exec(schema[name]); err != nil {
			return err
		}
	}
	return nil
}

type Extensions struct {
	Skills         []string           `json:"skills"`
	MCPConnections []MCPConnectionRef `json:"mcp_connections"`
	AgentPlugins   []AgentPluginRef   `json:"agent_plugins"`
}

func loadExtensions(ctx context.Context, tx *sql.Tx, project string) (Extensions, error) {
	var skills, servers, plugins string
	err := tx.QueryRowContext(ctx, `SELECT skills,mcp_connections,agent_plugins FROM project_extensions WHERE project_id=?`, project).Scan(&skills, &servers, &plugins)
	if errors.Is(err, sql.ErrNoRows) {
		return Extensions{[]string{}, []MCPConnectionRef{}, []AgentPluginRef{}}, nil
	}
	if err != nil {
		return Extensions{}, err
	}
	role, err := decodeRoleExtensions(skills, servers, plugins, "[]")
	return Extensions{role.Skills, role.MCPConnections, role.AgentPlugins}, err
}

func applyExtensions(ctx context.Context, tx *sql.Tx, project string, change Change) error {
	if change.WorkerAgents != nil || change.Skills == nil && change.MCPConnections == nil && change.AgentPlugins == nil {
		return ErrInvalid
	}
	current, err := loadExtensions(ctx, tx, project)
	if err != nil {
		return err
	}
	if change.Skills != nil {
		current.Skills = change.Skills
	}
	if change.MCPConnections != nil {
		current.MCPConnections = change.MCPConnections
	}
	if change.AgentPlugins != nil {
		current.AgentPlugins = change.AgentPlugins
	}
	skills, _ := json.Marshal(current.Skills)
	servers, _ := json.Marshal(current.MCPConnections)
	plugins, _ := json.Marshal(current.AgentPlugins)
	_, err = tx.ExecContext(ctx, `INSERT INTO project_extensions(project_id,skills,mcp_connections,agent_plugins) VALUES(?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET skills=excluded.skills,mcp_connections=excluded.mcp_connections,agent_plugins=excluded.agent_plugins`, project, string(skills), string(servers), string(plugins))
	return err
}

func (binding *ThreadBinding) inherit(shared Role) {
	for _, skill := range shared.Skills {
		if !slices.Contains(binding.RoleSkills, skill) {
			binding.RoleSkills = append(binding.RoleSkills, skill)
		}
	}
	for _, server := range shared.MCPConnections {
		if !slices.ContainsFunc(binding.RoleMCP, func(ref MCPConnectionRef) bool { return ref.ID == server.ID }) {
			binding.RoleMCP = append(binding.RoleMCP, server)
		}
	}
	for _, plugin := range shared.AgentPlugins {
		if !slices.ContainsFunc(binding.RolePlugins, func(ref AgentPluginRef) bool { return ref.ID == plugin.ID }) {
			binding.RolePlugins = append(binding.RolePlugins, plugin)
		}
	}
}

type ResourceGuide struct {
	ID       string `json:"resource_id"`
	Name     string `json:"name"`
	Kind     string `json:"kind"`
	Provider string `json:"provider,omitempty"`
	Region   string `json:"region,omitempty"`
	Console  string `json:"console_url,omitempty"`
	Target   string `json:"target,omitempty"`
	Guide    string `json:"instructions,omitempty"`
}

func (store *Store) WorkerResourceGuide(ctx context.Context, owner session.PersonalDataOwner, project, id string) (ResourceGuide, error) {
	if id == "" || store.ProjectExists(ctx, owner, project, false) != nil {
		return ResourceGuide{}, ErrInvalid
	}
	guides, err := store.resourceGuides(ctx, owner, project, id, 0)
	if err != nil {
		return ResourceGuide{}, err
	}
	if len(guides) != 1 {
		return ResourceGuide{}, ErrMissing
	}
	return guides[0], nil
}

func (store *Store) ResourceGuides(ctx context.Context, owner session.PersonalDataOwner, project string, offset int) ([]ResourceGuide, error) {
	return store.resourceGuides(ctx, owner, project, "", offset)
}

func (store *Store) resourceGuides(ctx context.Context, owner session.PersonalDataOwner, project, id string, offset int) ([]ResourceGuide, error) {
	if !validOwner(owner) || offset < 0 {
		return nil, ErrInvalid
	}
	rows, err := store.db.QueryContext(ctx, `SELECT resource.id,resource.name,resource.kind,resource.provider,resource.region,resource.console_url,COALESCE(connection.target,''),COALESCE(notes.guide,'') FROM projects p
		JOIN project_resource_bindings link ON link.project_id=p.id AND link.resource_owner='cloud'
		JOIN project_cloud_resources resource ON resource.id=link.resource_id AND resource.namespace=p.namespace AND resource.environment=p.environment AND resource.actor=p.actor
		LEFT JOIN project_connections connection ON connection.id=resource.id LEFT JOIN project_resource_guides notes ON notes.id=resource.id
		WHERE p.id=? AND p.namespace=? AND p.environment=? AND p.actor=? AND p.archived=0 AND (?='' OR resource.id=?) ORDER BY notes.guide IS NULL,resource.name,resource.id LIMIT 5 OFFSET ?`, project, owner.Namespace, owner.Environment, owner.User, id, id, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	guides := []ResourceGuide{}
	for rows.Next() {
		var guide ResourceGuide
		if err := rows.Scan(&guide.ID, &guide.Name, &guide.Kind, &guide.Provider, &guide.Region, &guide.Console, &guide.Target, &guide.Guide); err != nil {
			return nil, err
		}
		guides = append(guides, guide)
	}
	return guides, rows.Err()
}
