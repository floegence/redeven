package ai

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"github.com/floegence/redeven/internal/ai/threadstore"
	"github.com/floegence/redeven/internal/automation"
	"github.com/floegence/redeven/internal/plugincreation"
	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
)

// This context is constructed only after the capability adapter has resolved
// its platform-issued installation identity. It is not a session DTO field.
type pluginConversationScope struct {
	SharedThread   string // set only after authorization of one ordinary root
	Owner          pluginflower.Owner
	BindingID      string
	ConversationID string
}
type pluginConversationScopeKey struct{}
type pluginConversationCleanupKey struct{}

func pluginScope(ctx context.Context) (pluginConversationScope, bool) {
	if ctx == nil {
		return pluginConversationScope{}, false
	}
	scope, ok := ctx.Value(pluginConversationScopeKey{}).(pluginConversationScope)
	return scope, ok
}

func samePluginScope(left, right context.Context) bool {
	l, lok := pluginScope(left)
	r, rok := pluginScope(right)
	ls, hasLeft := sideSessionFromContext(left)
	rs, hasRight := sideSessionFromContext(right)
	return lok == rok && l == r && hasLeft == hasRight && ls == rs
}

func (s *Service) pluginPinScopeFilter(ctx context.Context) threadstore.PinScopeFilter {
	if s.pluginFlower == nil {
		return nil
	}
	return func(list []threadstore.ThreadSettings) ([]threadstore.ThreadSettings, error) {
		if scope, scoped := pluginScope(ctx); scoped {
			out := make([]threadstore.ThreadSettings, 0, len(list))
			// Pin order only contains roots. Resolve their independent metadata
			// directly, without reentering the threadstore write transaction.
			for _, item := range list {
				b, c, err := s.pluginFlower.ThreadOwner(ctx, item.ThreadID)
				if errors.Is(err, pluginflower.ErrUnavailable) {
					continue
				}
				if err != nil {
					return nil, err
				}
				if b.ID == scope.BindingID && b.Owner == scope.Owner && (scope.ConversationID == "" || scope.ConversationID == c.ID) && b.Lifecycle != "deleted" && c.Lifecycle != "deleted" {
					out = append(out, item)
				}
			}
			return out, nil
		}
		ids := make([]string, len(list))
		for i, item := range list {
			ids[i] = item.ThreadID
		}
		managed, err := s.pluginFlower.ManagedThreadIDs(ctx, ids)
		if err != nil {
			return nil, err
		}
		out := make([]threadstore.ThreadSettings, 0, len(list))
		for _, item := range list {
			if !managed[item.ThreadID] {
				out = append(out, item)
			}
		}
		return out, nil
	}
}

// Routing resolves ownership once before taking the subscriber lock. A failed
// ownership lookup drops the event; it must never become a public event.
type flowerEventAudience struct {
	pluginConversationScope
	namespace             string
	sideParent, sideChild string
	projectID             string
	projectNamespace      string
	projectEnvironment    string
	projectActor          string
}

func (s *Service) pluginEventAudience(threadID string) (flowerEventAudience, bool) {
	ctx, cancel := context.WithTimeout(ctxOrBackground(s.lifecycleCtx), s.persistTimeout())
	defer cancel()
	var audience flowerEventAudience
	if s.threadsDB != nil {
		_, _, visibility, err := s.flowerRuntimeRoute(ctx, threadID)
		if err != nil || visibility.namespace == "" {
			return audience, false
		}
		audience.namespace = visibility.namespace
		if visibility.sideParent != "" {
			audience.sideParent, audience.sideChild = visibility.sideParent, threadID
		}
	}
	if s.projectThreads != nil {
		ids := []string{threadID}
		if s.threadsDB != nil {
			root, err := s.threadsDB.OwnerRoot(ctx, threadID)
			if err == nil && root != threadID {
				ids = append(ids, root)
			} else if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return audience, false
			}
		}
		assignments, err := s.projectThreads.ThreadAssignments(ctx, ids)
		if err != nil {
			return audience, false
		}
		for _, id := range ids {
			if binding, found := assignments[id]; found {
				audience.projectID = binding.ProjectID
				audience.projectNamespace = binding.Namespace
				audience.projectEnvironment = binding.Environment
				audience.projectActor = binding.Actor
				break
			}
		}
		if audience.projectID == "" && s.automation != nil {
			for _, id := range ids {
				owner, _, err := s.automation.AnyThread(ctx, id)
				if errors.Is(err, automation.ErrNotFound) {
					continue
				}
				if err != nil {
					return audience, false
				}
				if owner.ProjectID != "" {
					audience.projectID = owner.ProjectID
					audience.projectNamespace = owner.Namespace
					audience.projectEnvironment = owner.Environment
					audience.projectActor = owner.User
					break
				}
			}
		}
	}
	b, c, err := s.pluginThreadOwner(ctx, threadID)
	if errors.Is(err, pluginflower.ErrUnavailable) {
		return audience, true
	}
	if err != nil || b.Lifecycle == "deleted" || c.Lifecycle == "deleted" {
		return audience, false
	}
	audience.pluginConversationScope = pluginConversationScope{Owner: b.Owner, BindingID: b.ID, ConversationID: c.ID}
	return audience, true
}

func (subscriber *flowerLiveSubscriber) acceptsPluginAudience(audience flowerEventAudience) bool {
	side, scoped := sideSessionFromContext(subscriber.observerContext)
	if scoped || audience.sideParent != "" {
		return scoped && audience.BindingID == "" && side.parent == audience.sideParent && side.child == audience.sideChild && side.matches(&subscriber.readMeta) && side.storageNamespace == audience.namespace
	}
	project, projectScoped := projectThreadScope(subscriber.observerContext)
	if projectScoped {
		return audience.projectID == project.ProjectID && audience.projectNamespace == project.Owner.Namespace && audience.projectEnvironment == project.Owner.Environment && audience.projectActor == project.Owner.User && subscriber.namespacePublicID == project.Owner.Namespace && subscriber.endpointID == project.Owner.Environment && subscriber.userPublicID == project.Owner.User
	}
	if audience.projectID != "" {
		return false
	}
	scope, _ := pluginScope(subscriber.observerContext)
	return subscriber.namespacePublicID == audience.namespace && scope.BindingID == audience.BindingID && scope.Owner == audience.Owner &&
		(scope.ConversationID == "" || scope.ConversationID == audience.ConversationID) &&
		(scope.BindingID == "" || scope.Owner.User == subscriber.userPublicID && scope.Owner.Environment == subscriber.endpointID)
}

func (s *Service) visibleThreadSettings(ctx context.Context, list []threadstore.ThreadSettings) ([]threadstore.ThreadSettings, error) {
	if project, scoped := projectThreadScope(ctx); scoped {
		if s.projectThreads == nil {
			return nil, errors.New("project Flower ownership is unavailable")
		}
		ids := make([]string, 0, len(list))
		for _, item := range list {
			ids = append(ids, item.ThreadID)
		}
		assignments, err := s.projectThreads.ThreadAssignments(ctx, ids)
		if err != nil {
			return nil, err
		}
		automationAssignments := map[string]automation.ThreadBinding{}
		if s.automation != nil {
			owner := automation.Owner{User: project.Owner.User, Environment: project.Owner.Environment, Namespace: project.Owner.Namespace, ProjectID: project.ProjectID}
			automationAssignments, err = s.automation.ThreadAssignments(ctx, owner, ids)
			if err != nil {
				return nil, err
			}
		}
		out := make([]threadstore.ThreadSettings, 0, len(list))
		for _, item := range list {
			binding, ok := assignments[item.ThreadID]
			if ok && binding.ProjectID == project.ProjectID && binding.Namespace == project.Owner.Namespace && binding.Environment == project.Owner.Environment && binding.Actor == project.Owner.User {
				out = append(out, item)
				continue
			}
			if _, ok := automationAssignments[item.ThreadID]; !ok {
				continue
			}
			out = append(out, item)
		}
		return out, nil
	}
	if _, scoped := pluginScope(ctx); !scoped {
		return s.ordinaryThreadSettings(ctx, list)
	}
	out := make([]threadstore.ThreadSettings, 0, len(list))
	for _, item := range list {
		err := s.requirePluginThreadScope(ctx, item.ThreadID)
		if errors.Is(err, pluginflower.ErrUnavailable) {
			continue
		}
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, nil
}

func (s *Service) pluginThreadOwner(ctx context.Context, threadID string) (pluginflower.Binding, pluginflower.Conversation, error) {
	if s.pluginFlower == nil {
		return pluginflower.Binding{}, pluginflower.Conversation{}, pluginflower.ErrUnavailable
	}
	binding, conversation, err := s.pluginFlower.ThreadOwner(ctx, threadID)
	if !errors.Is(err, pluginflower.ErrUnavailable) || s.threadsDB == nil {
		return binding, conversation, err
	}
	root, lookupErr := s.threadsDB.OwnerRoot(ctx, threadID)
	if errors.Is(lookupErr, sql.ErrNoRows) || lookupErr == nil && root == threadID {
		return binding, conversation, err
	}
	if lookupErr != nil {
		return binding, conversation, lookupErr
	}
	return s.pluginFlower.ThreadOwner(ctx, root)
}

func (s *Service) requirePluginThreadScope(ctx context.Context, threadID string) error {
	ctx = ctxOrBackground(ctx)
	scope, scoped := pluginScope(ctx)
	b, c, err := s.pluginThreadOwner(ctxOrBackground(ctx), threadID)
	if scoped && scope.SharedThread != "" {
		if scope.SharedThread == threadID && errors.Is(err, pluginflower.ErrUnavailable) {
			return nil
		}
		return pluginflower.ErrUnavailable
	}
	if errors.Is(err, pluginflower.ErrUnavailable) {
		if scoped {
			return pluginflower.ErrUnavailable
		}
		return nil
	}
	if err != nil {
		return err
	}
	cleanup, _ := ctx.Value(pluginConversationCleanupKey{}).(bool)
	if !scoped || scope.BindingID != b.ID || scope.Owner != b.Owner || scope.ConversationID != "" && scope.ConversationID != c.ID || b.Lifecycle == "deleted" || c.Lifecycle == "deleted" || !cleanup && (b.Lifecycle == "deleting" || c.Lifecycle == "deleting") {
		return pluginflower.ErrUnavailable
	}
	return nil
}

func (s *Service) requirePluginThreadWritable(ctx context.Context, threadID string) error {
	if err := s.requirePluginThreadScope(ctx, threadID); err != nil {
		return err
	}
	b, c, err := s.pluginThreadOwner(ctx, threadID)
	if errors.Is(err, pluginflower.ErrUnavailable) {
		return nil
	}
	if err != nil {
		return err
	}
	if b.Lifecycle != "active" || c.Lifecycle != "active" {
		return pluginflower.ErrUnavailable
	}
	return nil
}

// Only canonical runtime restoration and already-bound effect closures use
// this helper. Transport requests must supply the authenticated business scope.
func (s *Service) pluginExecutionContext(ctx context.Context, user, endpoint, threadID string) (context.Context, error) {
	b, c, err := s.pluginThreadOwner(ctx, threadID)
	if errors.Is(err, pluginflower.ErrUnavailable) {
		return ctx, nil
	}
	if err != nil {
		return ctx, err
	}
	if b.Owner.User != user || b.Owner.Environment != endpoint || b.Lifecycle != "active" || c.Lifecycle != "active" {
		return ctx, pluginflower.ErrUnavailable
	}
	return context.WithValue(ctx, pluginConversationScopeKey{}, pluginConversationScope{Owner: b.Owner, BindingID: b.ID}), nil
}

func (s *Service) requirePluginUploadScope(ctx context.Context, owner UploadOwner, threadID string) error {
	if strings.HasPrefix(threadID, "plugin-draft:") {
		scope, ok := pluginScope(ctx)
		if !ok || scope.Owner.User != owner.UserPublicID || scope.Owner.Environment != owner.EndpointID || !strings.HasPrefix(threadID, "plugin-draft:"+scope.BindingID+":") {
			return pluginflower.ErrUnavailable
		}
		b, err := s.pluginFlower.Get(ctx, scope.Owner, scope.BindingID)
		if err != nil {
			return err
		}
		if b.Lifecycle != "active" {
			return pluginflower.ErrUnavailable
		}
		return nil
	}
	if scope, scoped := pluginScope(ctx); scoped && (scope.Owner.User != owner.UserPublicID || scope.Owner.Environment != owner.EndpointID) {
		return pluginflower.ErrUnavailable
	}
	return s.requirePluginThreadScope(ctx, threadID)
}

// A turn takes the same admission lock as lifecycle changes, then revalidates
// durable state. Closing a UI never acquires or cancels this accepted work.
func (s *Service) lockPluginTurnAdmission(ctx context.Context, threadID string) (func(), error) {
	if err := s.requirePluginThreadWritable(ctx, threadID); err != nil {
		return nil, err
	}
	scope, scoped := pluginScope(ctx)
	if !scoped {
		return func() {}, nil
	}
	unlock, err := s.pluginFlower.Lock(ctx, scope.Owner, scope.BindingID)
	if err != nil {
		return nil, err
	}
	if err = s.requirePluginThreadWritable(ctx, threadID); err != nil {
		unlock()
		return nil, err
	}
	return unlock, nil
}

func (s *Service) pluginConversationContext(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID string) (context.Context, pluginflower.Binding, error) {
	if s.pluginFlower == nil || meta == nil || !meta.CanRead || meta.UserPublicID != owner.User || meta.EndpointID != owner.Environment {
		return ctx, pluginflower.Binding{}, pluginflower.ErrUnavailable
	}
	b, err := s.pluginFlower.Get(ctx, owner, bindingID)
	if err != nil {
		return ctx, b, err
	}
	if b.Lifecycle == "deleted" {
		return ctx, b, pluginflower.ErrUnavailable
	}
	scope := pluginConversationScope{Owner: owner, BindingID: bindingID}
	if s.temporaryParent != nil {
		ctx = withComputerStore(ctx, s.snapshotThreadStore())
	}
	if previous, ok := pluginScope(ctx); ok && previous.Owner == owner && previous.BindingID == bindingID {
		scope.ConversationID = previous.ConversationID
	}
	return context.WithValue(ctx, pluginConversationScopeKey{}, scope), b, nil
}

func (s *Service) admitPluginConversation(ctx context.Context, meta *session.Meta, req CreateThreadRequest, threadID string) error {
	scope, scoped := pluginScope(ctx)
	b, c, err := s.pluginThreadOwner(ctx, threadID)
	if err == nil {
		if !scoped || b.Owner != scope.Owner || b.ID != scope.BindingID || c.ID != req.pluginConversationID || c.RequestKey != req.ClientRequestID || b.Lifecycle != "active" || c.Lifecycle != "active" {
			return threadstore.ErrCanonicalThreadSettingsConflict
		}
		return nil
	}
	if !errors.Is(err, pluginflower.ErrUnavailable) {
		return err
	}
	if req.pluginConversationID == "" {
		if scoped {
			return pluginflower.ErrUnavailable
		}
		return nil
	}
	if !scoped || s.pluginFlower == nil || meta.UserPublicID != scope.Owner.User || meta.EndpointID != scope.Owner.Environment {
		return pluginflower.ErrUnavailable
	}
	if req.appDraftID != "" || req.automationWork != nil || req.TessivenCanvasID != "" {
		return threadstore.ErrCanonicalThreadSettingsConflict
	}
	if s.pluginCreation != nil {
		if _, _, e := s.pluginCreation.Store.ForAnyThread(ctx, threadID); e == nil {
			return threadstore.ErrCanonicalThreadSettingsConflict
		} else if !errors.Is(e, plugincreation.ErrNotFound) {
			return e
		}
	}
	if s.automation != nil {
		if _, _, e := s.automation.AnyThread(ctx, threadID); e == nil {
			return threadstore.ErrCanonicalThreadSettingsConflict
		} else if !errors.Is(e, automation.ErrNotFound) {
			return e
		}
	}
	if canvas, e := s.tessivenThreadCanvas(ctx, threadID); e != nil {
		return e
	} else if canvas != "" {
		return threadstore.ErrCanonicalThreadSettingsConflict
	}
	existing, err := s.threadsDB.GetThreadSettingsByCanonicalThreadID(ctx, threadID)
	if err != nil {
		return err
	}
	if existing != nil {
		return threadstore.ErrCanonicalThreadSettingsConflict
	}
	_, err = s.pluginFlower.AdmitThread(ctx, scope.Owner, scope.BindingID, req.pluginConversationID, req.ClientRequestID, threadID)
	return err
}

// OpenPluginConversation reserves product ownership before the canonical
// engine publishes any settings or live projection. Opening never sends a turn.
func (s *Service) OpenPluginConversation(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID, key, title string) (pluginflower.Conversation, *ThreadView, error) {
	return s.openPluginConversation(ctx, meta, owner, bindingID, key, title, nil)
}

func (s *Service) openPluginConversation(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID, key, title string, preferences *pluginConversationPreferences) (pluginflower.Conversation, *ThreadView, error) {
	ctx, b, err := s.pluginConversationContext(ctx, meta, owner, bindingID)
	if err != nil {
		return pluginflower.Conversation{}, nil, err
	}
	if b.Lifecycle != "active" {
		return pluginflower.Conversation{}, nil, pluginflower.ErrUnavailable
	}
	unlock, err := s.pluginFlower.Lock(ctx, owner, bindingID)
	if err != nil {
		return pluginflower.Conversation{}, nil, err
	}
	defer unlock()
	c, err := s.pluginFlower.Open(ctx, owner, bindingID, key)
	if err != nil {
		return c, nil, err
	}
	if c.SourceThreadID == "" {
		profile, err := pluginflower.DecodeProfile(b.Profile)
		if err != nil {
			return c, nil, err
		}
		grants, err := pluginflower.DecodeGrants(b.Grants, profile)
		if err != nil {
			return c, nil, err
		}
		initial := pluginConversationPreferences{ModelID: grants.ModelID, PermissionType: grants.PermissionType}
		initial.HostAgent = preferences != nil && preferences.HostAgent
		defaults, err := s.pluginFlower.ConversationPreferences(ctx, owner, bindingID)
		if err != nil {
			return c, nil, err
		}
		if defaults.ModelID != "" {
			initial.ModelID = defaults.ModelID
		}
		initial.WorkingDir = new(defaults.WorkingDir)
		if initial.PermissionType == "" {
			initial.PermissionType = "approval_required"
		}
		if preferences != nil {
			if preferences.ModelID != "" {
				initial.ModelID = preferences.ModelID
			}
			if preferences.PermissionType != "" {
				initial.PermissionType = preferences.PermissionType
			}
			if preferences.WorkingDir != nil {
				initial.WorkingDir = preferences.WorkingDir
			}
			initial.ReasoningSelection = preferences.ReasoningSelection
		}
		if initial.ReasoningSelection.IsZero() {
			if initial.ModelID == "" && len(defaults.ReasoningByModel) != 0 {
				models, err := s.ListModelsForSession(ctx, meta)
				if err != nil {
					return c, nil, err
				}
				initial.ModelID = models.CurrentModel
			}
			initial.ReasoningSelection = defaults.ReasoningByModel[initial.ModelID]
		}
		if !pluginPermissionWithin(initial.PermissionType, grants.PermissionType) {
			return c, nil, pluginflower.ErrUnavailable
		}
		if string(c.Creation) == "{}" {
			raw, _ := json.Marshal(initial)
			c, err = s.pluginFlower.FreezeCreation(ctx, owner, bindingID, c.ID, raw)
			if err != nil {
				return c, nil, err
			}
		}
		var frozen pluginConversationPreferences
		if err = decodePluginFlowerJSON(c.Creation, &frozen); err != nil {
			return c, nil, err
		}
		if initial.HostAgent != frozen.HostAgent || preferences != nil && !preferences.matches(frozen) {
			return c, nil, pluginflower.ErrConflict
		}
		if c.ThreadID == "" && !pluginPermissionWithin(frozen.PermissionType, grants.PermissionType) {
			return c, nil, pluginflower.ErrUnavailable
		}
	} else if s.temporaryParent != nil {
		var inherited pluginConversationPreferences
		if err := decodePluginFlowerJSON(c.Creation, &inherited); err != nil {
			return c, nil, err
		}
		if inherited.HostAgent != (preferences != nil && preferences.HostAgent) {
			return c, nil, pluginflower.ErrConflict
		}
	}
	if c.ThreadID != "" {
		view, err := s.GetThreadSummary(ctx, meta, c.ThreadID)
		if err != nil {
			return c, nil, err
		}
		if view != nil {
			return c, view, nil
		}
	}
	var view *ThreadView
	if c.SourceThreadID != "" {
		view, err = s.ForkThreadWithOptions(ctx, meta, c.SourceThreadID, ForkThreadRequest{ClientRequestID: c.RequestKey, SourceItemID: c.SourceItemID, pluginConversationID: c.ID})
	} else {
		var frozen pluginConversationPreferences
		if err = decodePluginFlowerJSON(c.Creation, &frozen); err != nil {
			return c, nil, err
		}
		view, err = s.CreateThreadWithOptions(ctx, meta, CreateThreadRequest{ClientRequestID: c.RequestKey, Title: title, ModelID: frozen.ModelID, PermissionType: frozen.PermissionType, WorkingDir: frozen.WorkingDir, ReasoningSelection: frozen.ReasoningSelection, pluginConversationID: c.ID})
	}
	if err != nil {
		return c, nil, err
	}
	c, err = s.pluginFlower.Conversation(ctx, owner, bindingID, c.ID)
	return c, view, err
}

func (s *Service) ForkPluginConversation(ctx context.Context, meta *session.Meta, owner pluginflower.Owner, bindingID, conversationID, key, requestID, itemID string) (pluginflower.Conversation, *ThreadView, error) {
	ctx, _, err := s.pluginConversationContext(ctx, meta, owner, bindingID)
	if err != nil {
		return pluginflower.Conversation{}, nil, err
	}
	unlock, err := s.pluginFlower.Lock(ctx, owner, bindingID)
	if err != nil {
		return pluginflower.Conversation{}, nil, err
	}
	defer unlock()
	source, err := s.pluginFlower.Conversation(ctx, owner, bindingID, conversationID)
	if err != nil {
		return source, nil, err
	}
	if err := s.requirePluginThreadWritable(ctx, source.ThreadID); err != nil {
		return source, nil, err
	}
	c, err := s.pluginFlower.ReserveFork(ctx, owner, bindingID, key, source.ThreadID, itemID, requestID)
	if err != nil {
		return c, nil, err
	}
	view, err := s.ForkThreadWithOptions(ctx, meta, source.ThreadID, ForkThreadRequest{ClientRequestID: c.RequestKey, SourceItemID: itemID, pluginConversationID: c.ID})
	if err != nil {
		return c, nil, err
	}
	c, err = s.pluginFlower.Conversation(ctx, owner, bindingID, c.ID)
	return c, view, err
}

func (s *Service) admitPluginFork(ctx context.Context, meta *session.Meta, req ForkThreadRequest, threadID string) error {
	if _, scoped := pluginScope(ctx); scoped && req.pluginConversationID == "" {
		return pluginflower.ErrUnavailable
	}
	return s.admitPluginConversation(ctx, meta, CreateThreadRequest{ClientRequestID: req.ClientRequestID, pluginConversationID: req.pluginConversationID}, threadID)
}
