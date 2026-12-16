package appserver

import (
	"net/http"
	"strings"

	"github.com/floegence/redeven/internal/automation"
)

// Both routes use the same authenticated management actions. A scoped request
// never dispatches to a general AI endpoint, even for unknown subpaths.
func (g *Server) handleExtensionAPI(w http.ResponseWriter, r *http.Request) bool {
	const global = "/_redeven_proxy/api/ai/"
	workflow := ""
	path, match := strings.CutPrefix(r.URL.Path, global)
	if !match {
		tail, ok := strings.CutPrefix(r.URL.Path, automationAPI+"/workflows/")
		if !ok {
			return false
		}
		id, rest, ok := strings.Cut(tail, "/extensions/")
		if !ok {
			return false
		}
		if id == "" || strings.Contains(id, "/") {
			http.NotFound(w, r)
			return true
		}
		workflow, path = id, rest
	}
	area, _, _ := strings.Cut(path, "/")
	operation := workflow == "" && (path == "extensions/query" || path == "extensions/change") && r.Method == http.MethodPost
	if !operation && area != "skills" && area != "agent-plugins" && area != "mcp" && !(workflow != "" && path == "tools" && r.Method == http.MethodGet) {
		if workflow == "" {
			return false
		}
		http.NotFound(w, r)
		return true
	}
	perm := requiredPermissionAdmin
	if (operation && path == "extensions/query") || (r.Method == http.MethodGet && path != "agent-plugins/operation") || (r.Method == http.MethodPost && path == "skills/reload") {
		perm = requiredPermissionRead
	}
	meta, ok := g.requirePermission(w, r, perm)
	if !ok {
		return true
	}
	projectIDs := r.Header.Values(projectScopeHeader)
	if workflow == "" && len(projectIDs) > 0 {
		writeAutomation(w, nil, automation.ErrNotFound)
		return true
	}
	if workflow != "" {
		owner, err := g.automationOwnerForRequest(r.Context(), meta, projectIDs)
		if err != nil {
			automationScopeHTTPError(w, err)
			return true
		}
		r = r.WithContext(automationProjectContext(r.Context(), owner))
		if owner.ProjectID != "" {
			if g.automation == nil {
				writeAutomation(w, nil, automation.ErrNotFound)
				return true
			}
			if r.Method != http.MethodGet {
				personal := meta.PersonalOwner()
				if err := g.projects.ProjectExists(r.Context(), personal, owner.ProjectID, false); err != nil {
					automationScopeHTTPError(w, err)
					return true
				}
			}
			if _, err := g.automation.Get(r.Context(), owner, workflow); err != nil {
				writeAutomation(w, nil, automation.ErrNotFound)
				return true
			}
		}
	}
	if g.aiProvider == nil {
		g.requireAIService(w, nil)
		return true
	}
	svc, ctx, _, release, err := g.aiProvider.AcquireAIService(r.Context())
	if release != nil {
		defer release()
	}
	if err != nil || svc == nil || ctx == nil || release == nil {
		g.requireAIService(w, nil)
		return true
	}
	r = r.Clone(ctx)
	w.Header().Set("Cache-Control", "no-store")
	if operation {
		g.handleExtensionOperation(w, r, svc, meta, strings.TrimPrefix(path, "extensions/"))
		return true
	}
	if workflow != "" {
		if g.automation == nil {
			writeAutomation(w, nil, automation.ErrNotFound)
			return true
		}
		if path == "tools" {
			tools, err := svc.WorkflowExtensionTools(ctx, meta, workflow)
			writeAutomation(w, tools, err)
			return true
		}
		svc, err = svc.WorkflowExtensions(ctx, meta, workflow)
		if err != nil {
			writeAutomation(w, nil, err)
			return true
		}
		r.URL.Path = global + path
	}
	g.dispatchExtensionAPI(w, r, svc, meta)
	return true
}
