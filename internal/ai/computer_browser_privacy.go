package ai

import (
	"context"
	"errors"
	"strings"
)

// Native ancestry and projection privacy share the source owner. Inventories
// cannot reintroduce a private popup through a second workspace or AI discovery.
// The caller holds connectMu, keeping the source owner stable during the query.
func (r *ComputerUseRuntime) browserInventoryPrivacy(ctx context.Context, endpoint string, tabs []ComputerBrowserTab) ([]ComputerBrowserTab, error) {
	return r.browserInventoryPrivacyAtHost(ctx, r.browserHost, endpoint, tabs)
}

// Read-only discovery must not queue behind a desktop scan or profile launch.
// Host publication and retirement hold both connectMu and mu. Validate the
// snapshot after filtering so a concurrent host change cannot expose raw tabs.
func (r *ComputerUseRuntime) personalInventoryPrivacy(ctx context.Context, endpoint string, tabs []ComputerBrowserTab) ([]ComputerBrowserTab, error) {
	r.mu.RLock()
	host, generation := r.browserHost, r.browserService.Generation
	r.mu.RUnlock()
	filtered, err := r.browserInventoryPrivacyAtHost(ctx, host, endpoint, tabs)
	if err != nil {
		return nil, err
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	if r.closed || r.browserHost != host || r.browserService.Generation != generation || r.browserService.State == "recovering" || host != nil && host.ctx.Err() != nil {
		return nil, errBrowserHostFailed
	}
	return filtered, ctx.Err()
}

// A captured helper identity is immutable. Its lifetime cancels in-flight I/O;
// callers performing admission revalidate that identity before publication.
func (r *ComputerUseRuntime) browserInventoryPrivacyAtHost(ctx context.Context, host *browserSourceHost, endpoint string, tabs []ComputerBrowserTab) ([]ComputerBrowserTab, error) {
	if host == nil {
		return tabs, nil
	}
	// A Chrome profile can also be reachable through CDP. Refresh the native
	// identities and retained popup ancestry before querying that second path;
	// profile labels and endpoint spelling never define the privacy boundary.
	if !strings.HasPrefix(endpoint, "extension:") {
		r.mu.RLock()
		hub := r.extension
		r.mu.RUnlock()
		var clients []*computerExtensionClient
		if hub != nil {
			hub.mu.Lock()
			for _, client := range hub.profiles {
				clients = append(clients, client)
			}
			hub.mu.Unlock()
		}
		for _, client := range clients {
			inventory, err := client.tabs(ctx)
			if err != nil {
				return nil, err
			}
			if err := host.call(ctx, "source.inventory", map[string]any{"endpoint": "extension:" + client.profile.LibraryID, "tabs": inventory}, nil); err != nil {
				if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
					return nil, &TargetStartupError{Code: "TARGET_CONNECTION_REQUIRED", Reason: "browser_connection_failed"}
				}
				return nil, err
			}
		}
	}
	var filtered []ComputerBrowserTab
	if err := host.call(ctx, "source.inventory", map[string]any{"endpoint": endpoint, "tabs": tabs}, &filtered); err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			return nil, &TargetStartupError{Code: "TARGET_CONNECTION_REQUIRED", Reason: "browser_connection_failed"}
		}
		return nil, err
	}
	return filtered, nil
}
