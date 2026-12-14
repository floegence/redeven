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
	PermissionType     FlowerPermissionType
	PermissionSnapshot PermissionSnapshot
	CapabilityContract runCapabilityContract
	FloretToolItems    []fltools.Tool
	HostedTools        []flprovider.HostedToolDefinition
	SystemPrompt       string
	HostContext        map[string]string
}

type runToolSurfaceConfig struct {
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
func (r *run) buildRunToolSurface(cfg runToolSurfaceConfig, permissionType FlowerPermissionType) (runToolSurface, error) {
	if r == nil {
		return runToolSurface{}, fmt.Errorf("nil run")
	}
	bindings, err := r.frozenWebToolBindings(cfg.InitialProviderSurface)
	if err != nil {
		return runToolSurface{}, err
	}
	registry := NewInMemoryToolRegistry()
	if err := registerBuiltInTools(registry, r, bindings); err != nil {
		return runToolSurface{}, err
	}
	for _, def := range r.mcpManager.toolsForPermission(permissionType) {
		if err := registry.Register(def); err != nil {
			return runToolSurface{}, err
		}
	}
	if r.pluginFlower != nil && permissionType != FlowerPermissionWorkspace {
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
	if permissionType == FlowerPermissionWorkspace {
		available = r.workspaceTools(available)
	}
	activeTools := permissionFilter.FilterTools(permissionType, available)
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
	if permissionType == FlowerPermissionWorkspace {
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
	if permissionType == FlowerPermissionWorkspace {
		prompt += "\nWorkspace mode: use only the listed roots. Commands run with private HOME and temporary storage, offline except for approved HTTPS CONNECT destinations. Request the narrowest extra access with access_reason. A host command needs separate one-time approval. Do not repeat a command with unconfirmed effects."
	}
	return runToolSurface{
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

func (r *run) liveThreadPermissionType(ctx context.Context) (FlowerPermissionType, error) {
	settings, err := r.product.currentThreadSettings(ctx)
	if err != nil {
		return "", err
	}
	return threadPermissionType(settings)
}

func (r *run) liveFloretToolSurface(cfg runToolSurfaceConfig) flruntime.ToolSurfaceProvider {
	return func(ctx context.Context, request flruntime.ToolSurfaceRequest) (flruntime.ToolSurface, error) {
		if err := r.authorizePluginFlower(ctx); err != nil {
			return flruntime.ToolSurface{}, err
		}
		permission, err := r.liveThreadPermissionType(ctx)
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
		if request.Phase == "tool_dispatch" && permission == FlowerPermissionWorkspace && cfg.provider != nil &&
			r.subagentDepth == 0 && !r.noUserInteraction && r.pluginFlower == nil && !r.isolatedAutomation {
			// Floret binds this registry to one dispatch batch and its cancellation context.
			r.effectAuthorizations.mu.Lock()
			r.effectAuthorizations.reviewed = make(map[floretEffectAuthorizationKey]*workspaceReviewPermit)
			r.effectAuthorizations.mu.Unlock()
			current.review = r.workspaceReviewer(ctx, cfg.provider)
		}
		current.InitialProviderSurface = request.InitialProviderSurface
		surface, err := r.buildRunToolSurface(current, permission)
		if err != nil {
			return flruntime.ToolSurface{}, err
		}
		registry := fltools.NewRegistry()
		for _, tool := range surface.FloretToolItems {
			if err := registry.Register(tool); err != nil {
				return flruntime.ToolSurface{}, err
			}
		}
		var snapshot *flruntime.ModelContextSnapshot
		if request.Phase == "provider_request" || request.Phase == "compact" {
			snapshot, err = r.collectModelContextSnapshot(ctx, surface.PermissionType, time.Now)
			if err != nil {
				return flruntime.ToolSurface{}, err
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
