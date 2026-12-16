---
type: AI Tool Contract
title: Computer target selection across threads
tags: [ai, computer-use, targets, permissions]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

ComputerUseRuntime owns discovery and selection. Stale, disconnected or occupied targets fail without changing selection. Keep the saved target distinct from current observation and authority. A successful launch may precede a failed read and still counts as a delivered action.

# Contract

## Discovery and selection
computer_list_targets lists profiles, pages and windows without launch or selection. Application name or bundle ID includes installed apps. System browser tasks use system, excluding managed profiles and native windows.

Recheck title/URL, app and foreground grants, control and private pauses before opening the exact catalog candidate. Rediscover changes. Select one accessible window or report launch and candidates for zero or many. Never replay uncertain launches.

## Default work and explicit switching
current resolves the thread's exact computer_target_id. A lost page needs authorized selection. Settings manage grants independently.

## Persistence and fork
Only the migrated product store retains selection across turns and restart. Forks start unbound. context_reset clears only the thread/turn/target namespace. Deleting settings removes selection and grants. Binding cannot recreate deleted threads.

## Binding contract and observation identity
Version 3 returns backend availability, the shared core script guide replacing verbose capabilities, and one bounded gated observation. ui.help adds read, visual and download details. Failed observation keeps selected:true and needs_observation. Private pauses suppress content.

Confirmed app opening or tab creation retains action_executed:true through selection failure. The extension, CDP or managed owner returns opaque created_target:{target_id,target_kind} without endpoint, selection, observation or authority. Unconfirmed creation remains unknown. No automatic recreation or closure. Preserve typed startup failures.

discovery_name labels discovery. target_name uses this call's observed title or target ID. observation_status distinguishes fresh reads. Never present old about:blank on failed or empty scripts. Localize validation, preparation, confirmed and unknown effects without granting retry.

# Boundaries

Scripts cannot grant origins, apps or temporary foreground permission. Grants and preferences prove no readiness, safety or qualification. Native rejects browser-only query, attribute and image coordinates before dispatch.

# Evidence

- `redeven:internal/ai/computer_target_binding_test.go` - Thread isolation, persistence and fork boundaries.
- `redeven:internal/ai/computer_script_test.go` - Reset retains selection and isolates later namespaces.
- `redeven:internal/ai/computer_runtime.go` - Source.
