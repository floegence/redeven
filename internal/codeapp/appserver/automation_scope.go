package appserver

import (
	"context"
	"errors"
	"net/http"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func (g *Server) automationOwnerForRequest(ctx context.Context, meta *session.Meta, projectIDs []string) (automation.Owner, error) {
	owner, err := automation.OwnerFromSession(meta)
	if err != nil {
		return automation.Owner{}, err
	}
	if len(projectIDs) == 0 {
		return owner, nil
	}
	if len(projectIDs) != 1 {
		return automation.Owner{}, automation.ErrInvalid
	}
	projectID := projectIDs[0]
	personal := meta.PersonalOwner()
	if uuid.Validate(projectID) != nil || personal.Namespace == "" || g.projects == nil {
		return automation.Owner{}, automation.ErrNotFound
	}
	owner.ProjectID = projectID
	owner.Namespace = personal.Namespace
	if err := g.projects.ProjectExists(ctx, personal, projectID, true); err != nil {
		return automation.Owner{}, err
	}
	return owner, nil
}

func automationProjectContext(ctx context.Context, owner automation.Owner) context.Context {
	if owner.ProjectID == "" {
		return ctx
	}
	return ai.WithProjectScope(ctx, owner.ProjectID, session.PersonalDataOwner{
		User: owner.User, Environment: owner.Environment, Namespace: owner.Namespace,
	})
}

func automationScopeHTTPError(w http.ResponseWriter, err error) {
	switch {
	case err == nil:
		return
	case errors.Is(err, projects.ErrArchived):
		writeJSON(w, http.StatusConflict, apiResp{OK: false, Error: "project is archived", ErrorCode: "PROJECT_ARCHIVED"})
	case err == automation.ErrInvalid:
		writeAutomation(w, nil, err)
	default:
		writeAutomation(w, nil, automation.ErrNotFound)
	}
}
