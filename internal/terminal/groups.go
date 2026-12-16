package terminal

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionrpc"
	"github.com/google/uuid"
)

type DeleteGroupResult struct {
	Revision         uint64   `json:"revision"`
	FailedSessionIDs []string `json:"failed_session_ids"`
}

func (m *Manager) EnablePersistentGroups(path string) error {
	if m == nil {
		return errors.New("nil terminal manager")
	}
	m.groupOperationMu.Lock()
	defer m.groupOperationMu.Unlock()
	if len(m.term.ListSessions()) != 0 {
		return errors.New("terminal group catalog must be configured before sessions are created")
	}
	catalog, err := openPersistentGroupCatalog(path, m.agentHomeAbs)
	if err != nil {
		return err
	}
	previous := m.groupCatalog
	m.groupCatalog = catalog
	if previous != nil {
		_ = previous.Close()
	}
	return nil
}

func (m *Manager) GroupCatalogSnapshot() GroupCatalogSnapshot {
	if m == nil || m.groupCatalog == nil {
		return GroupCatalogSnapshot{}
	}
	return m.groupCatalog.Snapshot()
}

func (m *Manager) GroupCatalogSnapshotForProject(projectID string) GroupCatalogSnapshot {
	snapshot := m.GroupCatalogSnapshot()
	projectID = strings.TrimSpace(projectID)
	groups := make([]Group, 0, len(snapshot.Groups))
	for _, group := range snapshot.Groups {
		if group.ProjectID == projectID {
			groups = append(groups, group)
		}
	}
	snapshot.Groups = groups
	snapshot.ProjectID = projectID
	return snapshot
}

func (m *Manager) requireGroupProjectScope(groupID string, projectID string) error {
	group, ok := m.groupCatalog.Group(strings.TrimSpace(groupID))
	if !ok || group.ProjectID != strings.TrimSpace(projectID) {
		return ErrTerminalGroupNotFound
	}
	return nil
}

func (m *Manager) requireSessionProjectScope(sessionID string, projectID string) error {
	groupID := m.sessionGroupID(sessionID)
	if groupID == "" {
		return ErrSessionNotFound
	}
	return m.requireGroupProjectScope(groupID, projectID)
}

func (m *Manager) CreateGroup(name string, defaultWorkingDir string) (GroupCatalogSnapshot, Group, error) {
	return m.createGroup(name, defaultWorkingDir, "", false, false, true)
}

var errUnknownLauncher = errors.New("unsupported terminal group launcher")
var groupAgents = []string{"pi", "codex", "claude", "opencode"}

func validGroupLauncher(launcher string) bool {
	return launcher == "" || slices.Contains(groupAgents, launcher)
}

func supportsGroupAgentLabels(launcher string) bool {
	return validGroupLauncher(launcher)
}

func (m *Manager) createGroup(name string, defaultWorkingDir string, launcher string, labels, preview, scoped bool, naming ...bool) (GroupCatalogSnapshot, Group, error) {
	return m.createGroupForProject("", name, defaultWorkingDir, launcher, labels, preview, scoped, naming...)
}

func (m *Manager) createGroupForProject(projectID, name string, defaultWorkingDir string, launcher string, labels, preview, scoped bool, naming ...bool) (GroupCatalogSnapshot, Group, error) {
	projectID = strings.TrimSpace(projectID)
	if projectID != "" && uuid.Validate(projectID) != nil {
		return GroupCatalogSnapshot{}, Group{}, errors.New("invalid project scope")
	}
	agent, shell := splitGroupChoice(launcher)
	if !validGroupLauncher(agent) {
		return GroupCatalogSnapshot{}, Group{}, errUnknownLauncher
	}
	if m == nil || m.groupCatalog == nil {
		return GroupCatalogSnapshot{}, Group{}, errors.New("terminal group catalog is unavailable")
	}
	resolved, err := m.resolveGroupWorkingDir(defaultWorkingDir)
	if err != nil {
		return GroupCatalogSnapshot{}, Group{}, terminalGroupWorkingDirError(err)
	}
	m.groupOperationMu.Lock()
	if agent != "" {
		if _, err := resolveGroupAgent(agent); err != nil {
			m.groupOperationMu.Unlock()
			return GroupCatalogSnapshot{}, Group{}, err
		}
	}
	if shell != "" {
		if _, err := m.resolveGroupShell(shell); err != nil {
			m.groupOperationMu.Unlock()
			return GroupCatalogSnapshot{}, Group{}, err
		}
	}
	snapshot, group, err := m.groupCatalog.createForProject(projectID, name, resolved, launcher, labels, preview, scoped, naming...)
	m.groupOperationMu.Unlock()
	if err != nil {
		return GroupCatalogSnapshot{}, Group{}, err
	}
	m.broadcastGroupCatalogChanged("created", group.ID, "", snapshot.Revision)
	return snapshot, group, nil
}

func (m *Manager) UpdateGroup(groupID string, name *string, defaultWorkingDir *string) (GroupCatalogSnapshot, Group, error) {
	return m.updateGroup(groupID, name, defaultWorkingDir, nil, nil, nil, true)
}

func (m *Manager) updateGroup(groupID string, name *string, defaultWorkingDir *string, launcher *string, labels, preview *bool, scoped bool, naming ...*bool) (GroupCatalogSnapshot, Group, error) {
	return m.updateGroupClient(groupID, name, defaultWorkingDir, launcher, labels, preview, scoped, true, naming...)
}

func (m *Manager) updateGroupClient(groupID string, name *string, defaultWorkingDir *string, launcher *string, labels, preview *bool, scoped, aware bool, naming ...*bool) (GroupCatalogSnapshot, Group, error) {
	if m == nil || m.groupCatalog == nil {
		return GroupCatalogSnapshot{}, Group{}, errors.New("terminal group catalog is unavailable")
	}
	if name == nil && defaultWorkingDir == nil && launcher == nil && labels == nil && preview == nil && (len(naming) == 0 || naming[0] == nil) {
		return GroupCatalogSnapshot{}, Group{}, errors.New("group update is empty")
	}
	var resolvedWorkingDir *string
	if defaultWorkingDir != nil {
		resolved, err := m.resolveGroupWorkingDir(*defaultWorkingDir)
		if err != nil {
			return GroupCatalogSnapshot{}, Group{}, terminalGroupWorkingDirError(err)
		}
		resolvedWorkingDir = &resolved
	}
	m.groupOperationMu.Lock()
	defer m.groupOperationMu.Unlock()
	current, ok := m.groupCatalog.Group(groupID)
	if !ok {
		return GroupCatalogSnapshot{}, Group{}, ErrTerminalGroupNotFound
	}
	if !aware && name != nil && *name == current.forClient(scoped, false).Name {
		name = nil
	}
	if launcher != nil {
		agent, shell := splitGroupChoice(*launcher)
		if !validGroupLauncher(agent) {
			return GroupCatalogSnapshot{}, Group{}, errUnknownLauncher
		}
		if agent != "" && agent != current.Launcher {
			if _, err := resolveGroupAgent(agent); err != nil {
				return GroupCatalogSnapshot{}, Group{}, err
			}
		}
		if shell != "" && shell != current.Shell {
			if _, err := m.resolveGroupShell(shell); err != nil {
				return GroupCatalogSnapshot{}, Group{}, err
			}
		}
		if !aware && current.Shell != "" && *launcher == "" {
			launcher = nil
		}
	}
	snapshot, group, err := m.groupCatalog.update(strings.TrimSpace(groupID), name, resolvedWorkingDir, launcher, labels, preview, scoped, naming...)
	if err != nil {
		return GroupCatalogSnapshot{}, Group{}, err
	}
	if current.ClaudeNaming != group.ClaudeNaming {
		m.refreshClaudeNaming(group.ID, "", group.ClaudeNaming)
	}
	m.broadcastGroupCatalogChanged("updated", group.ID, "", snapshot.Revision)
	return snapshot, group, nil
}

func (m *Manager) ReorderGroup(groupID string, beforeGroupID string) (GroupCatalogSnapshot, error) {
	return m.ReorderGroupForProject(groupID, beforeGroupID, "")
}

func (m *Manager) ReorderGroupForProject(groupID string, beforeGroupID string, projectID string) (GroupCatalogSnapshot, error) {
	if m == nil || m.groupCatalog == nil {
		return GroupCatalogSnapshot{}, errors.New("terminal group catalog is unavailable")
	}
	m.groupOperationMu.Lock()
	previousRevision := m.groupCatalog.Snapshot().Revision
	snapshot, err := m.groupCatalog.ReorderForProject(groupID, beforeGroupID, projectID)
	m.groupOperationMu.Unlock()
	if err != nil {
		return GroupCatalogSnapshot{}, err
	}
	if snapshot.Revision > previousRevision {
		m.broadcastGroupCatalogChanged("reordered", strings.TrimSpace(groupID), "", snapshot.Revision)
	}
	return snapshot, nil
}

func (m *Manager) MoveSessionToGroup(sessionID string, groupID string) (uint64, error) {
	return m.MoveSessionToGroupForProject(sessionID, groupID, "")
}

func (m *Manager) MoveSessionToGroupForProject(sessionID string, groupID string, projectID string) (uint64, error) {
	if m == nil || m.groupCatalog == nil {
		return 0, errors.New("terminal group catalog is unavailable")
	}
	sessionID = strings.TrimSpace(sessionID)
	groupID = strings.TrimSpace(groupID)
	if sessionID == "" || groupID == "" {
		return 0, errors.New("session_id and group_id are required")
	}
	m.groupOperationMu.Lock()
	defer m.groupOperationMu.Unlock()
	target, ok := m.groupCatalog.Group(groupID)
	if !ok || target.ProjectID != strings.TrimSpace(projectID) {
		return 0, ErrTerminalGroupNotFound
	}
	if _, ok := m.term.GetSession(sessionID); !ok || m.sessionHidden(sessionID) {
		return 0, ErrSessionNotFound
	}
	m.mu.Lock()
	currentGroupID := m.sessionGroupIDs[sessionID]
	_, deleting := m.deletingGroupIDs[groupID]
	m.mu.Unlock()
	current, exists := m.groupCatalog.Group(currentGroupID)
	if !exists || current.ProjectID != strings.TrimSpace(projectID) {
		return 0, ErrTerminalGroupNotFound
	}
	if deleting {
		return 0, errors.New("terminal group is being deleted")
	}
	if currentGroupID == "" {
		return 0, errors.New("terminal session has no group assignment")
	}
	if currentGroupID == groupID {
		return m.groupCatalog.Snapshot().Revision, nil
	}
	revision, err := m.groupCatalog.AdvanceRevision()
	if err != nil {
		return 0, err
	}
	m.mu.Lock()
	m.sessionGroupIDs[sessionID] = groupID
	m.mu.Unlock()
	if group, ok := m.groupCatalog.Group(groupID); ok {
		m.refreshClaudeNaming(groupID, sessionID, group.ClaudeNaming)
	}
	m.broadcastGroupCatalogChanged("session_moved", groupID, sessionID, revision)
	return revision, nil
}

func (m *Manager) DeleteGroup(groupID string) (DeleteGroupResult, error) {
	return m.DeleteGroupForProject(groupID, "")
}

func (m *Manager) DeleteGroupForProject(groupID string, projectID string) (DeleteGroupResult, error) {
	if m == nil || m.groupCatalog == nil {
		return DeleteGroupResult{}, errors.New("terminal group catalog is unavailable")
	}
	groupID = strings.TrimSpace(groupID)
	if groupID == DefaultTerminalGroupID {
		return DeleteGroupResult{}, ErrDefaultTerminalGroupLocked
	}
	m.groupOperationMu.Lock()
	defer m.groupOperationMu.Unlock()
	group, ok := m.groupCatalog.Group(groupID)
	if !ok || group.ProjectID != strings.TrimSpace(projectID) {
		return DeleteGroupResult{}, ErrTerminalGroupNotFound
	}
	m.mu.Lock()
	m.deletingGroupIDs[groupID] = struct{}{}
	sessionIDs := make([]string, 0)
	for sessionID, assignedGroupID := range m.sessionGroupIDs {
		if assignedGroupID == groupID {
			sessionIDs = append(sessionIDs, sessionID)
		}
	}
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		delete(m.deletingGroupIDs, groupID)
		m.mu.Unlock()
	}()

	failed := closeTerminalGroupSessions(sessionIDs, func(sessionID string) error {
		return m.requestSessionDelete(sessionID, "", false, true)
	})
	snapshot, err := m.groupCatalog.Delete(groupID)
	if err != nil {
		return DeleteGroupResult{}, err
	}
	m.broadcastGroupCatalogChanged("deleted", groupID, "", snapshot.Revision)
	return DeleteGroupResult{Revision: snapshot.Revision, FailedSessionIDs: failed}, nil
}

func closeTerminalGroupSessions(sessionIDs []string, closeSession func(string) error) []string {
	failed := make([]string, 0)
	if len(sessionIDs) == 0 || closeSession == nil {
		return failed
	}
	const maxConcurrentCloses = 4
	semaphore := make(chan struct{}, maxConcurrentCloses)
	var wait sync.WaitGroup
	var mu sync.Mutex
	for _, current := range sessionIDs {
		sessionID := current
		wait.Add(1)
		go func() {
			defer wait.Done()
			semaphore <- struct{}{}
			err := closeSession(sessionID)
			<-semaphore
			if err != nil {
				mu.Lock()
				failed = append(failed, sessionID)
				mu.Unlock()
			}
		}()
	}
	wait.Wait()
	sort.Strings(failed)
	return failed
}

func (m *Manager) sessionGroupID(sessionID string) string {
	if m == nil {
		return ""
	}
	m.mu.Lock()
	groupID := m.sessionGroupIDs[strings.TrimSpace(sessionID)]
	m.mu.Unlock()
	return groupID
}

func terminalGroupWorkingDirError(err error) error {
	switch {
	case errors.Is(err, ErrTerminalGroupNotFound):
		return err
	case errors.Is(err, context.Canceled):
		return err
	default:
		return fmt.Errorf("invalid group default working directory: %w", err)
	}
}

func (m *Manager) resolveGroupWorkingDir(workingDir string) (string, error) {
	workingDir = strings.TrimSpace(workingDir)
	if workingDir == "" {
		return "", errors.New("group default working directory is required")
	}
	if !filepath.IsAbs(workingDir) {
		return "", errors.New("group default working directory must be absolute")
	}
	return m.resolveWorkingDir(workingDir)
}

func (m *Manager) broadcastGroupCatalogChanged(reason string, groupID string, sessionID string, revision uint64) {
	m.broadcastTerminalMetadata(TypeID_TERMINAL_GROUP_CATALOG_CHANGED, terminalGroupCatalogChangedPayload{
		Reason:    strings.TrimSpace(reason),
		GroupID:   strings.TrimSpace(groupID),
		SessionID: strings.TrimSpace(sessionID),
		Revision:  revision,
	})
}

func registerTerminalGroupRPCs(m *Manager, r *sessionrpc.Router, meta *session.Meta, gate *accessgate.Gate) {
	accessgate.RegisterTyped[terminalGroupListReq, terminalGroupListResp](r, TypeID_TERMINAL_GROUP_LIST, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalGroupListReq) (*terminalGroupListResp, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		projectID := ""
		if req != nil {
			projectID = req.ProjectID
		}
		if projectID != "" && uuid.Validate(projectID) != nil {
			return nil, &sessionrpc.Error{Code: 400, Message: "invalid project scope"}
		}
		if projectID != "" && !m.projectScopeAllowed(ctx, meta, projectID, true) {
			return nil, &sessionrpc.Error{Code: 404, Message: "project terminal scope not found"}
		}
		snapshot := m.GroupCatalogSnapshotForProject(projectID)
		resp := m.groupListResponse(snapshot, req != nil && req.ScopedNames, req != nil && req.ShellChoices)
		if resp.ShellInventory != nil && req.AgentChoices {
			resp.ShellInventory.InstalledAgents = installedGroupAgents()
		}
		return resp, nil
	})
	accessgate.RegisterTyped[terminalGroupCreateReq, terminalGroupMutationResp](r, TypeID_TERMINAL_GROUP_CREATE, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalGroupCreateReq) (*terminalGroupMutationResp, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		if req == nil {
			return nil, &sessionrpc.Error{Code: 400, Message: "invalid payload"}
		}
		if req.ProjectID != "" && !m.projectScopeAllowed(ctx, meta, req.ProjectID, false) {
			return nil, &sessionrpc.Error{Code: 404, Message: "project terminal scope not found"}
		}
		resolvedDir, resolveErr := m.resolveGroupWorkingDir(req.DefaultWorkingDir)
		if resolveErr != nil {
			return nil, terminalGroupRPCError(terminalGroupWorkingDirError(resolveErr))
		}
		if !m.projectWorkingDirectoryAllowed(ctx, meta, req.ProjectID, resolvedDir) {
			return nil, &sessionrpc.Error{Code: 403, Message: "working directory is outside the project repositories"}
		}
		choice, err := groupChoice(req.Launcher, req.Shell, req.ShellChoices)
		if err != nil {
			return nil, terminalGroupRPCError(err)
		}
		snapshot, group, err := m.createGroupForProject(req.ProjectID, req.Name, req.DefaultWorkingDir, choice, req.AgentLabels, req.AgentPreview, req.ScopedNames, req.ClaudeNaming)
		if err != nil {
			return nil, terminalGroupRPCError(err)
		}
		group = group.forClient(req.ScopedNames, req.ShellChoices)
		return &terminalGroupMutationResp{Revision: snapshot.Revision, Group: &group}, nil
	})
	accessgate.RegisterTyped[terminalGroupUpdateReq, terminalGroupMutationResp](r, TypeID_TERMINAL_GROUP_UPDATE, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalGroupUpdateReq) (*terminalGroupMutationResp, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		if req == nil {
			return nil, &sessionrpc.Error{Code: 400, Message: "invalid payload"}
		}
		if req.ProjectID != "" && !m.projectScopeAllowed(ctx, meta, req.ProjectID, false) {
			return nil, &sessionrpc.Error{Code: 404, Message: "project terminal scope not found"}
		}
		if req.DefaultWorkingDir != nil {
			resolvedDir, resolveErr := m.resolveGroupWorkingDir(*req.DefaultWorkingDir)
			if resolveErr != nil {
				return nil, terminalGroupRPCError(terminalGroupWorkingDirError(resolveErr))
			}
			if !m.projectWorkingDirectoryAllowed(ctx, meta, req.ProjectID, resolvedDir) {
				return nil, &sessionrpc.Error{Code: 403, Message: "working directory is outside the project repositories"}
			}
		}
		var choice *string
		if req.Launcher != nil || req.Shell != nil {
			agent, shell := "", ""
			if req.Launcher != nil {
				agent = *req.Launcher
			}
			if req.Shell != nil {
				shell = *req.Shell
			}
			value, err := groupChoice(agent, shell, req.ShellChoices)
			if err != nil {
				return nil, terminalGroupRPCError(err)
			}
			choice = &value
		}
		if err := m.requireGroupProjectScope(req.GroupID, req.ProjectID); err != nil {
			return nil, terminalGroupRPCError(err)
		}
		snapshot, group, err := m.updateGroupClient(req.GroupID, req.Name, req.DefaultWorkingDir, choice, req.AgentLabels, req.AgentPreview, req.ScopedNames, req.ShellChoices, req.ClaudeNaming)
		if err != nil {
			return nil, terminalGroupRPCError(err)
		}
		group = group.forClient(req.ScopedNames, req.ShellChoices)
		return &terminalGroupMutationResp{Revision: snapshot.Revision, Group: &group}, nil
	})
	accessgate.RegisterTyped[terminalGroupDeleteReq, terminalGroupDeleteResp](r, TypeID_TERMINAL_GROUP_DELETE, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalGroupDeleteReq) (*terminalGroupDeleteResp, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		if req == nil {
			return nil, &sessionrpc.Error{Code: 400, Message: "invalid payload"}
		}
		if req.ProjectID != "" && !m.projectScopeAllowed(ctx, meta, req.ProjectID, true) {
			return nil, &sessionrpc.Error{Code: 404, Message: "project terminal scope not found"}
		}
		result, err := m.DeleteGroupForProject(req.GroupID, req.ProjectID)
		if err != nil {
			return nil, terminalGroupRPCError(err)
		}
		return &terminalGroupDeleteResp{Revision: result.Revision, FailedSessionIDs: result.FailedSessionIDs}, nil
	})
	accessgate.RegisterTyped[terminalSessionMoveReq, terminalSessionMoveResp](r, TypeID_TERMINAL_SESSION_MOVE, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalSessionMoveReq) (*terminalSessionMoveResp, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		if req == nil {
			return nil, &sessionrpc.Error{Code: 400, Message: "invalid payload"}
		}
		if req.ProjectID != "" && !m.projectScopeAllowed(ctx, meta, req.ProjectID, true) {
			return nil, &sessionrpc.Error{Code: 404, Message: "project terminal scope not found"}
		}
		revision, err := m.MoveSessionToGroupForProject(req.SessionID, req.GroupID, req.ProjectID)
		if err != nil {
			return nil, terminalGroupRPCError(err)
		}
		return &terminalSessionMoveResp{Revision: revision, SessionID: strings.TrimSpace(req.SessionID), GroupID: strings.TrimSpace(req.GroupID)}, nil
	})
	accessgate.RegisterTyped[terminalGroupReorderReq, terminalGroupListResp](r, TypeID_TERMINAL_GROUP_REORDER, gate, meta, accessgate.RPCAccessProtected, func(ctx context.Context, req *terminalGroupReorderReq) (*terminalGroupListResp, error) {
		if err := requireProcessLaunchPermission(meta); err != nil {
			return nil, err
		}
		if req == nil {
			return nil, &sessionrpc.Error{Code: 400, Message: "invalid payload"}
		}
		if req.ProjectID != "" && !m.projectScopeAllowed(ctx, meta, req.ProjectID, true) {
			return nil, &sessionrpc.Error{Code: 404, Message: "project terminal scope not found"}
		}
		if err := m.requireGroupProjectScope(req.GroupID, req.ProjectID); err != nil {
			return nil, terminalGroupRPCError(err)
		}
		if req.BeforeGroupID != "" {
			if err := m.requireGroupProjectScope(req.BeforeGroupID, req.ProjectID); err != nil {
				return nil, terminalGroupRPCError(err)
			}
		}
		snapshot, err := m.ReorderGroupForProject(req.GroupID, req.BeforeGroupID, req.ProjectID)
		if err != nil {
			return nil, terminalGroupRPCError(err)
		}
		return m.groupListResponse(m.filterSnapshotProject(snapshot, req.ProjectID), req.ScopedNames, req.ShellChoices), nil
	})
}

func (m *Manager) filterSnapshotProject(snapshot GroupCatalogSnapshot, projectID string) GroupCatalogSnapshot {
	projectID = strings.TrimSpace(projectID)
	groups := make([]Group, 0, len(snapshot.Groups))
	for _, group := range snapshot.Groups {
		if group.ProjectID == projectID {
			groups = append(groups, group)
		}
	}
	snapshot.Groups = groups
	snapshot.ProjectID = projectID
	return snapshot
}

func terminalGroupRPCError(err error) error {
	if err == nil {
		return nil
	}
	switch {
	case errors.Is(err, errUnknownLauncher):
		return &sessionrpc.Error{Code: 400, Message: err.Error()}
	case errors.Is(err, errAgentUnavailable):
		return &sessionrpc.Error{Code: 409, Message: err.Error()}
	case errors.Is(err, ErrTerminalGroupNotFound), errors.Is(err, ErrSessionNotFound):
		return &sessionrpc.Error{Code: 404, Message: err.Error()}
	case errors.Is(err, ErrTerminalGroupNameConflict), errors.Is(err, ErrDefaultTerminalGroupLocked):
		return &sessionrpc.Error{Code: 409, Message: err.Error()}
	case strings.Contains(err.Error(), "required"), strings.Contains(err.Error(), "at most"), strings.Contains(err.Error(), "working directory"), strings.Contains(err.Error(), "empty"):
		return &sessionrpc.Error{Code: 400, Message: err.Error()}
	default:
		return &sessionrpc.Error{Code: 500, Message: "terminal group operation failed"}
	}
}

type terminalGroupListReq struct {
	ProjectID    string `json:"project_id,omitempty"`
	AgentChoices bool   `json:"agent_choices,omitempty"`
	ShellChoices bool   `json:"shell_choices,omitempty"`
	ScopedNames  bool   `json:"scoped_names,omitempty"`
}

func (m *Manager) groupListResponse(snapshot GroupCatalogSnapshot, scoped, aware bool) *terminalGroupListResp {
	for index := range snapshot.Groups {
		snapshot.Groups[index] = snapshot.Groups[index].forClient(scoped, aware)
	}
	resp := &terminalGroupListResp{ProjectID: snapshot.ProjectID, Revision: snapshot.Revision, Groups: snapshot.Groups}
	if aware {
		resp.ShellInventory = m.shellInventory()
	}
	return resp
}

type terminalGroupListResp struct {
	ProjectID      string          `json:"project_id,omitempty"`
	ShellInventory *shellInventory `json:"shell_inventory,omitempty"`
	Revision       uint64          `json:"revision"`
	Groups         []Group         `json:"groups"`
}

type terminalGroupCreateReq struct {
	ProjectID         string `json:"project_id,omitempty"`
	ShellChoices      bool   `json:"shell_choices,omitempty"`
	Shell             string `json:"shell,omitempty"`
	ClaudeNaming      bool   `json:"claude_naming,omitempty"`
	ScopedNames       bool   `json:"scoped_names,omitempty"`
	AgentLabels       bool   `json:"agent_labels,omitempty"`
	AgentPreview      bool   `json:"agent_preview,omitempty"`
	Launcher          string `json:"launcher,omitempty"`
	Name              string `json:"name"`
	DefaultWorkingDir string `json:"default_working_dir"`
}

type terminalGroupUpdateReq struct {
	ProjectID         string  `json:"project_id,omitempty"`
	ShellChoices      bool    `json:"shell_choices,omitempty"`
	Shell             *string `json:"shell,omitempty"`
	ClaudeNaming      *bool   `json:"claude_naming,omitempty"`
	ScopedNames       bool    `json:"scoped_names,omitempty"`
	AgentLabels       *bool   `json:"agent_labels,omitempty"`
	AgentPreview      *bool   `json:"agent_preview,omitempty"`
	Launcher          *string `json:"launcher,omitempty"`
	GroupID           string  `json:"group_id"`
	Name              *string `json:"name,omitempty"`
	DefaultWorkingDir *string `json:"default_working_dir,omitempty"`
}

type terminalGroupMutationResp struct {
	Revision uint64 `json:"revision"`
	Group    *Group `json:"group"`
}

type terminalGroupDeleteReq struct {
	ProjectID string `json:"project_id,omitempty"`
	GroupID   string `json:"group_id"`
}

type terminalGroupDeleteResp struct {
	Revision         uint64   `json:"revision"`
	FailedSessionIDs []string `json:"failed_session_ids"`
}

type terminalSessionMoveReq struct {
	ProjectID string `json:"project_id,omitempty"`
	SessionID string `json:"session_id"`
	GroupID   string `json:"group_id"`
}

type terminalSessionMoveResp struct {
	Revision  uint64 `json:"revision"`
	SessionID string `json:"session_id"`
	GroupID   string `json:"group_id"`
}

type terminalGroupReorderReq struct {
	ProjectID     string `json:"project_id,omitempty"`
	ShellChoices  bool   `json:"shell_choices,omitempty"`
	ScopedNames   bool   `json:"scoped_names,omitempty"`
	GroupID       string `json:"group_id"`
	BeforeGroupID string `json:"before_group_id,omitempty"`
}

type terminalGroupCatalogChangedPayload struct {
	Reason    string `json:"reason"`
	GroupID   string `json:"group_id,omitempty"`
	SessionID string `json:"session_id,omitempty"`
	Revision  uint64 `json:"revision"`
}
