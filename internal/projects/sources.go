package projects

import (
	"context"
	"database/sql"
	"maps"
	"net/url"
	"strings"
	"unicode"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

var schemaV10 = func() map[string]string {
	current := maps.Clone(schemaV9)
	current["project_sources"] = `CREATE TABLE project_sources(project_id TEXT NOT NULL REFERENCES projects(id),id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('remote','file','directory')),name TEXT NOT NULL,address TEXT NOT NULL,UNIQUE(project_id,kind,address))`
	current["project_cloud_resources"] = `CREATE TABLE project_cloud_resources(namespace TEXT NOT NULL,environment TEXT NOT NULL,actor TEXT NOT NULL,id TEXT PRIMARY KEY,kind TEXT NOT NULL,name TEXT NOT NULL,provider TEXT NOT NULL,region TEXT NOT NULL,console_url TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),UNIQUE(namespace,environment,actor,kind,name,provider,region))`
	return current
}()

func createSources(tx *sql.Tx) error {
	for _, table := range []string{"project_sources", "project_cloud_resources"} {
		if _, err := tx.Exec(schema[table]); err != nil {
			return err
		}
	}
	return nil
}

type RemoteRepository struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	URL  string `json:"url"`
}

type CloudInput struct {
	Guide    string `json:"instructions,omitempty"`
	Kind     string `json:"kind"`
	Provider string `json:"provider"`
	Region   string `json:"region"`
	Console  string `json:"console_url"`
	Revision int64  `json:"revision"`
}

type CloudResource struct {
	CloudInput
	Connection *ConnectionSummary `json:"connection,omitempty"`
	ID         string             `json:"id"`
	Name       string             `json:"name"`
}

func (workspace *Workspace) loadSources(ctx context.Context, tx *sql.Tx, owner session.PersonalDataOwner) error {
	workspace.Remotes = []RemoteRepository{}
	workspace.Cloud = []CloudResource{}
	rows, err := tx.QueryContext(ctx, `SELECT id,kind,name,address FROM project_sources WHERE project_id=? ORDER BY name,id`, workspace.Project.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var item Material
		if err := rows.Scan(&item.ID, &item.Kind, &item.Name, &item.Path); err != nil {
			return err
		}
		if item.Kind == "remote" {
			workspace.Remotes = append(workspace.Remotes, RemoteRepository{ID: item.ID, Name: item.Name, URL: item.Path})
		} else {
			workspace.Materials = append(workspace.Materials, item)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	resources, err := tx.QueryContext(ctx, `SELECT id,kind,name,provider,region,console_url,revision,COALESCE(driver,''),COALESCE(target,''),COALESCE(verified,0),COALESCE(guide,'') FROM project_cloud_resources LEFT JOIN project_connections USING(id) LEFT JOIN project_resource_guides USING(id) WHERE namespace=? AND environment=? AND actor=? ORDER BY name,id`, owner.Namespace, owner.Environment, owner.User)
	if err != nil {
		return err
	}
	defer resources.Close()
	for resources.Next() {
		var resource CloudResource
		var summary ConnectionSummary
		if err := resources.Scan(&resource.ID, &resource.Kind, &resource.Name, &resource.Provider, &resource.Region, &resource.Console, &resource.Revision, &summary.Driver, &summary.Target, &summary.Verified, &resource.Guide); err != nil {
			return err
		}
		if summary.Driver != "" {
			resource.Connection = &summary
		}
		workspace.Cloud = append(workspace.Cloud, resource)
	}
	return resources.Err()
}

func validSourceURL(raw string, repository bool) bool {
	parsed, err := url.Parse(raw)
	if err != nil || len(raw) > 4096 || parsed.Scheme != "https" || parsed.Hostname() == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.ForceQuery || strings.ContainsAny(raw, `\ `) {
		return false
	}
	return !repository || (strings.Trim(parsed.Path, "/") != "" && parsed.Fragment == "")
}

func insertSource(ctx context.Context, tx *sql.Tx, project, kind, name, address string) error {
	return workerChanged(tx.ExecContext(ctx, `INSERT INTO project_sources(project_id,id,kind,name,address) VALUES(?,?,?,?,?) ON CONFLICT(project_id,kind,address) DO NOTHING`, project, uuid.NewString(), kind, name, address))
}

func applySource(ctx context.Context, tx *sql.Tx, owner session.PersonalDataOwner, project, action, id string, change Change, now int64) error {
	switch action {
	case "remote-remove", "local-remove":
		if action == "local-remove" {
			result, err := tx.ExecContext(ctx, `DELETE FROM project_materials WHERE project_id=? AND id=?`, project, id)
			if err != nil {
				return err
			}
			if count, err := result.RowsAffected(); err != nil || count != 0 {
				return err
			}
		}
		return workerChanged(tx.ExecContext(ctx, `DELETE FROM project_sources WHERE project_id=? AND id=? AND (kind='remote')=?`, project, id, action == "remote-remove"))
	case "remotes":
		if id != "" || change.Name == "" || !validSourceURL(change.RemoteURL, true) {
			return ErrInvalid
		}
		return insertSource(ctx, tx, project, "remote", change.Name, change.RemoteURL)
	}
	data := change.Cloud
	if data == nil || change.Name == "" || len(data.Provider) > 160 || len(data.Region) > 160 || strings.IndexFunc(data.Provider+data.Region, unicode.IsControl) >= 0 || data.Console != "" && !validSourceURL(data.Console, false) {
		return ErrInvalid
	}
	switch data.Kind {
	case "server", "database", "middleware", "cdn", "dns", "storage", "kubernetes", "other":
	default:
		return ErrInvalid
	}
	guide := strings.TrimSpace(data.Guide)
	if len(guide) > 16384 || strings.ContainsRune(guide, 0) {
		return ErrInvalid
	}
	if id != "" {
		if err := workerChanged(tx.ExecContext(ctx, `UPDATE OR IGNORE project_cloud_resources SET kind=?,name=?,provider=?,region=?,console_url=?,revision=revision+1 WHERE id=? AND namespace=? AND environment=? AND actor=? AND revision=? AND NOT EXISTS(SELECT 1 FROM project_connections WHERE id=project_cloud_resources.id) AND EXISTS(SELECT 1 FROM project_resource_bindings WHERE resource_owner='cloud' AND resource_id=? AND project_id=?)`, data.Kind, change.Name, data.Provider, data.Region, data.Console, id, owner.Namespace, owner.Environment, owner.User, data.Revision, id, project)); err != nil {
			return err
		}
	} else {
		if data.Revision != 0 {
			return ErrInvalid
		}
		id = uuid.NewString()
		if err := workerChanged(tx.ExecContext(ctx, `INSERT INTO project_cloud_resources(namespace,environment,actor,id,kind,name,provider,region,console_url,revision) VALUES(?,?,?,?,?,?,?,?,?,1) ON CONFLICT DO NOTHING`, owner.Namespace, owner.Environment, owner.User, id, data.Kind, change.Name, data.Provider, data.Region, data.Console)); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO project_resource_bindings(resource_owner,resource_id,project_id,added_at) VALUES('cloud',?,?,?)`, id, project, now); err != nil {
			return err
		}
	}
	if guide == "" {
		_, err := tx.ExecContext(ctx, `DELETE FROM project_resource_guides WHERE id=?`, id)
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO project_resource_guides(id,guide) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET guide=excluded.guide`, id, guide)
	return err
}
