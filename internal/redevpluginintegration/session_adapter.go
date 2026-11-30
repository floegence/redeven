package redevpluginintegration

import (
	"container/list"
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redeven/internal/sessionhop"
	"github.com/floegence/redevplugin/v3/pkg/host"
	"github.com/floegence/redevplugin/v3/pkg/manifest"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
)

type sessionPermissions struct {
	read    bool
	write   bool
	execute bool
	admin   bool
}

// sessionAdapter is the single authenticated-session boundary shared by the
// embeddable Host and its HTTP adapter. Identity is resolved from Redeven's
// authenticated channel and never accepted from plugin or HTTP payloads.
type sessionAdapter struct {
	resolver      *sessionResolver
	policy        policyAdapter
	authorization authorizationAdapter
	webSecurity   webSecurityGuard
}

func newSessionAdapter(resolve func(channelID string) (*session.Meta, bool), permissionPolicy *config.PermissionPolicy) (*sessionAdapter, error) {
	if resolve == nil {
		return nil, errors.New("session resolver is required")
	}
	if permissionPolicy == nil {
		return nil, errors.New("permission policy is required")
	}
	permissionPolicy = clonePermissionPolicy(permissionPolicy)
	if err := permissionPolicy.Validate(); err != nil {
		return nil, err
	}
	cache := newSessionPermissionCache()
	resolver := &sessionResolver{
		resolve:          resolve,
		permissionPolicy: permissionPolicy,
		cache:            cache,
	}
	cache.refresh = resolver.resolveCurrent
	return &sessionAdapter{
		resolver:      resolver,
		policy:        policyAdapter{sessions: cache},
		authorization: authorizationAdapter{sessions: cache},
		webSecurity: webSecurityGuard{
			resolver: resolver,
			sessions: cache,
		},
	}, nil
}

func clonePermissionPolicy(source *config.PermissionPolicy) *config.PermissionPolicy {
	if source == nil {
		return nil
	}
	cloneSet := func(value *config.PermissionSet) *config.PermissionSet {
		if value == nil {
			return nil
		}
		copy := *value
		return &copy
	}
	cloneMap := func(values map[string]*config.PermissionSet) map[string]*config.PermissionSet {
		if values == nil {
			return nil
		}
		copy := make(map[string]*config.PermissionSet, len(values))
		for key, value := range values {
			copy[key] = cloneSet(value)
		}
		return copy
	}
	return &config.PermissionPolicy{
		SchemaVersion: source.SchemaVersion,
		LocalMax:      cloneSet(source.LocalMax),
		ByUser:        cloneMap(source.ByUser),
		ByApp:         cloneMap(source.ByApp),
	}
}

func (a *sessionAdapter) EvaluateLocalPolicy(ctx context.Context, session sessionctx.Context, plugin host.PluginRef, method manifest.MethodSpec) (host.PolicyDecision, error) {
	if a == nil {
		return host.PolicyDeny, errors.New("session adapter is not configured")
	}
	return a.policy.EvaluateLocalPolicy(ctx, session, plugin, method)
}

func (a *sessionAdapter) DeveloperModeEnabled(ctx context.Context, session sessionctx.Context) (bool, error) {
	if a == nil {
		return false, errors.New("session adapter is not configured")
	}
	return a.policy.DeveloperModeEnabled(ctx, session)
}

func (a *sessionAdapter) LocalGeneratedPluginsEnabled(ctx context.Context, session sessionctx.Context) (bool, error) {
	if a == nil {
		return false, errors.New("session adapter is not configured")
	}
	return a.policy.LocalGeneratedPluginsEnabled(ctx, session)
}

func (a *sessionAdapter) Authorize(ctx context.Context, req host.AuthorizationRequest) error {
	if a == nil {
		return errors.New("session adapter is not configured")
	}
	return a.authorization.Authorize(ctx, req)
}

type resolvedSession struct {
	context          sessionctx.Context
	channelID        string
	permissions      sessionPermissions
	codeSpaceID      string
	ownerUser        string
	ownerEnvironment string
}

// ResolveCurrentMeta reopens the authenticated channel at every continuation.
// Cached plugin identity locates a session; it never creates session authority.
func (r *sessionResolver) ResolveCurrentMeta(ctx context.Context, expected sessionctx.Context) (*session.Meta, error) {
	if r == nil || r.resolve == nil || r.cache == nil {
		return nil, sessionctx.ErrSessionRequired
	}
	previous, ok := r.cache.lookup(expected)
	if !ok || previous.channelID == "" {
		return nil, sessionctx.ErrSessionRequired
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	meta, ok := r.resolve(previous.channelID)
	if !ok || meta == nil {
		return nil, sessionctx.ErrSessionRequired
	}
	current, err := r.resolvedSessionFromMeta(previous.channelID, meta)
	if err != nil || current.context != expected {
		return nil, sessionctx.ErrSessionRequired
	}
	r.cache.Put(current)
	copy := *meta
	copy.CanRead = current.permissions.read
	copy.CanWrite = current.permissions.write
	copy.CanExecute = current.permissions.execute
	copy.CanAdmin = current.permissions.admin
	return &copy, nil
}

type sessionPermissionCache struct {
	mu       sync.Mutex
	refresh  func(resolvedSession) (resolvedSession, bool)
	sessions map[string]*list.Element
	recency  *list.List
	max      int
}

type sessionPermissionCacheEntry struct {
	ownerSessionHash string
	resolved         resolvedSession
}

const maxCachedPluginSessions = 1024

func newSessionPermissionCache() *sessionPermissionCache {
	return &sessionPermissionCache{
		sessions: map[string]*list.Element{},
		recency:  list.New(),
		max:      maxCachedPluginSessions,
	}
}

func (c *sessionPermissionCache) Put(value resolvedSession) {
	if c == nil || !value.context.Valid() {
		return
	}
	c.mu.Lock()
	if existing := c.sessions[value.context.OwnerSessionHash]; existing != nil {
		existing.Value.(*sessionPermissionCacheEntry).resolved = value
		c.recency.MoveToFront(existing)
		c.mu.Unlock()
		return
	}
	element := c.recency.PushFront(&sessionPermissionCacheEntry{
		ownerSessionHash: value.context.OwnerSessionHash,
		resolved:         value,
	})
	c.sessions[value.context.OwnerSessionHash] = element
	if c.recency.Len() > c.max {
		oldest := c.recency.Back()
		entry := oldest.Value.(*sessionPermissionCacheEntry)
		delete(c.sessions, entry.ownerSessionHash)
		c.recency.Remove(oldest)
	}
	c.mu.Unlock()
}

func (c *sessionPermissionCache) Get(session sessionctx.Context) (resolvedSession, bool) {
	resolved, ok := c.lookup(session)
	if !ok || c.refresh == nil {
		return resolved, ok
	}
	return c.refresh(resolved)
}

func (r *sessionResolver) resolveCurrent(previous resolvedSession) (resolvedSession, bool) {
	meta, ok := r.resolve(previous.channelID)
	if !ok || meta == nil {
		return resolvedSession{}, false
	}
	current, err := r.resolvedSessionFromMeta(previous.channelID, meta)
	if err != nil || current.context != previous.context {
		return resolvedSession{}, false
	}
	return current, true
}

func (c *sessionPermissionCache) lookup(session sessionctx.Context) (resolvedSession, bool) {
	if c == nil || !session.Valid() {
		return resolvedSession{}, false
	}
	c.mu.Lock()
	element := c.sessions[session.OwnerSessionHash]
	if element == nil {
		c.mu.Unlock()
		return resolvedSession{}, false
	}
	entry := element.Value.(*sessionPermissionCacheEntry)
	if entry.resolved.context != session {
		c.mu.Unlock()
		return resolvedSession{}, false
	}
	c.recency.MoveToFront(element)
	resolved := entry.resolved
	c.mu.Unlock()
	return resolved, true
}

type sessionResolver struct {
	storageOwner     *pluginStorageOwner
	loadConfig       func() (*config.Config, error)
	resolve          func(channelID string) (*session.Meta, bool)
	permissionPolicy *config.PermissionPolicy
	cache            *sessionPermissionCache
}

func (r *sessionResolver) ResolveSession(_ context.Context, channelID string) (sessionctx.Context, error) {
	channelID = strings.TrimSpace(channelID)
	if channelID == "" {
		return sessionctx.Context{}, errors.New("channel_id is required")
	}
	if r == nil || r.resolve == nil || r.cache == nil {
		return sessionctx.Context{}, errors.New("session resolver is not configured")
	}
	meta, ok := r.resolve(channelID)
	if !ok || meta == nil {
		return sessionctx.Context{}, errors.New("session is not available")
	}
	resolved, err := r.resolvedSessionFromMeta(channelID, meta)
	if err != nil {
		return sessionctx.Context{}, err
	}
	if !resolved.context.Valid() {
		return sessionctx.Context{}, sessionctx.ErrSessionRequired
	}
	r.cache.Put(resolved)
	return resolved.context, nil
}

func (r *sessionResolver) ResolveRequest(ctx context.Context, req *http.Request) (sessionctx.Context, error) {
	if req == nil || routeRoleFromRequest(req) != RouteRoleEnvTrusted {
		return sessionctx.Context{}, sessionctx.ErrSessionRequired
	}
	channelID := strings.TrimSpace(req.Header.Get(sessionhop.HeaderChannelID))
	if channelID == "" {
		return sessionctx.Context{}, errors.New("authenticated channel header is required")
	}
	return r.ResolveSession(ctx, channelID)
}

func (r *sessionResolver) resolvedSessionFromMeta(expectedChannelID string, meta *session.Meta) (resolvedSession, error) {
	if r == nil || r.permissionPolicy == nil || meta == nil {
		return resolvedSession{}, sessionctx.ErrSessionRequired
	}
	sessionContext, policy, err := r.sessionPolicy(expectedChannelID, meta)
	if err != nil {
		return resolvedSession{}, err
	}
	userID := strings.TrimSpace(meta.UserPublicID)
	cap := policy.ResolveCap(userID, meta.FloeApp)
	personal := meta.PersonalOwner()
	return resolvedSession{
		channelID: expectedChannelID,
		context: func() sessionctx.Context {
			sessionContext.CanRead = meta.CanRead && cap.Read
			sessionContext.CanWrite = meta.CanWrite && cap.Write
			return sessionContext
		}(),
		permissions: sessionPermissions{
			read:    meta.CanRead && cap.Read,
			write:   meta.CanWrite && cap.Write,
			execute: meta.CanExecute && cap.Execute,
			admin:   meta.CanAdmin,
		},
		codeSpaceID: strings.TrimSpace(meta.CodeSpaceID),
		ownerUser:   personal.User, ownerEnvironment: personal.Environment,
	}, nil
}

func (r *sessionResolver) sessionPolicy(channel string, meta *session.Meta) (sessionctx.Context, *config.PermissionPolicy, error) {
	if r.storageOwner == nil {
		identity, err := canonicalPluginSessionContextFromMeta(channel, meta)
		return identity, r.permissionPolicy, err
	}
	if r.loadConfig == nil {
		return sessionctx.Context{}, nil, sessionctx.ErrSessionRequired
	}
	cfg, err := r.loadConfig()
	if err != nil || cfg == nil || cfg.PermissionPolicy == nil || cfg.PermissionPolicy.Validate() != nil {
		return sessionctx.Context{}, nil, sessionctx.ErrSessionRequired
	}
	identity, err := r.storageOwner.sessionContext(channel, meta, cfg)
	return identity, cfg.PermissionPolicy, err
}

func canonicalPluginSessionContextFromMeta(expectedChannelID string, meta *session.Meta) (sessionctx.Context, error) {
	if meta == nil {
		return sessionctx.Context{}, sessionctx.ErrSessionRequired
	}
	expectedChannelID = strings.TrimSpace(expectedChannelID)
	channelID := strings.TrimSpace(meta.ChannelID)
	userID := strings.TrimSpace(meta.UserPublicID)
	environmentID := strings.TrimSpace(meta.EndpointID)
	if expectedChannelID == "" || channelID == "" || userID == "" || environmentID == "" ||
		channelID != expectedChannelID || channelID != meta.ChannelID || userID != meta.UserPublicID || environmentID != meta.EndpointID {
		return sessionctx.Context{}, sessionctx.ErrSessionRequired
	}
	return sessionctx.Context{
		OwnerSessionHash:     hashID("session", channelID),
		OwnerUserHash:        hashID("user", userID),
		OwnerEnvHash:         hashID("env", environmentID),
		SessionChannelIDHash: hashID("channel", channelID),
	}, nil
}

type policyAdapter struct {
	sessions *sessionPermissionCache
}

func (p *policyAdapter) EvaluateLocalPolicy(_ context.Context, session sessionctx.Context, _ host.PluginRef, method manifest.MethodSpec) (host.PolicyDecision, error) {
	resolved, ok := p.sessions.Get(session)
	if !ok || !permissionAllowsEffect(resolved.permissions, method.Effect) {
		return host.PolicyDeny, nil
	}
	return host.PolicyAllow, nil
}

func (p *policyAdapter) DeveloperModeEnabled(context.Context, sessionctx.Context) (bool, error) {
	return false, nil
}

func (p *policyAdapter) LocalGeneratedPluginsEnabled(context.Context, sessionctx.Context) (bool, error) {
	return false, nil
}

func permissionAllowsEffect(perms sessionPermissions, effect manifest.MethodEffect) bool {
	switch effect {
	case manifest.MethodEffectRead:
		return perms.read
	case manifest.MethodEffectWrite:
		return perms.write
	case manifest.MethodEffectExecute:
		return perms.execute
	case manifest.MethodEffectDelete:
		return perms.write && perms.execute
	case manifest.MethodEffectAdmin:
		return perms.admin
	default:
		return false
	}
}

type authorizationAdapter struct {
	sessions      *sessionPermissionCache
	authorPreview bool
}

func (a *authorizationAdapter) Authorize(_ context.Context, req host.AuthorizationRequest) error {
	if !req.Session.Valid() || !req.Action.Valid() || !req.Target.Kind.Valid() || req.Target.Kind != req.Action.Resource() {
		return host.ErrActionDenied
	}
	if !authorizationTargetMatchesSession(req.Session, req.Target) {
		return host.ErrActionDenied
	}
	for _, target := range req.RelatedTargets {
		if !target.Kind.Valid() || !authorizationTargetMatchesSession(req.Session, target) {
			return host.ErrActionDenied
		}
	}
	resolved, ok := a.sessions.Get(req.Session)
	if !ok {
		return host.ErrActionDenied
	}
	allowed := permissionsAllowAction(resolved.permissions, req.Action)
	if a.authorPreview && req.Action == host.ManagementActionUninstallPlugin {
		// Removing an owned draft already requires RWX, not environment admin.
		// Only the isolated preview Host uses this authorization adapter.
		allowed = resolved.permissions.read && resolved.permissions.write && resolved.permissions.execute
	}
	if !allowed {
		return host.ErrActionDenied
	}
	return nil
}

func authorizationTargetMatchesSession(session sessionctx.Context, target host.AuthorizationTarget) bool {
	if target.Scope == nil {
		return true
	}
	if err := target.Scope.Validate(); err != nil || target.Scope.OwnerEnvHash != session.OwnerEnvHash {
		return false
	}
	return target.Scope.Kind != sessionctx.ScopeUser || target.Scope.OwnerUserHash == session.OwnerUserHash
}

func permissionsAllowAction(perms sessionPermissions, action host.ManagementAction) bool {
	dataPlane := perms.read || perms.write || perms.execute || perms.admin
	switch action {
	case host.ManagementActionOpenSurface,
		host.ManagementActionSurfaceMethods,
		host.ManagementActionRevokeSessionScope,
		host.ManagementActionFinalizeSessionScope,
		host.ManagementActionPrepareSurface,
		host.ManagementActionMintBridgeToken,
		host.ManagementActionDisposeSurface,
		host.ManagementActionListIntents,
		host.ManagementActionListPlugins,
		host.ManagementActionListConnections,
		host.ManagementActionListFeatures,
		host.ManagementActionListPermissionGrants,
		host.ManagementActionGetPermissionRequirements,
		host.ManagementActionGetSecurityPolicy,
		host.ManagementActionListSecurityPolicies,
		host.ManagementActionListDiagnosticEvents,
		host.ManagementActionListExecutions,
		host.ManagementActionGetExecution,
		host.ManagementActionListExecutionEvents,
		host.ManagementActionGetRuntimeHealth,
		host.ManagementActionListRetainedData,
		host.ManagementActionInspectRetainedRecovery,
		host.ManagementActionGetRetainedRecoveryStatus,
		host.ManagementActionGetSettingsSchema,
		host.ManagementActionGetPluginSettings:
		return perms.read
	case host.ManagementActionCallPluginMethod,
		host.ManagementActionPrepareMethodConfirmation,
		host.ManagementActionRejectSurfaceConfirmation,
		host.ManagementActionInvokeIntent,
		host.ManagementActionCancelExecution:
		return dataPlane
	case host.ManagementActionMintConnectionGrant,
		host.ManagementActionMintNetworkHandleGrant,
		host.ManagementActionMintStorageHandleGrant:
		return perms.execute
	case host.ManagementActionDeleteRetainedData,
		host.ManagementActionCleanupExpiredRetainedData,
		host.ManagementActionExportPluginData,
		host.ManagementActionDeleteExportedPluginData,
		host.ManagementActionImportPluginData,
		host.ManagementActionCommitRetainedRecovery,
		host.ManagementActionPatchPluginSettings:
		return perms.write
	case host.ManagementActionReviewConnection,
		host.ManagementActionApproveConnection,
		host.ManagementActionCancelConnectionReview,
		host.ManagementActionRevokeConnection:
		return perms.admin && perms.read && perms.write && perms.execute
	case host.ManagementActionImportLocalPackage,
		host.ManagementActionInspectExternalPackage,
		host.ManagementActionListRepositoryPlugins,
		host.ManagementActionSetAutomaticUpdates,
		host.ManagementActionInstallInspectedPackage,
		host.ManagementActionUpdateLocalPackage,
		host.ManagementActionDowngradePlugin,
		host.ManagementActionEnablePlugin,
		host.ManagementActionDisablePlugin,
		host.ManagementActionUninstallPlugin,
		host.ManagementActionGrantPermission,
		host.ManagementActionRevokePermission,
		host.ManagementActionPutSecurityPolicy,
		host.ManagementActionDeleteSecurityPolicy,
		host.ManagementActionBindSecretRef,
		host.ManagementActionTestSecretRef,
		host.ManagementActionDeleteSecretRef,
		host.ManagementActionStartRuntime,
		host.ManagementActionStopRuntime,
		host.ManagementActionRecoverEnabledPlugins:
		return perms.admin
	default:
		return false
	}
}
