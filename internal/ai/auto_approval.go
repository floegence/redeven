package ai

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"

	fltools "github.com/floegence/floret/v7/tools"
	"github.com/floegence/redeven/internal/filesystemscope"
	"github.com/floegence/redeven/internal/sandbox"
)

type reviewedFileScopeKey struct{}

// Concurrent calls on the same run must never share a one-time registry.
func (r *run) fileScope(ctx context.Context) (runPathScope, error) {
	if scope, ok := ctx.Value(reviewedFileScopeKey{}).(runPathScope); ok {
		return scope, nil
	}
	scope, err := r.runPathScope()
	if r.currentPermissionType() == FlowerPermissionAutoApproval && r.canRequestAccess() {
		scope.OverwriteTargets = []string{}
	}
	return scope, err
}

// A nil list preserves ordinary file semantics. A reviewed creation can only
// replace a target that was already presented as an overwrite.
func (scope runPathScope) allowsOverwrite(path string) bool {
	return scope.OverwriteTargets == nil || slices.Contains(scope.OverwriteTargets, path)
}

func (scope *runPathScope) recordOverwrite(path string) {
	if _, err := os.Lstat(path); !errors.Is(err, os.ErrNotExist) {
		scope.OverwriteTargets = append(scope.OverwriteTargets, path)
	}
}

func (scope runPathScope) reviewedTarget(path string) bool {
	return scope.ReviewedTargets == nil || slices.Contains(scope.ReviewedTargets, path)
}

func (scope runPathScope) withinSandboxRoots(absolute string) bool {
	return slices.ContainsFunc(scope.Sandbox.Roots, func(root sandbox.Root) bool { return taskPathWithin(absolute, root.Path) })
}

func reviewableFile(name string) bool {
	switch name {
	case "file_read", "file_read_many", "file_write", "file_apply_patch", "path_find", "image_read":
		return true
	}
	return false
}

func sandboxPathDenied(err error) bool {
	return errors.Is(err, filesystemscope.ErrPathOutsideScope) || errors.Is(err, filesystemscope.ErrWriteDenied) || errors.Is(err, filesystemscope.ErrReadDenied)
}

func sandboxDenied() error {
	return &fltools.PreparationError{Code: "sandbox_access_denied", Message: "This operation exceeds the configured sandbox. Nothing was executed. Respect the boundary and explain the required resource if necessary."}
}

func (r *run) sandboxFileResources(inv fltools.Invocation[map[string]any], review workspaceReviewFunc) ([]fltools.ResourceRef, error) {
	if r.currentPermissionType() != FlowerPermissionAutoApproval || !r.canRequestAccess() {
		review = nil
	}
	scope, err := r.runPathScope()
	if err != nil {
		return nil, err
	}
	var refs []fltools.ResourceRef
	write := inv.Name == "file_write" || inv.Name == "file_apply_patch"
	var patch parsedPatch
	if inv.Name == "file_apply_patch" {
		patch, err = parsePatchText(anyToString(inv.Args["input"]))
		if err != nil {
			return nil, &patchApplyError{cause: err}
		}
		refs = resourceRefsFromPatchFiles(patch.files)
	} else {
		refs, err = floretToolResources(inv)
		if err != nil {
			return nil, err
		}
	}
	var extra []WorkspaceGrant
	for _, ref := range refs {
		if ref.Kind != "file" {
			continue
		}
		absolute, err := scope.Registry.NormalizeInput(scope.resolveInput(ref.Value))
		if err != nil {
			return nil, err
		}
		if !scope.withinSandboxRoots(absolute) {
			if review == nil {
				return nil, sandboxDenied()
			}
			dir := filepath.Dir(absolute)
			if inv.Name == "path_find" {
				dir = absolute
			}
			grant := WorkspaceGrant{Kind: "read", Value: dir}
			if write {
				grant.Kind = "write"
			}
			if !slices.Contains(extra, grant) {
				extra = append(extra, grant)
			}
		}
	}
	if len(extra) > 0 {
		scope, err = r.workspaceScope(append(scope.Grants, extra...))
		if err != nil {
			return nil, sandboxDenied()
		}
		scope.Extra = extra
	}
	if write && review != nil {
		scope.OverwriteTargets = []string{}
	}
	if inv.Name == "file_apply_patch" {
		files, err := resolvePatchFiles(scope, patch.files)
		if err != nil {
			if sandboxPathDenied(err) {
				return nil, sandboxDenied()
			}
			return nil, &patchApplyError{cause: err}
		}
		refs = resourceRefsFromPatchFiles(files)
		if review != nil {
			for _, file := range files {
				if file.oldPath != file.newPath && file.newPath != "/dev/null" {
					scope.recordOverwrite(file.newPath)
				}
			}
		}
	} else {
		for i, ref := range refs {
			if ref.Kind != "file" {
				continue
			}
			resolved, err := scope.Registry.Resolve(scope.resolveInput(ref.Value), filesystemscope.ResolveOptions{ForWrite: write})
			if sandboxPathDenied(err) {
				return nil, sandboxDenied()
			}
			if err != nil {
				return nil, err
			}
			refs[i].Value = resolved.RealAbs
			if write && review != nil {
				scope.recordOverwrite(resolved.RealAbs)
			}
		}
	}
	// Even an in-scope creation or edit can require prior confirmation.
	if review == nil || !write && len(extra) == 0 {
		return refs, nil
	}
	if write {
		scope.ReviewedTargets = reviewedFileTargets(refs)
	}
	for _, grant := range extra {
		refs = append(refs, fltools.ResourceRef{Kind: "workspace_" + grant.Kind, Value: grant.Value})
	}
	return r.reviewResources(inv, scope, scope.WorkingDirAbs, refs, review)
}

func reviewedFileTargets(refs []fltools.ResourceRef) []string {
	var targets []string
	for _, ref := range refs {
		if ref.Kind == "file" {
			targets = append(targets, ref.Value)
		}
	}
	return targets
}

func reviewKey(inv fltools.Invocation[map[string]any]) floretEffectAuthorizationKey {
	return floretEffectAuthorizationKey{inv.ThreadID.String(), inv.TurnID.String(), inv.RunID.String(), inv.CallID, floretEffectArgumentHash(inv.RawArgs)}
}

func (r *run) reviewResources(inv fltools.Invocation[map[string]any], scope runPathScope, cwd string, refs []fltools.ResourceRef, review workspaceReviewFunc) ([]fltools.ResourceRef, error) {
	if err := review(inv, scope, cwd); err != nil {
		return nil, err
	}
	a := r.effectAuthorizations
	a.mu.Lock()
	permit := a.workspacePermits[reviewKey(inv)]
	a.mu.Unlock()
	if permit == nil {
		return nil, sandboxDenied()
	}
	refs = append(refs, fltools.ResourceRef{Kind: "review_reason", Value: permit.verdict.Reason})
	if permit.verdict.Authorization != "" {
		refs = append(refs, fltools.ResourceRef{Kind: "review_authorization", Value: permit.verdict.Authorization})
	}
	if permit.verdict.Risk != "" {
		refs = append(refs, fltools.ResourceRef{Kind: "review_risk", Value: permit.verdict.Risk})
	}
	return refs, nil
}
