package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"

	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/toolnames"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/sandbox"
	"github.com/floegence/redeven/internal/session"
)

func workspaceTool(name string) bool {
	switch name {
	case toolnames.CommandRun, toolnames.CommandWriteStdin, toolnames.CommandReadOutput, toolnames.CommandTerminate, "file_read", "file_read_many", "file_search", "file_write", "file_apply_patch", "file_present", "path_find", "image_read", "attachment_read", "attachment_materialize", "parent_file_copy":
		return true
	}
	return false
}

// Other host capabilities have independent authority. Do not offer an
// unconfined alternative to a workspace file operation or process launch.
func (r *run) canRequestAccess() bool {
	return !r.noUserInteraction && r.subagentDepth == 0 && r.pluginFlower == nil && !r.isolatedAutomation
}

func (r *run) workspaceTools(tools []ToolDef, mode FlowerPermissionType) []ToolDef {
	out := make([]ToolDef, 0, len(tools))
	for _, d := range tools {
		if d.Source == "mcp" {
			if mode == FlowerPermissionAutoApproval && r.canRequestAccess() {
				out = append(out, d)
			}
			continue
		}
		if r.shouldRouteTargetTool(d.Name) || d.Source == "plugin" || !workspaceLocalTool(d.Name) {
			continue
		}
		if d.Name == "file_search" && d.Source == "builtin" {
			d.Visibility = ToolVisibilitySharedReadonly
		}
		if d.Name == toolnames.CommandRun && mode == FlowerPermissionAutoApproval && r.canRequestAccess() {
			var schema map[string]any
			if err := json.Unmarshal(d.InputSchema, &schema); err != nil {
				continue
			}
			props := schema["properties"].(map[string]any)
			for key, description := range map[string]string{"read_dirs": "Additional absolute directories to read for this command only.", "write_dirs": "Additional absolute directories to write for this command only.", "connect": "Exact public DNS host:port destinations via HTTPS CONNECT for this command only."} {
				props[key] = map[string]any{"type": "array", "description": description, "minItems": 1, "maxItems": 8, "items": map[string]any{"type": "string", "minLength": 1, "maxLength": 1024}}
			}
			props["host_execution"] = map[string]any{"type": "boolean", "description": "Request one unsandboxed host command only when isolation cannot support the task. Never repeat an uncertain effect."}
			props["access_reason"] = map[string]any{"type": "string", "maxLength": 400, "description": "Explain why this one command needs the requested access, in the user's language."}
			d.InputSchema = toolSchemaRaw(schema)
		}
		out = append(out, d)
	}
	return out
}

type WorkspaceGrant struct {
	Kind  string `json:"kind"`
	Value string `json:"value"`
}
type WorkspaceAccessChange struct {
	StopIncompatibleProcesses bool           `json:"stop_incompatible_processes,omitempty"`
	Action                    string         `json:"action"`
	Grant                     WorkspaceGrant `json:"grant"`
}
type WorkspaceAccessView struct {
	Directory string           `json:"directory"`
	Scratch   string           `json:"scratch"`
	Backend   string           `json:"backend"`
	Available bool             `json:"available"`
	Grants    []WorkspaceGrant `json:"grants"`
}
type workspaceOwner struct{ endpoint, namespace, user, channel, thread, cwd string }

func (r *run) workspaceOwner() workspaceOwner {
	o := workspaceOwner{endpoint: r.endpointID, thread: r.threadID, cwd: r.workingDir}
	if m := r.sessionMeta; m != nil {
		o.namespace = m.NamespacePublicID
		o.user = m.UserPublicID
		o.channel = m.ChannelID
	}
	return o
}

type workspaceGrants struct {
	network    *sandbox.Network
	boundaries map[string]*workspaceBoundary
	mu         sync.Mutex
	entries    map[workspaceOwner][]liveWorkspaceGrant
}

type liveWorkspaceGrant struct {
	WorkspaceGrant
	directory os.FileInfo
}

// A grant for a directory expires if that directory is moved or replaced.
func (g *workspaceGrants) list(owner workspaceOwner) []WorkspaceGrant {
	if g == nil || owner.user == "" {
		return nil
	}
	g.mu.Lock()
	saved := g.entries[owner]
	g.mu.Unlock()
	grants := make([]WorkspaceGrant, 0, len(saved))
	for _, item := range saved {
		if item.directory != nil {
			info, err := os.Lstat(item.Value)
			if err != nil || !os.SameFile(item.directory, info) {
				continue
			}
		}
		grants = append(grants, item.WorkspaceGrant)
	}
	return grants
}

func (g *workspaceGrants) store(owner workspaceOwner, grants []WorkspaceGrant) error {
	saved := make([]liveWorkspaceGrant, 0, len(grants))
	for _, grant := range grants {
		item := liveWorkspaceGrant{WorkspaceGrant: grant}
		if grant.Kind != "connect" {
			info, err := os.Lstat(grant.Value)
			if err != nil || !info.IsDir() {
				return filesystemscope.ErrPathOutsideScope
			}
			item.directory = info
		}
		saved = append(saved, item)
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(saved) == 0 {
		delete(g.entries, owner)
		return nil
	}
	if g.entries == nil {
		g.entries = make(map[workspaceOwner][]liveWorkspaceGrant)
	}
	if len(g.entries) >= 256 && g.entries[owner] == nil {
		return errors.New("workspace grant capacity reached")
	}
	g.entries[owner] = saved
	return nil
}

func (g *workspaceGrants) clear(thread string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	for owner := range g.entries {
		if owner.thread == thread {
			delete(g.entries, owner)
		}
	}
}

// WorkspaceAccess is scoped to the live principal. A PATCH changes exactly one
// grant; stale clients cannot replace the entire set or restore revoked grants.
func (s *Service) WorkspaceAccess(ctx context.Context, meta *session.Meta, thread string, change *WorkspaceAccessChange) (WorkspaceAccessView, error) {
	var view WorkspaceAccessView
	if err := requireRWX(meta); err != nil {
		return view, err
	}
	if meta.UserPublicID == "" || thread == "" {
		return view, errors.New("workspace identity unavailable")
	}
	if err := s.requireInteractiveThreadAuthority(ctx, meta.EndpointID, thread); err != nil {
		return view, err
	}
	_, settings, unlock, err := s.lockCanonicalThreadSettingsMutation(ctx, meta.EndpointID, thread)
	if err != nil {
		return view, err
	}
	release := sync.OnceFunc(unlock)
	defer release()
	if !sandboxedPermission(FlowerPermissionType(settings.PermissionType)) || settings.ParentThreadID != "" {
		return view, errors.New("workspace permission required")
	}
	s.mu.Lock()
	r := &run{endpointID: meta.EndpointID, threadID: thread, sessionMeta: meta, scope: s.scope, agentHomeDir: s.agentHomeDir, stateDir: s.stateDir, taskFiles: &s.taskFiles, permissionType: FlowerPermissionType(settings.PermissionType)}
	r.host = runHostCapabilities{authorityThreadID: thread, pluginCreation: s.pluginCreation, workspaceGrants: &s.workspaceGrants}
	s.mu.Unlock()
	space, err := existingTaskFiles(r.stateDir, thread)
	if err != nil {
		return view, err
	}
	r.workingDir = settings.EffectiveWorkingDir(space.Scratch)
	r.projectDir = r.workingDir
	owner := r.workspaceOwner()
	grants := s.workspaceGrants.list(owner)
	if change != nil {
		switch change.Action {
		case "add":
			if change.Grant.Kind == "read" || change.Grant.Kind == "write" {
				if change.Grant.Value == r.workingDir || change.Grant.Value == space.Scratch {
					return view, errors.New("directory is already part of the workspace")
				}
				// Changing a directory from write to read must actually narrow it.
				grants = slices.DeleteFunc(grants, func(item WorkspaceGrant) bool { return item.Kind != "connect" && item.Value == change.Grant.Value })
			}
			if !slices.Contains(grants, change.Grant) {
				grants = append(grants, change.Grant)
			}
		case "remove":
			grants = slices.DeleteFunc(grants, func(item WorkspaceGrant) bool { return item == change.Grant })
		case "clear":
			grants = nil
		default:
			return view, errors.New("invalid workspace operation")
		}
		if len(grants) > 24 {
			return view, errors.New("workspace grant limit reached")
		}
	}
	view = WorkspaceAccessView{Directory: r.workingDir, Scratch: space.Scratch, Grants: append([]WorkspaceGrant{}, grants...), Backend: map[string]string{"darwin": "Seatbelt", "linux": "Bubblewrap"}[runtime.GOOS]}
	scope, err := r.workspaceScope(grants)
	if err != nil && change != nil && change.Action == "add" {
		return WorkspaceAccessView{}, err
	}
	if change != nil {
		boundary := s.workspaceGrants.boundary(thread)
		if !boundary.TryLock() {
			return view, ErrThreadBusy
		}
		unlockBoundary := sync.OnceFunc(boundary.Unlock)
		defer unlockBoundary()
		previous := s.workspaceGrants.list(owner)
		if slices.ContainsFunc(previous, func(g WorkspaceGrant) bool { return !slices.Contains(grants, g) }) {
			if err := s.settleWorkspaceProcesses(ctx, thread, &owner, grants, change.StopIncompatibleProcesses); err != nil {
				return view, err
			}
		}
		if err := s.workspaceGrants.store(owner, grants); err != nil {
			return WorkspaceAccessView{}, err
		}
		boundary.revision.Add(1)
		unlockBoundary()
	}
	release()
	if err == nil {
		view.Available = scope.Sandbox.Probe(ctx, scope.WorkingDirAbs) == nil
	}
	return view, nil
}

func (r *run) workspaceScope(grants []WorkspaceGrant) (runPathScope, error) {
	base, err := r.basePathScope()
	if err != nil {
		return runPathScope{}, err
	}
	space, err := r.prepareTaskFiles()
	if err != nil {
		return runPathScope{}, err
	}
	state, err := filepath.EvalSymlinks(r.stateDir)
	if err != nil {
		return runPathScope{}, err
	}
	p := &sandbox.Policy{Scratch: space.Scratch}
	if g := r.host.workspaceGrants; g != nil {
		p.Route = g.network.Route()
	}
	add := func(path string, write bool) error {
		if !filepath.IsAbs(path) || filepath.Clean(path) != path || strings.TrimSpace(path) != path {
			return filesystemscope.ErrPathOutsideScope
		}
		resolved, e := base.Registry.Resolve(path, filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true, ForWrite: write})
		if e != nil {
			return e
		}
		if resolved.RealAbs != path || !resolved.Permissions.Read {
			return filesystemscope.ErrPathOutsideScope
		}
		if path != space.Scratch && path != base.draftSource && !safeWorkspaceDirectory(path, state, r.agentHomeDir) {
			return filesystemscope.ErrPathOutsideScope
		}
		for i, root := range p.Roots {
			if root.Path == path {
				p.Roots[i].Write = root.Write || write
				return nil
			}
		}
		p.Roots = append(p.Roots, sandbox.Root{Path: path, Write: write})
		return nil
	}
	if err = add(space.Scratch, true); err != nil {
		return runPathScope{}, err
	}
	cwd := base.WorkingDirAbs
	resolved, err := base.Registry.Resolve(cwd, filesystemscope.ResolveOptions{RequireDir: true})
	if err != nil {
		return runPathScope{}, err
	}
	if err = add(cwd, resolved.Permissions.Write); err != nil {
		return runPathScope{}, err
	}
	if base.draftSource != "" {
		if err = add(base.draftSource, true); err != nil {
			return runPathScope{}, err
		}
	}
	for _, g := range grants {
		switch g.Kind {
		case "read", "write":
			if g.Value == base.draftSource {
				return runPathScope{}, errors.New("directory is already part of the workspace")
			}
			err = add(g.Value, g.Kind == "write")
		case "connect":
			err = sandbox.ValidateDestination(g.Value)
			p.Connect = append(p.Connect, g.Value)
		default:
			err = errors.New("invalid workspace access kind")
		}
		if err != nil {
			return runPathScope{}, err
		}
	}
	// A nested Registry policy may only narrow an enclosing grant.
	for _, nested := range base.Registry.PathContext().Roots {
		for _, root := range slices.Clone(p.Roots) {
			if nested.PathReal != root.Path && taskPathWithin(nested.PathReal, root.Path) && (!nested.Permissions.Read || !nested.Permissions.Write) {
				if !nested.Permissions.Read {
					return runPathScope{}, filesystemscope.ErrReadDenied
				}
				if err = add(nested.PathReal, false); err != nil {
					return runPathScope{}, err
				}
			}
		}
	}
	if err = p.Validate(cwd); err != nil {
		return runPathScope{}, err
	}
	var roots []filesystemscope.Root
	for i, root := range p.Roots {
		id := fmt.Sprintf("workspace-%d", i)
		roots = append(roots, filesystemscope.Root{ID: id, Label: filepath.Base(root.Path), PathAbs: root.Path, Permissions: filesystemscope.PermissionSet{Read: true, Write: root.Write}})
	}
	hidden, readonly := p.Protected()
	registry, err := filesystemscope.NewRestrictedRegistry(cwd, roots, hidden, readonly)
	if err != nil {
		return runPathScope{}, err
	}
	return runPathScope{Registry: registry, WorkingDirAbs: cwd, Sandbox: p, Grants: grants}, nil
}
func (r *run) runPathScope() (runPathScope, error) {
	if !sandboxedPermission(r.currentPermissionType()) {
		return r.basePathScope()
	}
	return r.workspaceScope(r.host.workspaceGrants.list(r.workspaceOwner()))
}

func hasAccessRequest(args map[string]any) bool {
	for _, name := range []string{"read_dirs", "write_dirs", "connect", "host_execution", "access_reason"} {
		if _, ok := args[name]; ok {
			return true
		}
	}
	return false
}

func terminalAccess(args map[string]any) (grants []WorkspaceGrant, host bool) {
	host, _ = args["host_execution"].(bool)
	for _, pair := range [][2]string{{"read_dirs", "read"}, {"write_dirs", "write"}, {"connect", "connect"}} {
		for _, value := range extractStringSlice(args[pair[0]]) {
			grants = append(grants, WorkspaceGrant{pair[1], value})
		}
	}
	return grants, host
}
func (r *run) workspaceTerminalResources(inv fltools.Invocation[map[string]any], review workspaceReviewFunc) ([]fltools.ResourceRef, error) {
	refs, err := floretToolResources(inv)
	if err != nil {
		return nil, err
	}
	mode := r.currentPermissionType()
	if hasAccessRequest(inv.Args) && (mode != FlowerPermissionAutoApproval || review == nil || !r.canRequestAccess()) {
		return nil, sandboxDenied()
	}
	grants, host := terminalAccess(inv.Args)
	reason := strings.TrimSpace(anyToString(inv.Args["access_reason"]))
	if host || len(grants) > 0 {
		if reason == "" || r.noUserInteraction || r.subagentDepth != 0 || host && len(grants) > 0 || host && anyToString(inv.Args["stdin"]) != "" {
			return nil, &fltools.PreparationError{Code: "permission_denied", Message: "Request a single access scope with an explanation. Host execution requires an interactive parent and no initial stdin."}
		}
		refs = append(refs, fltools.ResourceRef{Kind: "access_reason", Value: reason})
		if host {
			refs = append(refs, fltools.ResourceRef{Kind: "host_execution", Value: "once"})
		}
		for _, g := range grants {
			refs = append(refs, fltools.ResourceRef{Kind: "workspace_" + g.Kind, Value: g.Value})
		}
	}
	scope, cwd, err := r.commandScope(mode, inv.Args)
	if err != nil && mode == FlowerPermissionWorkspace {
		return nil, sandboxDenied()
	}
	if err != nil {
		return nil, &fltools.PreparationError{Code: "permission_denied", Message: "Workspace access unavailable: " + err.Error()}
	}
	refs = slices.DeleteFunc(refs, func(ref fltools.ResourceRef) bool { return ref.Kind == "working_directory" })
	refs = append(refs, fltools.ResourceRef{Kind: "working_directory", Value: cwd})
	if !host {
		if err = scope.Sandbox.Probe(context.Background(), cwd); err != nil {
			return nil, &fltools.PreparationError{Code: "sandbox_unavailable", Message: err.Error()}
		}
		if review != nil && mode == FlowerPermissionAutoApproval {
			return r.reviewResources(inv, scope, cwd, refs, review)
		}
	}
	return refs, nil
}

func safeWorkspaceDirectory(path, state, home string) bool {
	if home == "" || state == "" || path == "/" || path == "/tmp" || path == "/private/tmp" || path == "/private" || path == "/var" || path == "/private/var" || path == "/Users" || path == "/home" || path == "/Volumes" {
		return false
	}
	if userHome, err := os.UserHomeDir(); err == nil && taskPathWithin(userHome, path) {
		return false
	}
	if filepath.Base(state) == "local-environment" {
		state = filepath.Dir(state)
	}
	if taskPathWithin(state, path) || taskPathWithin(path, state) || taskPathWithin(home, path) {
		return false
	}
	for _, reserved := range []string{"/dev", "/proc", "/sys", "/run", "/etc", "/private/etc", "/var/run", "/private/var/run", "/System", "/bin", "/usr", "/sbin", "/opt/homebrew"} {
		if taskPathWithin(path, reserved) {
			return false
		}
	}
	for _, part := range strings.Split(strings.ToLower(path), string(filepath.Separator)) {
		switch part {
		case ".ssh", ".gnupg", ".aws", ".kube", ".docker", ".redeven", ".git", ".config", ".codex", ".claude", ".agents", ".vscode", ".idea", ".env":
			return false
		}
	}

	return true
}

func workspaceLocalTool(name string) bool {
	switch name {
	case "okf_get_index", "okf_search", "okf_open", "subagent_manage", "subagent_report", "subagent_read_events":
		return true
	}
	return workspaceTool(name) || isThreadQueryTool(name)
}

// Resolve both cwd spellings under the same scope before approval and dispatch.
func (r *run) commandScope(mode FlowerPermissionType, args map[string]any) (runPathScope, string, error) {
	var scope runPathScope
	var err error
	if hasAccessRequest(args) && (mode != FlowerPermissionAutoApproval || !r.canRequestAccess()) {
		return scope, "", sandboxDenied()
	}
	extra, host := terminalAccess(args)
	if sandboxedPermission(mode) && !host {
		scope, err = r.workspaceScope(append(r.host.workspaceGrants.list(r.workspaceOwner()), extra...))
		scope.Extra = extra
	} else {
		scope, err = r.basePathScope()
	}
	if err != nil {
		return scope, "", mapToolCwdError(err)
	}
	cwd, err := scope.terminalCwd(anyToString(args["cwd"]), anyToString(args["workdir"]))
	if err != nil {
		return scope, "", err
	}
	if cwd == "" {
		cwd = scope.WorkingDirAbs
	}
	resolved, err := scope.Registry.Resolve(scope.resolveInput(cwd), filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
	if err != nil {
		return scope, "", mapToolCwdError(err)
	}
	return scope, resolved.RealAbs, nil
}

type workspaceCommandKey struct{}

// Existing commands keep their launch policy. Later input cannot reuse a
// one-command approval, another principal's access or a revoked grant.
func (p *commandProcess) permitsInput(mode FlowerPermissionType, owner workspaceOwner, current *workspaceGrants) bool {
	if p.oneShot {
		return false
	}
	if !p.sandboxed {
		return !sandboxedPermission(mode)
	}
	if !sandboxedPermission(mode) || owner != p.owner {
		return false
	}
	grants := current.list(owner)
	for _, required := range p.grants {
		if !slices.Contains(grants, required) {
			return false
		}
	}
	return true
}
