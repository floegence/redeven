package ai

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

var ErrProjectThreadScope = errors.New("project Redi thread scope is invalid")

type ProjectThreadBinding struct {
	Delivery    bool
	Manager     bool
	Disabled    bool
	WorkItemID  string
	ProjectID   string
	RoleID      string
	RoleName    string
	RoleSoul    string
	RoleVersion int64
	RoleSkills  []string
	RoleMCP     []ProjectMCPConnectionRef
	RolePlugins []ProjectAgentPluginRef
	RoleWorkers []string
	ThreadID    string
	Archived    bool
	Namespace   string
	Environment string
	Actor       string
}

type ProjectMCPConnectionRef struct {
	ID       string
	Revision int64
}

type ProjectAgentPluginRef struct {
	ID       string
	Revision int64
}

type ProjectThreadPage struct {
	Threads    []ProjectThreadBinding
	NextCursor string
}

type ProjectThreadDirectory interface {
	ProjectExists(context.Context, session.PersonalDataOwner, string, bool) error
	ProjectRepository(context.Context, session.PersonalDataOwner, string, string) (bool, error)
	PrepareThread(context.Context, session.PersonalDataOwner, string, string, int64, string, []byte) error
	BindThread(context.Context, session.PersonalDataOwner, string, string, int64, string, string) error
	Thread(context.Context, session.PersonalDataOwner, string) (ProjectThreadBinding, bool, error)
	ThreadPage(context.Context, session.PersonalDataOwner, string, int, string) (ProjectThreadPage, error)
	ThreadAssignments(context.Context, []string) (map[string]ProjectThreadBinding, error)
}

type projectScopeContext struct {
	ProjectID string
	Owner     session.PersonalDataOwner
}

type projectScopeKey struct{}
type projectThreadCreateScope struct {
	ProjectID   string
	RoleID      string
	RoleVersion int64
	RequestID   string
	Digest      []byte
}

type projectThreadCreateScopeKey struct{}

func WithProjectScope(ctx context.Context, projectID string, owner session.PersonalDataOwner) context.Context {
	return context.WithValue(ctxOrBackground(ctx), projectScopeKey{}, projectScopeContext{ProjectID: projectID, Owner: owner})
}

func ProjectScope(ctx context.Context) (string, bool) {
	scope, ok := projectThreadScope(ctx)
	return scope.ProjectID, ok
}

func projectThreadScope(ctx context.Context) (projectScopeContext, bool) {
	if ctx == nil {
		return projectScopeContext{}, false
	}
	scope, ok := ctx.Value(projectScopeKey{}).(projectScopeContext)
	return scope, ok && scope.ProjectID != ""
}

func WithProjectThreadCreation(ctx context.Context, projectID, roleID string, roleVersion int64, requestID string, digest []byte) context.Context {
	return context.WithValue(ctxOrBackground(ctx), projectThreadCreateScopeKey{}, projectThreadCreateScope{ProjectID: projectID, RoleID: roleID, RoleVersion: roleVersion, RequestID: requestID, Digest: append([]byte(nil), digest...)})
}

func projectThreadCreation(ctx context.Context) (projectThreadCreateScope, bool) {
	if ctx == nil {
		return projectThreadCreateScope{}, false
	}
	scope, ok := ctx.Value(projectThreadCreateScopeKey{}).(projectThreadCreateScope)
	return scope, ok && scope.ProjectID != "" && scope.RoleID != "" && scope.RoleVersion > 0 && scope.RequestID != "" && len(scope.Digest) == 32
}

// A fork is a new root. Resolve its authority from the source before Floret
// creates it, then bind the destination before making its settings visible.
func (s *Service) prepareProjectFork(ctx context.Context, meta *session.Meta, db *threadstore.Store, source *threadstore.ThreadSettings, req ForkThreadRequest) (*ProjectThreadBinding, error) {
	scope, scoped := projectThreadScope(ctx)
	if !scoped {
		if s.projectThreads == nil {
			return nil, nil
		}
		root, err := db.OwnerRoot(ctx, source.ThreadID)
		if err != nil {
			return nil, err
		}
		assignments, err := s.projectThreads.ThreadAssignments(ctx, []string{root})
		if err != nil {
			return nil, err
		}
		if _, found := assignments[root]; found {
			return nil, sql.ErrNoRows
		}
		return nil, nil
	}
	if s.projectThreads == nil || scope.Owner != meta.PersonalOwner() || source.ParentThreadID != "" || req.sideThread || req.pluginConversationID != "" {
		return nil, ErrProjectThreadScope
	}
	binding, found, err := s.projectThreads.Thread(ctx, scope.Owner, source.ThreadID)
	if err != nil {
		return nil, err
	}
	if !found || binding.ProjectID != scope.ProjectID || binding.Archived || binding.Disabled {
		return nil, sql.ErrNoRows
	}
	intent, err := json.Marshal([]string{"fork", source.ThreadID, strings.TrimSpace(req.SourceItemID), strings.TrimSpace(req.Title)})
	if err != nil {
		return nil, err
	}
	digest := sha256.Sum256(intent)
	ctx = projects.WithWorkItemCreation(ctx, binding.WorkItemID)
	if err := s.projectThreads.PrepareThread(ctx, scope.Owner, binding.ProjectID, binding.RoleID, binding.RoleVersion, strings.TrimSpace(req.ClientRequestID), digest[:]); err != nil {
		return nil, err
	}
	return &binding, nil
}
