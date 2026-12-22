package ai

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"slices"
	"time"

	flruntime "github.com/floegence/floret/v7/runtime"
	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/ai/toolnames"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/sandbox"
	"github.com/google/uuid"
)

// A fresh run and terminal manager give the Worker no handles to the role's
// own files, live terminals, task coordination or ordinary chat operations.
type rediWorkspace struct {
	activity    *workerActivity
	run         *run
	scope       runPathScope
	rules       []flruntime.MessageContextItem
	terminals   *commandProcessManager
	identity    string
	permissions PermissionSnapshot
}

func newRediWorkspace(ctx context.Context, parent *run, dir, identity, work string) (*rediWorkspace, error) {
	if got, err := workerDirectoryIdentity(dir); err != nil || got != identity {
		return nil, ErrDeliveryRepository
	}
	space, err := prepareTaskFiles(parent.stateDir, work)
	if err != nil {
		return nil, err
	}
	policy := &sandbox.Policy{Scratch: space.Scratch, Roots: []sandbox.Root{{Path: dir, Write: true}, {Path: space.Scratch, Write: true}}}
	if err = policy.Validate(dir); err != nil {
		return nil, err
	}
	hidden, readonly := policy.Protected()
	registry, err := filesystemscope.NewRestrictedRegistry(dir, []filesystemscope.Root{{ID: "repository", Label: "Repository", PathAbs: dir, Permissions: filesystemscope.PermissionSet{Read: true, Write: true}}}, hidden, readonly)
	if err != nil {
		return nil, err
	}
	child := &run{stateDir: parent.stateDir, workingDir: dir, projectDir: dir, scope: registry, sessionMeta: parent.sessionMeta, threadID: work, endpointID: parent.endpointID, permissionType: FlowerPermissionWorkspace, noUserInteraction: true}
	w := &rediWorkspace{run: child, identity: identity, scope: runPathScope{Registry: registry, WorkingDirAbs: dir, Sandbox: policy}, terminals: newCommandProcessManager()}
	ctx = context.WithValue(ctx, reviewedFileScopeKey{}, w.scope)
	discovery, err := child.collectPromptRepoRuleFiles(ctx, dir)
	if err != nil {
		return nil, err
	}
	for _, doc := range child.projectDocuments(ctx, discovery, projectRuleBudget) {
		w.rules = append(w.rules, ruleContextItem(doc))
	}
	child.ruleScope = newActiveRuleScope(w.rules)
	return w, nil
}
func (w *rediWorkspace) close() {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = w.terminals.Close(ctx)
}

func (w *rediWorkspace) tools(snapshot PermissionSnapshot) ([]fltools.Tool, error) {
	w.permissions = snapshot
	w.permissions.PermissionType = FlowerPermissionWorkspace
	var tools []fltools.Tool
	for _, def := range builtInToolDefinitions() {
		if !slices.Contains([]string{"file_read", "file_read_many", "path_find", "file_search", "file_write", "file_apply_patch", toolnames.CommandRun}, def.Name) {
			continue
		}
		definition, err := floretToolDefinitionForSnapshot(def, w.permissions)
		if err != nil {
			return nil, err
		}
		if def.Name == toolnames.CommandRun {
			definition.Description = "Run one command in the assigned repository sandbox and wait for its result. No additional paths, network or host access. No background commands."
		}
		tools = append(tools, fltools.Define[map[string]any](definition, nil, floretToolResources, w.invoke))
	}
	return tools, nil
}
func (w *rediWorkspace) invoke(ctx context.Context, inv fltools.Invocation[map[string]any]) (result fltools.Result, invokeErr error) {
	step := workerStepEvent{key: inv.CallID, tool: inv.Name, state: "running", detail: workerStepDetail(inv.Name, json.RawMessage(inv.RawArgs))}
	w.activity.observe(step)
	defer func() {
		step.state = "completed"
		if invokeErr != nil {
			step.state = "failed"
		}
		w.activity.observe(step)
	}()
	var empty fltools.Result
	if got, err := workerDirectoryIdentity(w.run.workingDir); err != nil || got != w.identity {
		return empty, ErrDeliveryRepository
	}
	ctx = context.WithValue(ctx, reviewedFileScopeKey{}, w.scope)
	var value any
	var err error
	if inv.Name == toolnames.CommandRun {
		value, err = w.command(ctx, inv)
	} else {
		value, err = w.run.executeWorkspaceFile(contextWithToolAuthorizationSnapshot(ctx, w.permissions), w.run.sessionMeta, inv.Name, inv.Args)
	}
	var docs []ruleDocument
	var pages []*FileReadResult
	var deferred *ruleDeferral
	if errors.As(err, &deferred) {
		docs = deferred.docs
		value = map[string]any{"outcome": ruleContextRequired, "mutation": "none", "rule_sources": docs}
	} else if err != nil {
		return empty, err
	}
	read := func(r *FileReadResult) {
		if r != nil {
			docs = append(docs, r.Rules...)
			if r.rulePath != "" {
				pages = append(pages, r)
			}
		}
	}
	switch v := value.(type) {
	case FileReadResult:
		read(&v)
	case readonlyReadFilesResult:
		for _, f := range v.Files {
			read(f.Result)
		}
	case readonlyFindResult:
		docs = v.Rules
	}
	data, err := json.Marshal(value)
	if err != nil {
		return empty, err
	}
	w.run.ruleScope.issuedDelivery(inv.CallID, data, docs, pages)
	return fltools.Result{Text: string(data)}, nil
}

func (w *rediWorkspace) command(ctx context.Context, inv fltools.Invocation[map[string]any]) (any, error) {
	var args commandExecProcessArgs
	if hasAccessRequest(inv.Args) || json.Unmarshal([]byte(inv.RawArgs), &args) != nil {
		return nil, ErrProjectThreadScope
	}
	cwd, err := w.scope.terminalCwd(args.Cwd, args.Workdir)
	if err != nil {
		return nil, err
	}
	if cwd == "" {
		cwd = w.run.workingDir
	}
	path, err := w.scope.Registry.Resolve(w.scope.resolveInput(cwd), filesystemscope.ResolveOptions{RequireExisting: true, RequireDir: true})
	if err != nil || !filepath.IsAbs(path.RealAbs) {
		return nil, ErrProjectThreadScope
	}
	proc, err := w.terminals.Start(commandProcessStartRequest{Sandbox: w.scope.Sandbox, ProcessID: uuid.NewString(), EndpointID: w.run.endpointID, ThreadID: inv.ThreadID.String(), TurnID: inv.TurnID.String(), RunID: inv.RunID.String(), ToolID: inv.CallID, ToolName: inv.Name, CwdAbs: path.RealAbs, Shell: "/bin/sh", Command: args.Command, Stdin: args.Stdin, WorkspaceLifetime: ctx})
	if err != nil {
		return nil, err
	}
	for {
		result, err := proc.WaitForYieldContext(ctx, 1000)
		if err != nil {
			return nil, err
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		step := workerStepEvent{key: inv.CallID, tool: inv.Name, state: "running", output: result.Output, clipped: result.Truncated || result.HasMore}
		if result.HasMore && result.OutputPreview != "" {
			step.output = result.OutputPreview
		}
		if result.Status != commandProcessStatusRunning {
			step.state = "completed"
			if result.Status != commandProcessStatusSuccess {
				step.state = "failed"
			}
			step.exit = &result.ExitCode
			w.activity.observe(step)
			return map[string]any{"status": result.Status, "exit_code": result.ExitCode, "output": result.Output, "truncated": result.Truncated || result.HasMore}, nil
		}
		w.activity.observe(step)
	}
}
