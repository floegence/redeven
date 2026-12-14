package ai

import (
	"context"
	"errors"
	"strings"

	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/tessiven"
)

// runHostCapabilities is the complete host capability set available to one
// exact root-thread runtime. It intentionally contains no Service, Floret
// bootstrap, lifecycle coordinator, or capability binder.
type runHostCapabilities struct {
	workspaceGrants          *workspaceGrants
	workspaceReviewStatus    func(workspaceOwner, workspaceReviewStatus)
	extensionCall            func(context.Context, *session.Meta, string, map[string]any) (map[string]any, error)
	resolveExtensionSession  func(string) (*session.Meta, bool)
	computerUseEnabled       func() bool
	beginComputerOperation   func(context.Context) (context.Context, func(), error)
	automation               *automation.Store
	automationModelValidator func(context.Context, *session.Meta) (automation.ModelValidator, error)
	automationAuthorize      func(context.Context, automation.Owner, automation.Run) (*session.Meta, error)
	openAIConnections        *openAIResponsesPool
	deepSeekImageFiles       *deepSeekImageFileOwners
	webProvider              func(string) (config.AIProvider, bool)
	queryThreads             func(context.Context, *session.Meta, string, map[string]any) (any, error)
	pluginCreation           *plugincreation.Service
	tessiven                 *tessiven.Service
	tessivenCanvasID         string
	tessivenResources        *tessiven.ResourceBackend
	authorityThreadID        string
	catalogEndpointID        string
	requestThreadSummary     func()
	resolveRunModel          func(context.Context, *config.AIConfig, string, string, *run) (resolvedRunModel, error)
	openLiveAttachment       func(context.Context, UploadOwner, string) (openedCanonicalAttachment, error)
	readImageAttachment      func(context.Context, *session.Meta, string) (canonicalImageSnapshot, error)
	saveToolMedia            func(context.Context, TargetToolAttachment, []byte) error
	readToolMedia            func(context.Context, string) ([]byte, error)
	terminal                 runTerminalHost
	computerStore            ComputerTargetBindingStore
}

func (s *Service) bindRunHostCapabilities(endpointID string, threadID string) (runHostCapabilities, error) {
	return s.bindScopedRunHostCapabilities(endpointID, threadID, nil)
}

func (s *Service) bindScopedRunHostCapabilities(endpointID string, threadID string, bind runScopeBinder) (runHostCapabilities, error) {
	if s == nil {
		return runHostCapabilities{}, errors.New("run host service is required")
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	if endpointID == "" || threadID == "" {
		return runHostCapabilities{}, errors.New("run host authority identity is incomplete")
	}
	host, err := s.bindExactRunExecutionCapabilities(endpointID, threadID, threadID, bind)
	if err != nil {
		return runHostCapabilities{}, err
	}
	host.requestThreadSummary = func() {
		s.requestCanonicalThreadSummary(endpointID, threadID)
	}
	if s.temporaryParent == nil {
		host.extensionCall = s.ExtensionOperation
		host.resolveExtensionSession = s.resolveExtensionSession
	}
	host.resolveRunModel = s.resolveRunModel
	host.openLiveAttachment = func(ctx context.Context, owner UploadOwner, attachmentID string) (openedCanonicalAttachment, error) {
		if owner.EndpointID != endpointID {
			return openedCanonicalAttachment{}, errors.New("attachment authority mismatch")
		}
		ctx, err := s.pluginExecutionContext(ctx, owner.UserPublicID, owner.EndpointID, threadID)
		if err != nil {
			return openedCanonicalAttachment{}, err
		}
		ctx, err = bind.apply(ctx)
		if err != nil {
			return openedCanonicalAttachment{}, err
		}
		if side, ok := sideSessionFromContext(ctx); ok && side.user != owner.UserPublicID {
			return openedCanonicalAttachment{}, errReadPermissionDenied
		}
		return s.openCanonicalLiveAttachment(ctx, owner, threadID, attachmentID)
	}
	return host, nil
}

// bindExactRunExecutionCapabilities exposes only effect dispatch and concrete
// resources for one execution thread. A child capability keeps its parent as
// the permission authority but cannot derive another child or mutate root
// admission and presentation state.
func (s *Service) bindExactRunExecutionCapabilities(endpointID string, executionThreadID string, effectAuthorityThreadID string, bind runScopeBinder) (runHostCapabilities, error) {
	if s == nil {
		return runHostCapabilities{}, errors.New("run effect adapter is unavailable")
	}
	endpointID = strings.TrimSpace(endpointID)
	executionThreadID = strings.TrimSpace(executionThreadID)
	effectAuthorityThreadID = strings.TrimSpace(effectAuthorityThreadID)
	if endpointID == "" || executionThreadID == "" || effectAuthorityThreadID == "" {
		return runHostCapabilities{}, errors.New("run execution authority identity is incomplete")
	}
	s.mu.Lock()
	terminalProcesses := s.terminalProcesses
	s.mu.Unlock()
	terminal, err := newBoundRunTerminalHost(
		terminalProcesses,
		endpointID,
		executionThreadID,
		effectAuthorityThreadID,
	)
	if err != nil {
		return runHostCapabilities{}, err
	}
	canvasID, err := s.tessivenThreadCanvas(context.Background(), effectAuthorityThreadID)
	if err != nil {
		return runHostCapabilities{}, err
	}
	var computerStore ComputerTargetBindingStore
	if s.temporaryParent != nil {
		computerStore = s.snapshotThreadStore()
	}
	return runHostCapabilities{
		workspaceGrants:        &s.workspaceGrants,
		workspaceReviewStatus:  s.publishWorkspaceReviewStatus,
		computerStore:          computerStore,
		computerUseEnabled:     s.computerUseEnabled,
		beginComputerOperation: s.beginComputerOperation,
		automation:             s.automation, automationAuthorize: s.automationAuthorize,
		automationModelValidator: s.automationModelValidator,
		tessivenCanvasID:         canvasID,
		openAIConnections:        s.openAIConnectionPool(),
		deepSeekImageFiles:       s.deepSeekFiles(),
		webProvider: func(id string) (config.AIProvider, bool) {
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.cfg != nil {
				for _, p := range s.cfg.Providers {
					if p.ID == id {
						return p, true
					}
				}
			}
			return config.AIProvider{}, false
		},
		authorityThreadID: effectAuthorityThreadID,
		queryThreads: func(ctx context.Context, meta *session.Meta, name string, args map[string]any) (any, error) {
			if meta == nil || strings.TrimSpace(meta.EndpointID) != endpointID {
				return nil, errReadPermissionDenied
			}
			ctx, err := s.pluginExecutionContext(ctx, meta.UserPublicID, meta.EndpointID, executionThreadID)
			if err != nil {
				return nil, err
			}
			ctx, err = bind.apply(ctx)
			if err != nil {
				return nil, err
			}
			return s.execThreadQueryTool(ctx, meta, name, args, canvasID)
		},
		pluginCreation: s.pluginCreation,
		tessiven:       s.tessiven, tessivenResources: s.tessivenResources,
		saveToolMedia: s.toolMedia.put, readToolMedia: s.resolveToolMedia,
		readImageAttachment: func(ctx context.Context, meta *session.Meta, locator string) (canonicalImageSnapshot, error) {
			if meta == nil || strings.TrimSpace(meta.EndpointID) != endpointID {
				return canonicalImageSnapshot{}, errReadPermissionDenied
			}
			ctx, err := s.pluginExecutionContext(ctx, meta.UserPublicID, meta.EndpointID, executionThreadID)
			if err != nil {
				return canonicalImageSnapshot{}, err
			}
			ctx, err = bind.apply(ctx)
			if err != nil {
				return canonicalImageSnapshot{}, err
			}
			if side, ok := sideSessionFromContext(ctx); ok && (side.creator != sideCreator(meta) || side.user != meta.UserPublicID || side.namespace != meta.NamespacePublicID) {
				return canonicalImageSnapshot{}, errReadPermissionDenied
			}
			return s.readCanonicalThreadImage(ctx, meta, executionThreadID, locator, "")
		},
		terminal: terminal,
	}, nil
}

type runTerminalHost interface {
	Start(terminalProcessStartRequest) (*terminalProcess, error)
	Get(string) (*terminalProcess, error)
	ProcessesForRun(string) []*terminalProcess
}

type boundRunTerminalHost struct {
	manager           *terminalProcessManager
	endpointID        string
	threadID          string
	authorityThreadID string
}

func newBoundRunTerminalHost(
	manager *terminalProcessManager,
	endpointID string,
	threadID string,
	authorityThreadID string,
) (runTerminalHost, error) {
	if manager == nil {
		return nil, errors.New("terminal process authority is unavailable")
	}
	endpointID = strings.TrimSpace(endpointID)
	threadID = strings.TrimSpace(threadID)
	authorityThreadID = strings.TrimSpace(authorityThreadID)
	if endpointID == "" || threadID == "" || authorityThreadID == "" {
		return nil, errors.New("terminal process authority identity is incomplete")
	}
	return boundRunTerminalHost{
		manager: manager, endpointID: endpointID, threadID: threadID,
		authorityThreadID: authorityThreadID,
	}, nil
}

func (h boundRunTerminalHost) Start(req terminalProcessStartRequest) (*terminalProcess, error) {
	if strings.TrimSpace(req.EndpointID) != h.endpointID || strings.TrimSpace(req.ThreadID) != h.threadID {
		return nil, errors.New("terminal process start authority mismatch")
	}
	return h.manager.Start(req)
}

func (h boundRunTerminalHost) Get(processID string) (*terminalProcess, error) {
	proc, ok := h.manager.Get(strings.TrimSpace(processID))
	if !ok || proc == nil {
		return nil, errors.New("terminal process not found")
	}
	snapshot := proc.Snapshot()
	if strings.TrimSpace(snapshot.EndpointID) != h.endpointID || strings.TrimSpace(snapshot.ThreadID) != h.threadID {
		return nil, errors.New("terminal process not found")
	}
	return proc, nil
}

func (h boundRunTerminalHost) ProcessesForRun(runID string) []*terminalProcess {
	return h.manager.ProcessesForRun(h.endpointID, h.threadID, strings.TrimSpace(runID))
}
