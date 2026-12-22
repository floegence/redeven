package ai

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	flprovider "github.com/floegence/floret/v7/provider"
	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"

	"github.com/floegence/redeven/internal/ai/toolnames"
)

type runToolSurface struct {
	snapshot           workSnapshot
	PermissionType     FlowerPermissionType
	PermissionSnapshot PermissionSnapshot
	CapabilityContract runCapabilityContract
	FloretToolItems    []fltools.Tool
	HostedTools        []flprovider.HostedToolDefinition
	SystemPrompt       string
	HostContext        map[string]string
}

type runToolSurfaceConfig struct {
	childLimit                     FlowerPermissionType
	provider                       *floretProviderAdapter
	review                         workspaceReviewFunc
	HostLabels                     map[string]string
	SupportsAskUserQuestionBatches bool
	InitialProviderSurface         *flruntime.ProviderToolSurface
}

func (r *run) buildRunToolSurfaceConfig(capabilitySupportsAskUserBatches bool, hostLabels map[string]string) runToolSurfaceConfig {
	return runToolSurfaceConfig{
		HostLabels:                     cloneStringMap(hostLabels),
		SupportsAskUserQuestionBatches: capabilitySupportsAskUserBatches,
	}
}

// One surface is selected before each provider request or tool authorization batch.
// It remains stable until all invocations in that batch finish.
func (r *run) buildRunToolSurface(ctx context.Context, cfg runToolSurfaceConfig, permissionType FlowerPermissionType) (runToolSurface, error) {
	if r == nil {
		return runToolSurface{}, fmt.Errorf("nil run")
	}
	snapshot, err := r.resolveWorkSnapshot(ctx)
	coordinator := snapshot.role != nil
	if err != nil {
		return runToolSurface{}, err
	}
	bindings, err := r.frozenWebToolBindings(cfg.InitialProviderSurface)
	if err != nil {
		return runToolSurface{}, err
	}
	registry := NewInMemoryToolRegistry()
	if err := registerWorkTools(registry, r, snapshot, permissionType, bindings); err != nil {
		return runToolSurface{}, err
	}
	if !coordinator {
		for _, def := range r.mcpManager.toolsForPermission(permissionType) {
			if err := registry.Register(def); err != nil {
				return runToolSurface{}, err
			}
		}
		if r.pluginFlower != nil && !sandboxedPermission(permissionType) {
			for _, def := range mcpToolsForServers(r.pluginFlower.nativeMCP) {
				if err := registry.Register(def); err != nil {
					return runToolSurface{}, err
				}
			}
			for _, def := range append(slices.Clone(r.pluginFlower.tools), r.pluginFlower.mcpResourceTool()...) {
				if err := registry.Register(def); err != nil {
					return runToolSurface{}, err
				}
			}
		}
	}
	permissionFilter := newPermissionToolFilter(!r.noUserInteraction)
	permissionFilter = r.withToolAllowlistFilter(permissionFilter)
	available := registry.Snapshot()
	if r.isolatedAutomation {
		available = slices.DeleteFunc(available, func(d ToolDef) bool { return !isolatedAutomationTool(d.Name) })
	}
	if r.pluginFlower != nil {
		scoped := make([]ToolDef, 0, len(available))
		for _, def := range available {
			if r.pluginFlower.allowsTool(def) {
				scoped = append(scoped, def)
			}
		}
		available = scoped
	}
	if sandboxedPermission(permissionType) {
		available = slices.DeleteFunc(available, func(d ToolDef) bool { return toolnames.IsSharedTerminal(d.Name) })
		available = r.workspaceTools(available, permissionType)
		if cfg.childLimit != "" {
			// A fixed sandbox cannot turn a read-only or approval-gated child
			// into an unattended writer.
			available = slices.DeleteFunc(available, func(def ToolDef) bool {
				return permissionDecisionForTool(cfg.childLimit, def) != ApprovalDecisionAllow
			})
		}
	}
	activeTools := permissionFilter.FilterTools(permissionType, available)
	canObserve := slices.ContainsFunc(activeTools, func(def ToolDef) bool { return def.Name == toolnames.SharedTerminalObserveScreen })
	canInput := slices.ContainsFunc(activeTools, func(def ToolDef) bool { return def.Name == toolnames.SharedTerminalSendInput })
	if !canObserve || !canInput {
		activeTools = slices.DeleteFunc(activeTools, func(def ToolDef) bool {
			return def.Name == toolnames.SharedTerminalCreate || !canObserve && def.Name == toolnames.SharedTerminalSendInput
		})
	}
	if permissionType != FlowerPermissionFullAccess {
		activeTools = slices.DeleteFunc(activeTools, func(def ToolDef) bool {
			return def.Namespace == "builtin.project_worker" && def.Name != "worker_result" || def.Name == "project_automation_create" || def.Namespace == "builtin.project" && def.Mutating
		})
	}
	activeTools = compactComputerToolSurface(activeTools, r.toolAllowlist, cfg.InitialProviderSurface, r.retainedComputerTools)
	if cfg.InitialProviderSurface != nil {
		for i := range activeTools {
			if !isFloretNativeTool(activeTools[i].Name) {
				continue
			}
			for _, saved := range cfg.InitialProviderSurface.ToolDefinitions {
				if toolnames.Historical(saved.Name) == activeTools[i].Name {
					activeTools[i].InputSchema = toolSchemaRaw(saved.InputSchema)
					break
				}
			}
		}
	}
	activeSignals := permissionFilter.FilterTools(permissionType, builtInControlSignalDefinitions())
	if coordinator {
		activeSignals = slices.DeleteFunc(activeSignals, func(def ToolDef) bool { return def.Name != "user_ask" })
	}
	permissionSnapshot := buildPermissionSnapshot(permissionType, activeTools, activeSignals)
	if err := validatePermissionSnapshotConsistency(permissionSnapshot); err != nil {
		return runToolSurface{}, err
	}
	permissionSnapshot, err = r.freezePermissionSnapshot(permissionSnapshot)
	if err != nil {
		return runToolSurface{}, err
	}
	activeTools = filterToolsByNames(activeTools, permissionSnapshot.FloretToolNames)
	activeSignals = filterToolsByNames(activeSignals, permissionSnapshot.PromptCapabilityNames)
	var hosted []flprovider.HostedToolDefinition
	_, searchAllowed := r.toolAllowlist["web_search"]
	if r.webSearch.HostedTool() && (len(r.toolAllowlist) == 0 || searchAllowed) && (r.pluginFlower == nil || slices.Contains(r.pluginFlower.grants.HostTools, "web_search")) {
		hosted = []flprovider.HostedToolDefinition{{Name: "web_search", Type: "web_search", ReplaySafe: true, Options: map[string]any{"wire_shape": r.webSearch.Mode}}}
	}
	if cfg.InitialProviderSurface != nil {
		// Search configuration retains its Turn boundary independently of live
		// permission policy, including when an interaction resumes after restart.
		hosted = cfg.InitialProviderSurface.HostedToolDefinitions
	}
	if coordinator {
		// Nil inherits the previous provider surface in Floret.
		hosted = []flprovider.HostedToolDefinition{}
	} else if sandboxedPermission(permissionType) {
		hosted = nil
	}
	capabilityContract := resolveRunCapabilityContract(r, activeTools, activeSignals, cfg.SupportsAskUserQuestionBatches, hosted...)
	floretToolItems, err := buildFloretTools(r, activeTools, bindings, cfg.review)
	if err != nil {
		return runToolSurface{}, err
	}
	hostContext := cloneStringMap(cfg.HostLabels)
	if hostContext == nil {
		hostContext = map[string]string{}
	}
	hostContext[floretToolHostContextPermissionSnapshotIDKey] = strings.TrimSpace(permissionSnapshot.SnapshotID)
	hostContext[floretToolHostContextPermissionEpochKey] = permissionSurfaceEpoch(permissionSnapshot)
	hostContext[floretToolHostContextAuthorityThreadIDKey] = strings.TrimSpace(r.threadID)
	prompt := buildFlowerSystemPrompt() + r.pluginFlower.prompt()
	if coordinator {
		prompt = coordinatorPrompt(*snapshot.role, activeTools, developmentRequest(r.sessionMeta) != "", len(r.toolAllowlist) == 1 && r.allowsBuiltinCapability("worker_result"))
	} else if sandboxedPermission(permissionType) {
		prompt += "\nWorkspace mode: use only the listed roots. Commands run with private HOME and temporary storage, offline except for approved HTTPS CONNECT destinations. Do not repeat a command with unconfirmed effects."
		if slices.Contains(permissionSnapshot.FloretToolNames, "file_search") {
			prompt += " Use file_search first for code and text searches. Pass the source root in paths when searching a draft. Use the shell for searches only if the user requests a command or the search needs shell features."
		}
		if permissionType == FlowerPermissionAutoApproval && r.canRequestAccess() {
			prompt += " Redi automatically reviews file_write, file_apply_patch, command_run and requests for additional file access before execution. If the user asks for confirmation through Redi, submit the exact proposed call once so Redi can display the approval request. Never assume approval. For command_run request the narrowest extra access with access_reason. Host execution always requires separate human approval. A rejection stops that action."
		} else {
			prompt += " The sandbox is fixed. Only the user can configure access. When blocked, use available alternatives or explain the required resource."
		}
	}
	if slices.Contains(permissionSnapshot.FloretToolNames, toolnames.CommandRun) && slices.Contains(permissionSnapshot.FloretToolNames, toolnames.SharedTerminalObserveScreen) {
		prompt += "\nUse command_run for ordinary commands. Use shared_terminal tools for a specific shared terminal. A snapshot provides context only. Live access requires an active share. Never substitute another terminal or process for the specified session. Use process_id for a command you started. For the user's existing terminal, first call shared_terminal_observe_screen with the supplied terminal_ref, even when the requested action is a shell command."
	}
	return runToolSurface{
		snapshot:           snapshot,
		PermissionType:     permissionType,
		PermissionSnapshot: permissionSnapshot,
		CapabilityContract: capabilityContract,
		FloretToolItems:    floretToolItems,
		HostedTools:        hosted,
		SystemPrompt:       prompt,
		HostContext:        hostContext,
	}, nil
}

func permissionSurfaceEpoch(snapshot PermissionSnapshot) string {
	if snapshot.Version != permissionSnapshotVersionCurrent ||
		strings.TrimSpace(snapshot.SnapshotHash) == "" ||
		strings.TrimSpace(snapshot.RegistryHash) == "" ||
		strings.TrimSpace(snapshot.SchemaHash) == "" ||
		strings.TrimSpace(snapshot.PresentationHash) == "" {
		return ""
	}
	return strings.Join([]string{
		permissionTypeString(snapshot.PermissionType),
		strings.TrimSpace(snapshot.SnapshotHash),
		strings.TrimSpace(snapshot.RegistryHash),
		strings.TrimSpace(snapshot.SchemaHash),
		strings.TrimSpace(snapshot.PresentationHash),
	}, ":")
}

func (r *run) liveThreadPermissions(ctx context.Context) (mode, childLimit FlowerPermissionType, err error) {
	settings, err := r.product.currentThreadSettings(ctx)
	if err != nil {
		return "", "", err
	}
	mode, err = threadPermissionType(settings)
	if err != nil || r.parentPermission == nil {
		return mode, "", err
	}
	parent, err := r.parentPermission(ctx)
	if err != nil {
		return "", "", err
	}
	if sandboxedPermission(parent) {
		return FlowerPermissionWorkspace, mode, nil
	}
	return mode, "", nil
}

func (r *run) liveFloretToolSurface(cfg runToolSurfaceConfig) flruntime.ToolSurfaceProvider {
	return func(ctx context.Context, request flruntime.ToolSurfaceRequest) (flruntime.ToolSurface, error) {
		if err := r.authorizePluginFlower(ctx); err != nil {
			return flruntime.ToolSurface{}, err
		}
		var boundaryStamp string
		if g := r.host.workspaceGrants; g != nil {
			boundaryStamp = g.stamp(g.boundary(r.workspaceAuthority()))
		}
		permission, childLimit, err := r.liveThreadPermissions(ctx)
		if err != nil {
			if ctx.Err() != nil {
				return flruntime.ToolSurface{}, ctx.Err()
			}
			if request.Phase == "provider_request" || request.Phase == "compact" {
				return flruntime.ToolSurface{}, fmt.Errorf("%w: permission facts: %v", flruntime.ErrModelContextUnavailable, err)
			}
			return flruntime.ToolSurface{}, err
		}
		current := cfg
		current.childLimit = childLimit
		if request.Phase == "tool_dispatch" && permission == FlowerPermissionAutoApproval && r.canRequestAccess() {
			// Floret binds this registry to one dispatch batch and its cancellation context.
			r.effectAuthorizations.mu.Lock()
			r.effectAuthorizations.workspacePermits = make(map[floretEffectAuthorizationKey]*workspaceReviewPermit)
			r.effectAuthorizations.mu.Unlock()
			current.review = r.workspaceReviewer(ctx, cfg.provider)
		}
		current.InitialProviderSurface = request.InitialProviderSurface
		surface, err := r.buildRunToolSurface(ctx, current, permission)
		if err != nil {
			return flruntime.ToolSurface{}, err
		}
		if boundaryStamp != "" {
			surface.HostContext[sandboxRevisionKey] = boundaryStamp
		}
		registry := fltools.NewRegistry()
		for _, tool := range surface.FloretToolItems {
			if err := registry.Register(tool); err != nil {
				return flruntime.ToolSurface{}, err
			}
		}
		var snapshot *flruntime.ModelContextSnapshot
		if request.Phase == "provider_request" || request.Phase == "compact" {
			snapshot, err = r.contextForWork(ctx, surface.PermissionType, time.Now, surface.snapshot)
			if err != nil {
				return flruntime.ToolSurface{}, err
			}
		}
		if request.Phase == "provider_request" && snapshot != nil {
			if err := r.shareContext(ctx, request, surface, snapshot); err != nil {
				return flruntime.ToolSurface{}, fmt.Errorf("%w: %w", flruntime.ErrModelContextUnavailable, err)
			}
		}
		return flruntime.ToolSurface{
			ModelContextSnapshot:   snapshot,
			RefreshProviderSurface: true,
			Tools:                  registry, HostedToolDefinitions: surface.HostedTools,
			SystemPrompt: surface.SystemPrompt, HostContext: surface.HostContext,
			Epoch: permissionSurfaceEpoch(surface.PermissionSnapshot), Reason: "thread_permission",
		}, nil
	}
}
