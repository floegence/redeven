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
`computer_list_targets` lists profiles, pages and windows passively. App name/bundle ID includes installed apps. Use `system` for system browsers only. Recheck title/URL, app and foreground grants, control and pauses for the exact candidate. Rediscover changes. Select one accessible window or report launch with candidates. Never replay uncertain launches.

## Default work and explicit switching
current resolves the thread's exact computer_target_id. A lost page needs authorized selection. Settings manage grants independently.

## Persistence and fork
Only migrated product storage preserves selection across turns/restart. Fork starts unbound. `context_reset` clears thread/turn/target namespace only. Settings deletion removes selection and grants. Never revive deleted threads.

## Binding contract and observation identity
Version 3 returns availability, shared core script guide and one bounded authorized observation. `ui.help` details reads, visuals and downloads. On read failure keep `selected:true` and `needs_observation`. Hide private content.

Preserve `action_executed:true` for confirmed launches/tab creation despite selection failure. Owners return opaque `created_target:{target_id,target_kind}` only. Keep unconfirmed creation unknown and startup failures typed. No automatic recreation or closure.

Label discovery with `discovery_name`, current title or ID with `target_name` and freshness with `observation_status`. Suppress stale about:blank. Localize validation, preparation and effect certainty without granting retry.

# Boundaries

Scripts cannot grant origins, apps or temporary foreground permission. Grants and preferences prove no readiness, safety or qualification. Native rejects browser-only query, attribute and image coordinates before dispatch.

# Evidence

- `redeven:internal/ai/computer_target_binding_test.go` - Thread isolation, persistence and fork boundaries.
- `redeven:internal/ai/computer_script_test.go` - Reset retains selection and isolates later namespaces.
- `redeven:internal/ai/computer_runtime.go` - Source.
