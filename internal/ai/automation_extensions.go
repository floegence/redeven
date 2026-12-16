package ai

import (
	"context"
	"errors"
	"os"
	"path/filepath"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/mcpauth"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/storagecontract"
)

func automationOwnerForContext(ctx context.Context, meta *session.Meta) (automation.Owner, error) {
	owner, err := automation.OwnerFromSession(meta)
	if err != nil {
		return automation.Owner{}, err
	}
	project, scoped := projectThreadScope(ctx)
	if !scoped {
		return owner, nil
	}
	if owner.User != project.Owner.User || owner.Environment != project.Owner.Environment || project.Owner.Namespace == "" {
		return automation.Owner{}, automation.ErrNotFound
	}
	owner.ProjectID = project.ProjectID
	owner.Namespace = project.Owner.Namespace
	return owner, nil
}

// WorkflowExtensions opens only the extension managers. The chat runtime,
// model configuration and tool authorization remain with the parent Service.
func (s *Service) WorkflowExtensions(ctx context.Context, meta *session.Meta, workflow string) (*Service, error) {
	return s.workflowCatalog(ctx, meta, workflow, true)
}

func (s *Service) workflowCatalog(ctx context.Context, meta *session.Meta, workflow string, manage bool) (*Service, error) {
	owner, err := automationOwnerForContext(ctx, meta)
	if err != nil || s.automation == nil {
		return nil, automation.ErrNotFound
	}
	w, err := s.automation.Get(ctx, owner, workflow)
	if err != nil {
		return nil, err
	}
	if w.Plugin != nil || w.Archived {
		return nil, automation.ErrUnauthorized
	}
	// Store-generated IDs include the authenticated owner and creation identity.
	if w.ID != workflow || !filepath.IsLocal(w.ID) || filepath.Base(w.ID) != w.ID || s.stateDir == "" {
		return nil, automation.ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.serviceClosing {
		return nil, automation.ErrUnauthorized
	}
	if ext := s.workflowExtensions[w.ID]; ext != nil {
		return ext, nil
	}
	root := filepath.Join(storagecontract.LocationPath(s.stateDir, "automation"), "extensions", w.ID)
	mcp, err := openMCPManager(root)
	if err != nil {
		return nil, err
	}
	skills := newSkillManager(s.agentHomeDir, root)
	skills.userHome = "" // Never discover or write shared ~/.agents skills from a workflow.
	skills.mcpManager = mcp
	mcp.resolveWorkspace = s.mcpManager.resolveWorkspace
	mcp.sandboxDirectory = s.mcpManager.sandboxDirectory
	ext := &Service{stateDir: root, scope: s.scope, skillManager: skills, mcpManager: mcp}
	if !manage {
		// Viewing a canvas or sending a first turn must not allocate an empty
		// plugin database and update worker for every workflow ever opened.
		if _, err := os.Lstat(root); errors.Is(err, os.ErrNotExist) {
			return ext, nil
		} else if err != nil {
			return nil, err
		}
	}
	if err := ext.initializeAgentPlugins(); err != nil {
		return nil, err
	}
	mcp.oauth = mcpauth.New(s.lifecycleCtx)
	if s.workflowExtensions == nil {
		s.workflowExtensions = make(map[string]*Service)
	}
	s.workflowExtensions[w.ID] = ext
	return ext, nil
}

func (s *Service) threadExtensionManagers(ctx context.Context, meta *session.Meta, thread, parent string) (*skillManager, *mcpManager, error) {
	seen := map[string]bool{}
	for thread != "" {
		if seen[thread] {
			return nil, nil, errors.New("cyclic thread ownership")
		}
		seen[thread] = true
		if s.projectThreads != nil {
			binding, found, err := s.projectThreads.Thread(ctx, meta.PersonalOwner(), thread)
			if err != nil {
				return nil, nil, err
			}
			if found {
				return s.projectRoleExtensionManagers(binding)
			}
		}
		if s.automation != nil {
			owner, b, err := s.automation.AnyThread(ctx, thread)
			if err == nil {
				principal, err := automationOwnerForContext(ctx, meta)
				if err != nil || principal != owner {
					return nil, nil, automation.ErrUnauthorized
				}
				w, err := s.automation.Get(ctx, owner, b.WorkflowID)
				if err != nil {
					return nil, nil, err
				}
				if w.Plugin == nil {
					ext, err := s.workflowCatalog(ctx, meta, w.ID, false)
					if err != nil {
						return nil, nil, err
					}
					return ext.skillManager, ext.mcpManager, nil
				}
				break
			} else if !errors.Is(err, automation.ErrNotFound) {
				return nil, nil, err
			}
		}
		if parent == "" {
			break
		}
		thread = parent
		settings, err := s.threadsDB.GetThreadSettings(ctx, meta.EndpointID, thread)
		if err != nil {
			return nil, nil, err
		}
		if settings == nil {
			return nil, nil, automation.ErrNotFound
		}
		parent = settings.ParentThreadID
	}
	if _, scoped := projectThreadScope(ctx); scoped {
		return nil, nil, ErrProjectThreadScope
	}
	return s.skillManager, s.mcpManager, nil
}

func (s *Service) WorkflowExtensionTools(ctx context.Context, meta *session.Meta, workflow string) ([]AutomationToolOption, error) {
	ext, err := s.workflowCatalog(ctx, meta, workflow, false)
	if err != nil {
		return nil, err
	}
	out := []AutomationToolOption{}
	for _, tool := range ext.mcpManager.Tools() {
		out = append(out, AutomationToolOption{Name: tool.Name, Label: tool.Presentation.CallLabelFallback, Schema: tool.InputSchema, Capabilities: tool.Capabilities})
	}
	return out, nil
}
