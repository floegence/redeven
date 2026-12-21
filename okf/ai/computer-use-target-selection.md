---
type: AI Tool Contract
title: Computer target selection across threads
tags: [ai, computer-use, targets, permissions]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

ComputerUseRuntime discovers and selects targets. Stale, disconnected or busy targets leave selection unchanged. Saved selection grants nothing and proves no current observation. Confirmed launches/tab creation retain `action_executed:true` despite selection or read failure.

# Contract

## Discovery and selection
`computer_list_targets` passively lists profiles, pages and windows. App name/ID includes installed apps. `system` limits to system browsers. Recheck title/URL, app and foreground grants, control and pauses. Rediscover changes. Select one accessible window or report launch candidates. Never replay uncertain launches.

## Default work and explicit switching
current resolves the thread’s exact computer_target_id. Lost pages require authorized selection. Settings manages grants separately.

## Persistence and fork
Migrated product storage alone retains selection across turns/restart. Fork starts unbound. `context_reset` clears only thread/turn/target namespace. Deleting settings clears selection/grants. Never revive deleted threads.

## Binding contract and observation identity
Version 3 returns availability, core script guide and one bounded authorized observation. `ui.help` details reads, visuals and downloads. Failed reads retain `selected:true` and `needs_observation`. Hide private content.

Return only opaque `created_target:{target_id,target_kind}`. Keep unconfirmed creation unknown and startup failures typed. No automatic recreation or closure.

Use `discovery_name` for discovery, `target_name` for current title or ID and `observation_status` for freshness. Hide stale about:blank. Localize validation, preparation and effect certainty without authorizing retry.

# Boundaries

Scripts grant no origin, app or foreground access. Grants and preferences cannot prove readiness or safety. Native rejects browser-only queries, attributes and image coordinates predispatch.

# Evidence

- `redeven:internal/ai/computer_target_binding_test.go` - Isolation, persistence and fork.
- `redeven:internal/ai/computer_script_test.go` - Reset.
- `redeven:internal/ai/computer_runtime.go` - Source.
