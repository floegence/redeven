---
type: Desktop Contract
title: Environment library, registrations and card presentation
tags: [desktop, environment, cloud, welcome]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Welcome shows stable Environment cards. Title, description, search, refresh and create follow destination tabs. Show category counts, Runtime/window state and only actual snapshot errors. Registration identity governs edits and removal regardless of placement.

# Contract

## Library

Pair Local/SSH/WSL with Cloud only on exact Runtime ID, Cloud origin/ID and ENV ID; access point is routing. Current health outranks stale window reports, not an authority grant. Search/equal snapshots preserve selection, defaults apply once. Gateway summaries retain trusted identity/endpoints/attachment/egress. No selector for one member; refresh cannot revive retired choices or substitute member/confirmation. Preserve menu order/capabilities. Group Cloud by signed-in account in shared grid; Refresh for normal/sync failure, Sign in again on expiry. Either owner's pin groups card in Pinned; controls affect active owner and explain other pin.

## Adding an environment

Open the requested type in a dedicated dialog. Fix picker and actions over scrolling content. Preview/save URL host:port, SSH destination or running container label unless named manually. Keep per-type drafts for this opening, clearing passwords on switch. Invalidate container results on SSH host change.

Advanced groups status checks, Runtime options and optional Gateway. Summarize changes when collapsed. Start opted-in Gateway setup only after managed save, using returned ID. Reveal/focus invalid fields. Pickers handle Enter/Escape first.

## Registration ownership

Local catalog writes optional `current_cloud_binding`. Runtime/Desktop accept legacy `current_provider_binding` only on complete schema-1 agent-owned `local` Cloud snapshot. Leave file on read; next ordinary write canonicalizes. Reject conflicting keys/retired provider records. No credential, enrollment or access change.

Explicit EnvironmentRegistrationRef owns create/edit/rename/pin/remove across Local/Runtime target/URL/Gateway member; renderer/placement does not. Main serializes writes, publishes committed snapshot, fences late probes/Open after removal. First WSL fills empty default; selection replaces and deletion clears atomically. Retired SSH migration matches destination/port/normalized root, transfers credentials/settings, keeps target names, dedupes built-in Local without remote mutation. Keep decoder/journal until catalog minimum excludes it. Launcher declares `active_progress_surface` (open/runtime_lifecycle/reinstall/gateway); no extra renderer/Main timeline.

## Card presentation

Open launches and Show focuses without admission. Keep actions stable through reversible hover, touch and reduced motion. Wrap localized progress. Block duplicates while retaining log/close. Header waits for all probes. Card probes run independently. Align Runtime, Cloud and paired Gateway badges with separate readiness. [Navigation](desktop-welcome-navigation.md) owns layout.

The primary registration owns grid order within its pin section. Reserve the access strip and three common facts across perspectives. Paired Cloud shows its source beside status. Directory sync, reconnect and recovery preserve card, title and action geometry. Keep icon, label and focus during activity. Offscreen association cannot scroll the library. Restore lost focus within the surviving card when a perspective disappears.

Use Floe Tabs and retained inert panels. Fade changed values in place. Animate additional rows at natural size with aligned footers and resume from current geometry on reversal. Reset on filtering, resizing or hiding. Reduced motion settles immediately. New Environment has keyboard default and four shortcuts.

One Cloud association row opens exact Runtime drawer. Separate connection, route and approval. Explain direct vs Gateway on route focus/hover in overview and picker. Confirm disconnect. Preserve verification and receipt on reroute. Retain Local/Cloud perspective through close. Anchor split-arrow menu. Manage approval opens `/environments/{env_public_id}/access` only with Cloud origin and ENV ID.

## Platform presentation

Only trusted startup/attach/health/management/hello supply `runtime_platform`/`runtime_linux_distribution`. Exact distro ID chooses bundled mark; never infer from ID_LIKE/name/WSL/image. Unknown Linux: Tux; otherwise device mark. Main persists by stable Environment identity. Renderer cannot write facts or infer health/access. Same slot/localized accessible name across disconnect/restart.

# Boundaries

Registration edits do not delete Runtime/Gateway/WSL/remote resources or change policy. Diagnostics transient. [Readiness](desktop-runtime-process-lifecycle.md#readiness) owns admission, [continuity](desktop-interaction-continuity.md) drafts/authority/fencing, [SSH](desktop-ssh-environment-settings.md)/[WSL](desktop-wsl-runtime-operations.md) their fields/lifecycle.

# Evidence

- `redeven:desktop/scripts/check-welcome-card-stability.mjs` measures Cloud state changes, scroll retention and interrupted row motion.
- `redeven:desktop/scripts/check-environment-card-tabs.mjs` checks localized selection and action geometry.
- `redeven:desktop/scripts/check-welcome-form-alignment.mjs` checks creation, picker hit targets and visible validation at desktop and touch widths.

 desktop/src/main/environmentAccess.ts and runtimeConnectionProjection.test.ts own projection/regressions.
