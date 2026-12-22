package ai

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"

	"github.com/floegence/floret/v7/identity"
	flruntime "github.com/floegence/floret/v7/runtime"
	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/projects"
	"github.com/floegence/redeven/internal/session"
)

var ErrProjectThreadScope = errors.New("project Redi thread scope is invalid")

type ProjectThreadDirectory interface {
	ProjectExists(context.Context, session.PersonalDataOwner, string, bool) error
	ProjectRepository(context.Context, session.PersonalDataOwner, string, string) (bool, error)
	PrepareThread(context.Context, session.PersonalDataOwner, string, string, int64, string, []byte) error
	BindThread(context.Context, session.PersonalDataOwner, string, string, int64, string, string) error
	Thread(context.Context, session.PersonalDataOwner, string) (projects.ThreadBinding, bool, error)
	ThreadPage(context.Context, session.PersonalDataOwner, string, int, string) (projects.ThreadPage, error)
	ThreadAssignments(context.Context, []string) (map[string]projects.ThreadBinding, error)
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

func (s *Service) checkProjectFork(ctx context.Context, db *threadstore.Store, sourceID string) error {
	if _, scoped := projectThreadScope(ctx); scoped {
		return ErrProjectThreadScope
	}
	if s.projectThreads == nil {
		return nil
	}
	root, err := db.OwnerRoot(ctx, sourceID)
	if err != nil {
		return err
	}
	assignments, err := s.projectThreads.ThreadAssignments(ctx, []string{root})
	if err != nil {
		return err
	}
	if _, found := assignments[root]; found {
		return sql.ErrNoRows
	}
	return nil
}

func (s *Service) retireUnusedRoleDrafts(ctx context.Context) error {
	store, ok := s.projectThreads.(*projects.Store)
	if !ok || store == nil || s.temporaryParent != nil {
		return nil
	}
	return store.RetireUnusedRoleDrafts(ctx, func(owner session.PersonalDataOwner, thread string) (bool, error) {
		unused, err := s.threadsDB.UnusedProjectRoot(ctx, owner.Environment, owner.Namespace, thread)
		if err != nil || !unused {
			return false, err
		}
		if err := s.requireEndpointThreadAuthority(ctx, owner.Environment, thread); err != nil {
			return false, err
		}
		id := identity.ThreadID(thread)
		summary, err := threadSummaryFromRuntime(ctx, s.threadRuntime, id)
		if errors.Is(err, flruntime.ErrThreadDeleted) {
			return true, s.deleteThreadFilesAndProductData(ctx, owner.Environment, thread)
		}
		if err != nil || summary.ID != id || summary.ParentThreadID != "" || summary.Title != "" || summary.TitleGeneration != 0 || summary.ForkMode != "" {
			return false, err
		}
		view, err := s.threadRuntime.View(ctx, id)
		if err != nil || view.ThreadID != id || view.ViewVersion != 1 || view.Activity != flruntime.ThreadActivityIdle || view.LastOutcome != nil ||
			view.TurnID != "" || view.RunID != "" || len(view.Turns)+len(view.Items)+len(view.Queue)+len(view.Interactions)+len(view.RestoredInputs) != 0 {
			return false, err
		}
		children, err := s.threadRuntime.List(ctx, flruntime.ThreadScope{ParentID: &id})
		if err != nil || len(children) != 0 {
			return false, err
		}
		root, err := openTaskFileRoot(s.stateDir, thread, false)
		if err != nil {
			return false, err
		}
		defer root.Close()
		if err := verifyThreadWorkspaceOwner(root, thread); err != nil {
			return false, err
		}
		entries, err := fs.ReadDir(root.FS(), ".")
		if err != nil || len(entries) != 2 {
			return false, err
		}
		scratch, err := fs.ReadDir(root.FS(), "scratch")
		if err != nil || len(scratch) != 0 {
			return false, err
		}
		if err := s.threadRuntime.Delete(ctx, flruntime.DeleteThreadInput{ThreadID: id, RequestKey: flruntime.RequestKey("delete:" + thread)}); err != nil {
			return false, err
		}
		return true, s.deleteThreadFilesAndProductData(ctx, owner.Environment, thread)
	})
}
