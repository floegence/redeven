package ai

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"slices"
	"sort"
	"strings"
	"time"
)

// Candidates are short-lived discovery facts, not grants or a second selection
// store. Only the Runtime can turn their opaque references into connections.
type ComputerCandidate struct {
	CandidateRef        string `json:"candidate_ref"`
	TargetID            string `json:"target_id,omitempty"`
	Kind                string `json:"kind"`
	DisplayName         string `json:"display_name"`
	ProfileName         string `json:"profile_name,omitempty"`
	Title               string `json:"title,omitempty"`
	URL                 string `json:"url,omitempty"`
	AppBundleID         string `json:"app_bundle_id,omitempty"`
	ApplicationID       string `json:"application_id,omitempty"`
	OpenerTabID         string `json:"opener_tab_id,omitempty"`
	State               string `json:"state"`
	RequiresReselection bool   `json:"requires_reselection,omitempty"`
	NewTab              bool   `json:"new_tab,omitempty"`
}

type ComputerTargetInventory struct {
	BrowserSource       string              `json:"browser_source"`
	ConnectionRequired  bool                `json:"connection_required,omitempty"`
	CurrentTargetID     string              `json:"current_target_id"`
	DefaultCandidateRef string              `json:"default_candidate_ref,omitempty"`
	Candidates          []ComputerCandidate `json:"candidates"`
}

type computerCandidate struct {
	view       ComputerCandidate
	threadID   string
	connection *ComputerBrowserConnection
	expires    time.Time
}

func (r *ComputerUseRuntime) rememberComputerCandidate(threadID string, view ComputerCandidate, connection *ComputerBrowserConnection) (ComputerCandidate, error) {
	now := time.Now()
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return view, errors.New("computer runtime is closed")
	}
	if r.candidates == nil {
		r.candidates = make(map[string]computerCandidate)
	}
	for ref, candidate := range r.candidates {
		if !candidate.expires.After(now) {
			delete(r.candidates, ref)
			continue
		}
		prior := candidate.view
		prior.CandidateRef = ""
		if candidate.threadID == threadID && prior == view && (candidate.connection == nil && connection == nil || candidate.connection != nil && connection != nil && *candidate.connection == *connection) {
			view.CandidateRef = ref
			return view, nil
		}
	}
	// Bounded even when many conversations discover resources without using them.
	if len(r.candidates) >= 2048 {
		var oldest string
		var expiry time.Time
		for ref, candidate := range r.candidates {
			if oldest == "" || candidate.expires.Before(expiry) {
				oldest, expiry = ref, candidate.expires
			}
		}
		delete(r.candidates, oldest)
	}
	seed := make([]byte, 16)
	if _, err := rand.Read(seed); err != nil {
		return view, err
	}
	view.CandidateRef = "candidate-" + hex.EncodeToString(seed)
	r.candidates[view.CandidateRef] = computerCandidate{view: view, threadID: threadID, connection: connection, expires: now.Add(10 * time.Minute)}
	return view, nil
}

func (r *ComputerUseRuntime) computerCandidate(threadID, ref string) (computerCandidate, error) {
	r.mu.RLock()
	candidate, exists := r.candidates[ref]
	closed := r.closed
	r.mu.RUnlock()
	if closed || !exists || candidate.threadID != threadID || !candidate.expires.After(time.Now()) {
		return computerCandidate{}, &targetToolPolicyError{code: "target_selection_stale"}
	}
	return candidate, nil
}

func (r *ComputerUseRuntime) extensionProfiles() []ComputerExtensionProfile {
	// Recovery needs live profiles only, not installation or launch diagnostics.
	r.mu.RLock()
	hub := r.extension
	r.mu.RUnlock()
	if hub == nil {
		return nil
	}
	hub.mu.Lock()
	defer hub.mu.Unlock()
	profiles := make([]ComputerExtensionProfile, 0, len(hub.profiles))
	for _, client := range hub.profiles {
		profiles = append(profiles, client.profile)
	}
	return profiles
}

func (r *ComputerUseRuntime) extensionTabs(ctx context.Context, profileID string) ([]ComputerBrowserTab, error) {
	client, err := r.extensionClient(profileID)
	if err != nil {
		return nil, err
	}
	tabs, err := client.tabs(ctx)
	if err != nil {
		return nil, err
	}
	tabs, err = r.personalInventoryPrivacy(ctx, "extension:"+client.profile.LibraryID, tabs)
	if current, lookupErr := r.extensionClient(profileID); lookupErr != nil || current != client {
		return nil, errors.New("extension disconnected")
	}
	return slices.DeleteFunc(tabs, func(tab ComputerBrowserTab) bool { return tab.Private || tab.Availability != "" }), err
}

func (r *ComputerUseRuntime) computerTargetState(target TargetDescriptor, threadID string) string {
	r.mu.RLock()
	control := r.controls[target.ID]
	r.mu.RUnlock()
	if control != nil {
		control.mu.Lock()
		busy := control.threadID != "" && control.threadID != threadID
		paused := control.threadID == threadID && control.pause != nil
		control.mu.Unlock()
		if busy {
			return "in_use"
		}
		if paused {
			return "user_control"
		}
	}
	if target.Kind == "desktop.screen" && target.ID == "desktop-main" && !target.Ready {
		return target.State
	}
	if target.Ready {
		return "ready"
	}
	return target.State
}

type computerBrowserProfile struct {
	name       string
	kind       string
	connection ComputerBrowserConnection
}

func (r *ComputerUseRuntime) personalBrowserProfiles() []computerBrowserProfile {
	profiles := []computerBrowserProfile{}
	for _, profile := range r.extensionProfiles() {
		profiles = append(profiles, computerBrowserProfile{name: profile.Name, kind: "browser.connected", connection: ComputerBrowserConnection{ExtensionProfileID: profile.ID, NewTab: true}})
	}
	r.mu.RLock()
	seen := map[string]bool{}
	for _, adapter := range r.executors {
		e, ok := adapter.(*PlaywrightTargetExecutor)
		if !ok || e.ManagedAttachment || e.CDPURL == "" {
			continue
		}
		key := e.CDPURL + "\x00" + e.BrowserContextID
		if seen[key] {
			continue
		}
		seen[key] = true
		profiles = append(profiles, computerBrowserProfile{name: "Connected Chrome", kind: "browser.connected", connection: ComputerBrowserConnection{CDPURL: e.CDPURL, ProfileID: e.BrowserContextID, NewTab: true}})
	}
	r.mu.RUnlock()
	sort.Slice(profiles, func(i, j int) bool {
		return computerProfileIdentity(profiles[i].connection) < computerProfileIdentity(profiles[j].connection)
	})
	return profiles
}

func computerProfileIdentity(connection ComputerBrowserConnection) string {
	if connection.ExtensionProfileID != "" {
		return "extension:" + connection.ExtensionProfileID
	}
	if connection.ManagedProfileID != "" {
		return "managed:" + connection.ManagedProfileID
	}
	return "cdp:" + connection.CDPURL + "\x00" + connection.ProfileID
}

// Inventory never starts a managed profile or creates a page.
func (r *ComputerUseRuntime) candidateBrowserTabs(ctx context.Context, connection ComputerBrowserConnection) ([]ComputerBrowserTab, error) {
	if connection.ExtensionProfileID != "" {
		return r.extensionTabs(ctx, connection.ExtensionProfileID)
	}
	if connection.ManagedProfileID != "" {
		r.connectMu.Lock()
		defer r.connectMu.Unlock()
		profile := r.managedProfiles[connection.ManagedProfileID]
		if profile != nil && profile.stopped() {
			profile.fault()
			delete(r.managedProfiles, connection.ManagedProfileID)
			return nil, errBrowserHostFailed
		}
		status := r.browserServiceSnapshot()
		if status.State == "failed" || status.State == "recovering" {
			return nil, errBrowserHostFailed
		}
		if profile == nil {
			return nil, nil
		}
		tabs, err := profile.call(ctx, "inventory")
		if ctx.Err() == nil && profile.stopped() {
			// Discovery retires dead identities; only explicit service recovery
			// may make the profile available for a fresh user selection.
			profile.fault()
			delete(r.managedProfiles, connection.ManagedProfileID)
			return nil, errBrowserHostFailed
		}
		if err != nil {
			return nil, err
		}
		tabs, err = r.browserInventoryPrivacy(ctx, profile.endpoint, tabs)
		return slices.DeleteFunc(tabs, func(tab ComputerBrowserTab) bool { return tab.Private || tab.Availability != "" }), err
	}
	tabs, err := r.BrowserTabs(ctx, connection.CDPURL)
	result := []ComputerBrowserTab{}
	for _, tab := range tabs {
		if tab.ProfileID == connection.ProfileID {
			result = append(result, tab)
		}
	}
	return result, err
}

func (r *ComputerUseRuntime) ComputerTargets(ctx context.Context, call TargetToolCall, policy ToolTargetPolicy) (ComputerTargetInventory, error) {
	inventory := ComputerTargetInventory{Candidates: []ComputerCandidate{}, BrowserSource: "auto"}
	var options struct {
		BrowserSource string `json:"browser_source"`
		Application   string `json:"application"`
	}
	if len(call.Arguments) > 0 && json.Unmarshal(call.Arguments, &options) != nil {
		return inventory, errors.New("invalid browser source")
	}
	if options.BrowserSource != "" {
		inventory.BrowserSource = options.BrowserSource
	}
	source := inventory.BrowserSource
	if source != "auto" && source != "system" && source != "managed" {
		return inventory, errors.New("invalid browser source")
	}
	if err := r.authorizeComputerCall(ctx, &call); err != nil {
		return inventory, err
	}
	if call.RunID != "" {
		if err := r.requireComputerSelectionOpen(call); err != nil {
			return inventory, err
		}
	}
	bindings := r.computerStore(ctx)
	if call.ThreadID == "" || bindings == nil {
		return inventory, errors.New("computer discovery requires a thread")
	}
	selected, err := bindings.GetComputerTarget(ctx, call.ThreadID)
	if err != nil {
		return inventory, err
	}
	inventory.CurrentTargetID = selected
	if options.Application != "" {
		return r.computerApplicationCandidates(ctx, call, policy, inventory, options.Application)
	}
	targets := r.registry.Snapshot()
	if source == "auto" {
		targets, err = r.ListComputerTargets(ctx)
	}
	if err != nil {
		return inventory, err
	}

	for _, target := range targets {
		if (target.Kind == "browser.managed" && !r.managedBrowserEnabled()) || !targetAllowedByPolicy(policy, target.ID) || target.ID == "browser-main" || r.browserTargetHasInventory(target.ID) || (source == "system" && target.Kind != "browser.connected") || (source == "managed" && target.Kind != "browser.managed") {
			continue
		}
		if err := r.appendComputerCandidate(&inventory, call.ThreadID, ComputerCandidate{TargetID: target.ID, Kind: target.Kind, DisplayName: target.DisplayName, URL: target.CurrentURL, AppBundleID: target.AppBundleID, State: r.computerTargetState(target, call.ThreadID)}, nil); err != nil {
			return inventory, err
		}
	}
	allowNewPages := len(normalizeToolTargetPolicy(policy).AllowedTargetIDs) == 0
	profiles := []computerBrowserProfile{}
	if source != "managed" {
		profiles = r.personalBrowserProfiles()
	}
	if source != "system" && r.managedBrowserEnabled() {
		r.connectMu.Lock()
		managed, managedErr := r.managedProfilesLocked()
		r.connectMu.Unlock()
		if managedErr != nil && allowNewPages {
			if err := r.appendComputerCandidate(&inventory, call.ThreadID, ComputerCandidate{Kind: "browser.managed", DisplayName: "Headless Chromium", State: "setup_required"}, nil); err != nil {
				return inventory, err
			}
		}
		for _, profile := range managed {
			profiles = append(profiles, computerBrowserProfile{name: profile.Name, kind: "browser.managed", connection: ComputerBrowserConnection{ManagedProfileID: profile.ID, NewTab: true}})
		}
	}
	for _, profile := range profiles {
		connection := profile.connection
		profileName := profile.name
		if connection.ManagedProfileID == "browser-main" {
			profileName = ""
		}
		tabs, tabsErr := r.candidateBrowserTabs(ctx, connection)
		state := "ready"
		if profile.kind == "browser.managed" {
			if _, err := r.requireManagedBrowser(); err != nil {
				state = "installation_required"
			}
		}
		if tabsErr != nil {
			state = "connection_required"
		}
		if allowNewPages {
			if err := r.appendComputerCandidate(&inventory, call.ThreadID, ComputerCandidate{Kind: profile.kind, DisplayName: computerBrowserDisplayName(profile), ProfileName: profileName, NewTab: true, State: state}, &connection); err != nil {
				return inventory, err
			}
		}
		for _, tab := range tabs {
			var targetID string
			var recoverable bool
			if connection.ExtensionProfileID != "" {
				targetID, recoverable = r.extensionTabTargetID(connection.ExtensionProfileID, tab, selected)
			} else {
				endpoint := connection.CDPURL
				if connection.ManagedProfileID != "" {
					r.connectMu.Lock()
					if running := r.managedProfiles[connection.ManagedProfileID]; running != nil {
						endpoint = running.endpoint
					}
					r.connectMu.Unlock()
				}
				targetID = r.managedTabTargetID(endpoint, tab.ID)
			}
			if !allowNewPages && (targetID == "" || !targetAllowedByPolicy(policy, targetID)) {
				continue
			}
			target := TargetDescriptor{ID: targetID, Ready: true}
			view := ComputerCandidate{TargetID: targetID, RequiresReselection: recoverable, Kind: profile.kind, DisplayName: computerBrowserDisplayName(profile), ProfileName: profileName, Title: tab.Title, URL: tab.URL, OpenerTabID: tab.OpenerTabID, State: r.computerTargetState(target, call.ThreadID)}
			tabConnection := connection
			if connection.ExtensionProfileID != "" {
				tabConnection.nativeTargetID = tab.NativeTargetID
			}
			tabConnection.NewTab, tabConnection.TabID, tabConnection.TabTitle, tabConnection.TabURL = false, tab.ID, tab.Title, tab.URL
			if err := r.appendComputerCandidate(&inventory, call.ThreadID, view, &tabConnection); err != nil {
				return inventory, err
			}
		}
	}
	if source == "system" {
		if len(normalizeToolTargetPolicy(policy).AllowedTargetIDs) > 0 && len(inventory.Candidates) == 0 {
			return inventory, computerTargetFailure(call, "TARGET_NOT_ALLOWED")
		}
		inventory.ConnectionRequired = true
		for _, candidate := range inventory.Candidates {
			if candidate.Kind == "browser.connected" && (candidate.State == "ready" || candidate.State == "in_use" || candidate.State == "user_control") {
				inventory.ConnectionRequired = false
				break
			}
		}
	}
	return inventory, ctx.Err()
}

// Registered browser adapters retain identity, not proof that their page is
// still open. Their candidates come exclusively from fresh browser inventory.
func (r *ComputerUseRuntime) browserTargetHasInventory(targetID string) bool {
	r.mu.RLock()
	defer r.mu.RUnlock()
	switch executor := r.executors[targetID].(type) {
	case *PlaywrightTargetExecutor:
		return executor.CDPURL != ""
	case *extensionTargetExecutor:
		return true
	default:
		return false
	}
}

// A new transport has no executors. A matching library and native page can
// identify the saved resource but do not authorize or bind it during discovery.
func (r *ComputerUseRuntime) extensionTabTargetID(profileID string, tab ComputerBrowserTab, selected string) (string, bool) {
	client, err := r.extensionClient(profileID)
	if err != nil {
		return "", false
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	for id, executor := range r.executors {
		if e, ok := executor.(*extensionTargetExecutor); ok && e.client == client && e.tabID == tab.ID && e.nativeTargetID == tab.NativeTargetID {
			return id, false
		}
	}
	if len(tab.NativeTargetID) == 32 && selected != "" && client.profile.LibraryID != "" {
		if _, err := hex.DecodeString(tab.NativeTargetID); err == nil && extensionNativeTargetID(client, tab.NativeTargetID) == selected {
			return selected, true
		}
	}
	return "", false
}

func (r *ComputerUseRuntime) managedTabTargetID(endpoint, tabID string) string {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for id, executor := range r.executors {
		if e, ok := executor.(*PlaywrightTargetExecutor); ok && e.CDPURL == endpoint && e.TabID == tabID {
			return id
		}
	}
	return ""
}

func (r *ComputerUseRuntime) SelectComputerCandidate(ctx context.Context, call TargetToolCall, ref string, policy ToolTargetPolicy) (_ TargetDescriptor, resultErr error) {
	var createdTarget TargetDescriptor
	defer func() {
		if createdTarget.ID != "" && resultErr != nil {
			resultErr = &computerTabCreatedError{cause: resultErr, targetID: createdTarget.ID, targetKind: createdTarget.Kind}
		}
	}()
	if err := r.authorizeComputerCall(ctx, &call); err != nil {
		return TargetDescriptor{}, err
	}
	candidate, err := r.computerCandidate(call.ThreadID, ref)
	if err != nil {
		return TargetDescriptor{}, err
	}
	if err = r.requireComputerSelectionOpen(call); err != nil {
		return TargetDescriptor{}, err
	}
	if candidate.connection != nil && len(normalizeToolTargetPolicy(policy).AllowedTargetIDs) > 0 &&
		(candidate.connection.NewTab || candidate.view.TargetID == "" || !targetAllowedByPolicy(policy, candidate.view.TargetID)) {
		return TargetDescriptor{}, computerTargetFailure(call, "TARGET_NOT_ALLOWED")
	}
	var target TargetDescriptor
	if candidate.view.ApplicationID != "" {
		return r.selectComputerApplication(ctx, call, candidate.view, policy)
	}
	if candidate.connection != nil {
		connection := *candidate.connection
		if connection.NewTab && connection.ManagedProfileID != "" {
			connection.selection = &call
		}
		if !connection.NewTab {
			tabs, tabsErr := r.candidateBrowserTabs(ctx, connection)
			matched := false
			for _, tab := range tabs {
				if tab.ID == connection.TabID && tab.URL == connection.TabURL && tab.Title == connection.TabTitle && (connection.ExtensionProfileID == "" || tab.NativeTargetID == connection.nativeTargetID) {
					matched = true
					break
				}
			}
			if tabsErr != nil || !matched {
				return target, &targetToolPolicyError{code: "target_selection_stale"}
			}
		}
		if candidate.view.TargetID != "" {
			if candidate.view.RequiresReselection {
				store := r.computerStore(ctx)
				if store == nil {
					return target, &targetToolPolicyError{code: "target_selection_stale"}
				}
				saved, readErr := store.GetComputerTarget(ctx, call.ThreadID)
				if readErr != nil {
					return target, readErr
				}
				if saved != candidate.view.TargetID {
					return target, &targetToolPolicyError{code: "target_selection_stale"}
				}
			}
			target, err = r.ResolveTarget(ctx, candidate.view.TargetID)
			if candidate.view.RequiresReselection && errors.Is(err, errTargetNotRegistered) {
				target, err = TargetDescriptor{ID: candidate.view.TargetID}, nil
			}
			if err == nil && r.computerTargetState(target, call.ThreadID) == "in_use" {
				return target, computerTargetFailure(call, "TARGET_IN_USE")
			}
		}
		if err != nil {
			return target, err
		}
		if err = r.authorizeComputerCall(ctx, &call); err != nil {
			return target, err
		}
		if err = r.requireComputerSelectionOpen(call); err != nil {
			return target, err
		}
		target, err = r.ConnectBrowser(ctx, connection)
		if connection.selection != nil {
			return target, err
		}
		if err == nil && connection.NewTab {
			createdTarget = target
		}
	} else {
		if candidate.view.Kind == "desktop.screen" && candidate.view.State == "permission_required" {
			return target, &targetToolPolicyError{code: "target_permission_required"}
		}
		if candidate.view.TargetID == "" || candidate.view.Kind == "desktop.screen" && candidate.view.State == "setup_required" {
			return target, &targetToolPolicyError{code: "target_setup_required"}
		}
		target, err = r.ResolveTarget(ctx, candidate.view.TargetID)
		if err == nil && strings.HasPrefix(target.ID, "macos-window-") {
			_, err = r.ListComputerTargets(ctx)
			if err == nil {
				target, err = r.ResolveTarget(ctx, candidate.view.TargetID)
				if err == nil && (target.AppBundleID != candidate.view.AppBundleID || target.DisplayName != candidate.view.DisplayName) {
					err = &targetToolPolicyError{code: "target_selection_stale"}
				}
			}
		}
	}
	if err != nil {
		return target, err
	}
	if candidate.view.TargetID != "" && candidate.view.TargetID != target.ID {
		return target, &targetToolPolicyError{code: "target_selection_stale"}
	}
	if !targetAllowedByPolicy(policy, target.ID) {
		return target, computerTargetFailure(call, "TARGET_NOT_ALLOWED")
	}
	return r.selectComputerTarget(ctx, call, target)
}

// UI and model selection share readiness, current permissions and the same
// target gate. A rejected selection never changes the durable working position.
func (r *ComputerUseRuntime) selectComputerTarget(ctx context.Context, call TargetToolCall, target TargetDescriptor) (TargetDescriptor, error) {
	if err := r.authorizeComputerCall(ctx, &call); err != nil {
		return target, err
	}
	if err := r.requireComputerSelectionOpen(call); err != nil {
		return target, err
	}
	var err error
	target, err = r.PrepareTarget(ctx, target)
	if err != nil {
		return target, err
	}
	if !target.Ready {
		return target, &targetToolPolicyError{code: targetReadinessErrorCode(target), target: target.ID, targetState: target.State, repairAction: targetRepairAction(target)}
	}
	return r.selectPreparedComputerTarget(ctx, call, target, nil, nil)
}

func (r *ComputerUseRuntime) selectPreparedComputerTarget(ctx context.Context, call TargetToolCall, target TargetDescriptor, staged TargetToolExecutor, tx *managedPageTransaction) (TargetDescriptor, error) {
	call.TargetID = target.ID
	control := r.controlForTarget(target.ID)
	var err error
	select {
	case <-ctx.Done():
		return target, ctx.Err()
	case control.gate <- struct{}{}:
	}
	defer func() { <-control.gate }()
	control.mu.Lock()
	busy := control.browser != nil || control.threadID != "" && (control.threadID != call.ThreadID || call.RunID == "" || control.runID != "" && control.runID != call.RunID)
	pauseErr := control.pauseError(call)
	if control.permitsRecoveryContinuation(call) {
		pauseErr = nil
	}
	control.mu.Unlock()
	if busy {
		return target, computerTargetFailure(call, "TARGET_IN_USE")
	}
	if pauseErr != nil {
		return target, pauseErr
	}
	if err = r.authorizeComputerCall(ctx, &call); err != nil {
		return target, err
	}
	if err = r.requireComputerSelectionOpen(call); err != nil {
		return target, err
	}
	r.mu.RLock()
	executor, closed := r.executors[target.ID], r.closed
	r.mu.RUnlock()
	if staged != nil {
		executor = staged
	}
	if closed || executor == nil {
		return target, computerTargetFailure(call, "TARGET_CONNECTION_REQUIRED")
	}
	if strings.HasPrefix(target.Kind, "browser.") {
		selection := call
		selection.ToolName = "computer_select_target"
		selection.Arguments = nil
		result, selectErr := executor.ExecuteTargetTool(ctx, selection)
		if selectErr != nil {
			if tx != nil && takeoverResult(result, selectErr) {
				tx.protected = true
			}
			return target, selectErr
		}
		if takeoverResult(result, nil) {
			if tx != nil {
				tx.protected = true
			}
			control.recordPause(call, result, nil)
			return target, &targetToolPolicyError{code: "interaction_takeover_required", target: target.ID, safety: result.Safety}
		}
	}
	// Once binding storage is entered, an ambiguous acknowledgement must not
	// close a page that may already be the conversation's working position.
	if staged != nil {
		bindings := r.computerStore(ctx)
		if bindings == nil {
			return target, errors.New("computer target binding store is unavailable")
		}
		if tx != nil {
			tx.stage = "binding"
			if err := tx.profile.journal.record(tx.operation, tx.native, "binding"); err != nil {
				return target, err
			}
			tx.protected = true
		}
		err = bindings.SetComputerTarget(ctx, call.ThreadID, target.ID)
	} else {
		err = r.BindThreadTarget(ctx, call.ThreadID, target.ID)
	}
	if err != nil {
		return target, err
	}
	if call.RunID != "" {
		control.mu.Lock()
		control.bindView(call, target)
		control.mu.Unlock()
	}
	r.releasePreviousComputerTarget(call)
	slog.Info("computer target selected", "thread_id", call.ThreadID, "target_id", target.ID, "source", target.Kind)
	return target, nil
}

func (r *run) execComputerManagement(ctx context.Context, toolID, toolName string, args map[string]any) (any, error) {
	host, ok := r.targetToolExecutor.(*ComputerUseRuntime)
	if !ok {
		return nil, errors.New("computer runtime is unavailable")
	}
	runID, threadID, turnID := r.floretCanonicalIdentity()
	call := TargetToolCall{ThreadID: threadID, TurnID: turnID, RunID: runID, ToolCallID: toolID, ToolName: toolName, revalidate: r.computerToolRevalidator(toolID, toolName)}
	if continuation := r.computerContinuation; continuation != nil && continuation.RunID != runID &&
		continuation.ThreadID == threadID && continuation.TurnID == turnID && continuation.interactionID != "" &&
		(toolName == "computer_list_targets" || toolName == "computer_select_target") {
		call.interactionID = continuation.interactionID
		call.recoverySelection = true
	}
	if toolName == "computer_list_targets" {
		call.Arguments, _ = json.Marshal(args)
		inventory, err := host.ComputerTargets(ctx, call, r.toolTargetPolicy)
		if err != nil {
			return nil, err
		}
		if inventory.ConnectionRequired {
			return toolExecutionOutput{Payload: map[string]any{"connection_required": true, "browser_source": "system", "action_executed": false}}, &targetToolPolicyError{code: "target_connection_required", tool: toolName, repairAction: "connect_current_browser"}
		}
		return inventory, nil
	}
	ref := strings.TrimSpace(anyToString(args["candidate_ref"]))
	if frozen, ok := ctx.Value(computerAuthorizedCandidateKey{}).(string); ok && ref != frozen {
		return nil, errors.New("computer candidate authorization changed")
	}
	candidate, candidateErr := host.computerCandidate(call.ThreadID, ref)
	applicationOpened := candidateErr == nil && candidate.view.ApplicationID != ""
	newTab := candidateErr == nil && candidate.connection != nil && candidate.connection.NewTab
	target, err := host.SelectComputerCandidate(ctx, call, ref, r.toolTargetPolicy)
	if err != nil {
		var application *computerApplicationSelection
		if errors.As(err, &application) {
			return toolExecutionOutput{Payload: map[string]any{"selected": false, "action_executed": true, "state": application.state, "candidates": application.candidates}}, application.cause
		}
		payload := map[string]any{"selected": false}
		var startup *TargetStartupError
		if candidateErr == nil && candidate.view.Kind == "browser.managed" && errors.As(err, &startup) {
			payload["browser_source"] = "managed"
			payload["failure_stage"] = "initialization"
			payload["browser_diagnostic"] = strings.ToLower(BrowserErrorCode(startup))
			switch startup.Reason {
			case "browser_source_connection_failed", "browser_source_identity_changed", "browser_source_disconnected", "browser_source_probe_failed", "browser_source_page_timeout", "browser_source_inventory_failed", "browser_source_already_admitted", "browser_source_unavailable", "browser_launch_timeout", "browser_launch_failed", "browser_handshake_missing", "browser_handshake_invalid", "browser_host_handshake_invalid":
				payload["browser_diagnostic"] = startup.Reason
			}
		}
		var created *computerTabCreatedError
		if errors.As(err, &created) {
			if created.stage != "" {
				payload["failure_stage"] = created.stage
			}
			if created.cleanup != "" {
				payload["cleanup_state"] = created.cleanup
			}
			payload["action_executed"] = true
			payload["completed_actions"] = []string{"new_tab"}
			payload["created_target"] = map[string]any{"target_id": created.targetID, "target_kind": created.targetKind}
		}
		if errors.Is(err, errBrowserOutcomeUnknown) {
			payload["effect_outcome_unknown"] = true
		}
		var connectionFailure *computerConnectionError
		if errors.As(err, &connectionFailure) {
			payload["connection_diagnostic"] = connectionFailure.diagnostic
		}
		if len(payload) > 1 {
			return toolExecutionOutput{Payload: payload}, err
		}
		return nil, err
	}
	// Selection is already committed. Observe through the same Runtime gate and
	// privacy boundary; an observation failure must not erase that selection.
	call.TargetID, call.ToolName = target.ID, "computer_observe"
	call.Arguments = json.RawMessage(`{"limit":80}`)
	observed, observeErr := host.ExecuteTargetTool(ctx, call)
	if takeoverResult(observed, observeErr) {
		blocked, failure := computerBlockedExecution(call, target, computerPauseSafety(observed, observeErr), observed)
		if payload, ok := blocked.Payload.(map[string]any); ok {
			payload["selected"], payload["action_executed"] = true, applicationOpened || newTab
		}
		return blocked, failure
	}
	payload, _ := targetToolResultPayload(observed, target.ID, target).(map[string]any)
	if payload == nil {
		payload = map[string]any{}
	}
	payload["target_id"], payload["target_kind"], payload["selected"] = target.ID, target.Kind, true
	payload["tool_contract"] = computerTargetContract(target)
	if observation, ok := payload["observation"].(map[string]any); ok {
		observation = cloneAnyMap(observation)
		nodes := []any{}
		for _, raw := range toAnySlice(observation["nodes"]) {
			node, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			node = cloneAnyMap(node)
			if role := node["canonical_role"]; role != nil {
				node["role"] = role
				delete(node, "canonical_role")
			}
			nodes = append(nodes, node)
		}
		observation["nodes"] = nodes
		payload["observation"] = observation
	}
	if applicationOpened || newTab {
		payload["action_executed"] = true
	}
	if observeErr != nil {
		payload["needs_observation"] = true
	}
	return toolExecutionOutput{facts: observed.executionFacts, TargetID: target.ID, Payload: payload, Attachments: toolAttachmentsFromTarget(observed.Attachments)}, observeErr
}

func (r *ComputerUseRuntime) requireComputerSelectionOpen(call TargetToolCall) error {
	r.mu.RLock()
	defer r.mu.RUnlock()
	for targetID, control := range r.controls {
		control.mu.Lock()
		var err error
		if control.threadID == call.ThreadID && !control.permitsRecoveryContinuation(call) {
			blocked := call
			blocked.TargetID = targetID
			err = control.pauseError(blocked)
		}
		control.mu.Unlock()
		if err != nil {
			return err
		}
	}
	return nil
}

func computerBrowserDisplayName(profile computerBrowserProfile) string {
	if profile.kind == "browser.managed" {
		if profile.connection.ManagedProfileID == "browser-main" {
			return "Headless Chromium"
		}
		return "Headless Chromium — " + profile.name
	}
	return "Connected browser — " + profile.name
}

func (r *ComputerUseRuntime) appendComputerCandidate(inventory *ComputerTargetInventory, threadID string, view ComputerCandidate, connection *ComputerBrowserConnection) error {
	if len(inventory.Candidates) >= 1024 {
		return errors.New("computer inventory exceeds its limit")
	}
	candidate, err := r.rememberComputerCandidate(threadID, view, connection)
	if err == nil {
		for i, prior := range inventory.Candidates {
			if view.TargetID != "" && prior.TargetID == view.TargetID {
				inventory.Candidates[i] = candidate
				return nil
			}
		}
		inventory.Candidates = append(inventory.Candidates, candidate)
	}
	return err
}
