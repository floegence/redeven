package ai

import (
	"context"
	"errors"
	"net/url"
	"path"
	"strings"
	"unicode"

	fltools "github.com/floegence/floret/v7/tools"
	aitools "github.com/floegence/redeven/internal/ai/tools"
)

type computerAuthorizedTargetKey struct{}
type computerAuthorizedCandidateKey struct{}
type computerAuthorizedNavigationKey struct{}

func floretComputerResources(r *run, inv fltools.Invocation[map[string]any]) (resources []fltools.ResourceRef, resourceErr error) {
	// Publish typed preparation facts before dispatch; the engine owns Activity.
	defer func() {
		if resourceErr != nil {
			failure := aitools.ClassifyError(resourceErr)
			resourceErr = &fltools.PreparationError{Code: string(failure.Code), Message: failure.Message + " Tool execution has not started; no action was executed.", Cause: resourceErr}
		}
	}()
	if r.host.computerUseEnabled != nil && !r.host.computerUseEnabled() {
		return nil, errComputerUseDisabled
	}
	if inv.Name == "computer_list_targets" {
		return []fltools.ResourceRef{{Kind: "computer_inventory", Value: string(inv.ThreadID)}}, nil
	}
	if inv.Name == "computer_select_target" {
		host, ok := r.targetToolExecutor.(*ComputerUseRuntime)
		if !ok {
			return nil, errors.New("computer runtime is unavailable")
		}
		ref := strings.TrimSpace(anyToString(inv.Args["candidate_ref"]))
		if _, err := host.computerCandidate(string(inv.ThreadID), ref); err != nil {
			return nil, err
		}
		return []fltools.ResourceRef{{Kind: "computer_candidate", Value: ref}}, nil
	}

	if r.targetResolver == nil {
		return nil, errors.New("computer target resolver is unavailable")
	}
	alias := targetIDFromToolArgs(inv.Args)
	if alias == "" {
		alias = "current"
	}
	var target TargetDescriptor
	var err error
	ctx := withComputerStore(context.Background(), r.host.computerStore)
	if resolver, ok := r.targetResolver.(interface {
		ResolveTargetForThread(context.Context, string, string) (TargetDescriptor, error)
	}); ok {
		target, err = resolver.ResolveTargetForThread(ctx, string(inv.ThreadID), alias)
	} else {
		target, err = r.targetResolver.ResolveTarget(ctx, alias)
	}
	if err != nil {
		if errors.Is(err, errTargetNotRegistered) || errors.Is(err, errTargetAmbiguous) {
			return nil, &targetToolPolicyError{code: "target_unavailable", tool: inv.Name, target: alias, targetState: "unavailable", repairAction: "rediscover_computer_target"}
		}
		return nil, err
	}
	if !targetAllowedByPolicy(r.toolTargetPolicy, target.ID) {
		return nil, &targetToolPolicyError{code: "target_not_allowed", tool: inv.Name, target: target.ID}
	}
	resources = []fltools.ResourceRef{{Kind: "computer_target", Value: target.ID}}
	if inv.Name == "browser_navigate" {
		u, err := parseComputerNavigationURL(anyToString(inv.Args["url"]))
		if err != nil {
			return nil, errors.New("invalid browser navigation URL")
		}
		// Resource approval is scoped to the exact normalized destination. This
		// keeps file/data/about destinations usable without turning an opaque
		// origin into a wildcard grant.
		resources = append(resources, fltools.ResourceRef{Kind: "url", Value: normalizedComputerNavigationURL(u)})
	}
	return resources, nil
}

const maxComputerNavigationURLLength = 4096

func parseComputerNavigationURL(raw string) (*url.URL, error) {
	for _, r := range raw {
		if unicode.IsControl(r) {
			return nil, errors.New("URL contains control characters")
		}
	}
	value := strings.TrimSpace(raw)
	if value == "" || len(value) > maxComputerNavigationURLLength {
		return nil, errors.New("empty or oversized URL")
	}
	for _, r := range value {
		if unicode.IsControl(r) {
			return nil, errors.New("URL contains control characters")
		}
	}
	u, err := url.Parse(value)
	if err != nil || !u.IsAbs() || u.Scheme == "" {
		return nil, errors.New("URL must be absolute")
	}
	return u, nil
}

func normalizedComputerNavigationURL(u *url.URL) string {
	if u == nil {
		return ""
	}
	copy := *u
	// Never carry credentials into activity, approval or resource records.
	copy.User = nil
	copy.Scheme = strings.ToLower(copy.Scheme)
	copy.Host = strings.ToLower(copy.Host)
	if copy.Scheme == "file" {
		if copy.Host == "localhost" {
			copy.Host = ""
		}
		if copy.Path == "" {
			copy.Path = "/"
		}
		copy.Path = path.Clean(copy.Path)
		copy.RawPath = ""
	} else if copy.Host != "" && copy.Path == "" {
		copy.Path = "/"
	}
	return copy.String()
}
