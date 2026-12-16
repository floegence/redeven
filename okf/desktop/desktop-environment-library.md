---
type: Desktop Contract
title: Environment library, registrations and card presentation
tags: [desktop, environment, cloud, welcome]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Welcome projects registration owners into stable Environment cards. The title, description, search, refresh and create actions follow destination tabs. Categories carry counts and cards show Runtime and window state. Snapshot errors appear only when present, without empty reserved rows. Current runtime health takes precedence over stale window reports. Registration identity owns edits and removal independently of current visual placement.

# Contract

## Library

Pair Local/SSH/WSL with Cloud only on exact Runtime ID, Cloud origin/ID and ENV ID; access point is routing. Current health outranks stale window reports, not an authority grant. Search/equal snapshots preserve selection, defaults apply once. Gateway summaries retain trusted identity/endpoints/attachment/egress. No selector for one member; refresh cannot revive retired choices or substitute member/confirmation. Preserve menu order/capabilities. Group Cloud by signed-in account in shared grid; Refresh for normal/sync failure, Sign in again on expiry. Either owner's pin groups card in Pinned; controls affect active owner and explain other pin.

## Adding an environment

Open a dedicated dialog at the requested connection type. Keep the type picker and actions stable while the body scrolls. Start with the URL, SSH destination or running container. An empty name previews and saves the URL host and port, SSH destination or container label. Manual names take precedence. Switching types retains separate drafts for this opening and clears entered passwords. Changing SSH hosts invalidates previous container results immediately.

Advanced settings disclose configurable status checks, Runtime options and optional Gateway setup. Show changed options when collapsed. Gateway setup starts only after saving an opted-in managed target and uses the returned registration ID. Reveal and focus invalid fields. Pickers consume selection and dismissal before the dialog handles Enter or Escape.

## Registration ownership

Local catalog writes optional `current_cloud_binding`. Runtime/Desktop accept legacy `current_provider_binding` only on complete schema-1 agent-owned `local` Cloud snapshot. Leave file on read; next ordinary write canonicalizes. Reject conflicting keys/retired provider records. No credential, enrollment or access change.

Explicit EnvironmentRegistrationRef owns create/edit/rename/pin/remove across Local/Runtime target/URL/Gateway member; renderer/placement does not. Main serializes writes, publishes committed snapshot, fences late probes/Open after removal. First WSL fills empty default; selection replaces and deletion clears atomically. Retired SSH migration matches destination/port/normalized root, transfers credentials/settings, keeps target names, dedupes built-in Local without remote mutation. Keep decoder/journal until catalog minimum excludes it. Launcher declares `active_progress_surface` (open/runtime_lifecycle/reinstall/gateway); no extra renderer/Main timeline.

## Card presentation

Open launches; Show focuses, neither admits. Stable action plane/reversible hover, localized wrapping progress, touch/reduced motion. Busy blocks duplicates, not access to log/close. Header batch finishes after all probes; card probe independent of pending action. Runtime/Cloud/paired Gateway badges share placement, not readiness. [Navigation](desktop-welcome-navigation.md) owns layout.

Keep the access icon, label and keyboard focus through reconnects. Show activity alongside the icon, then clear it or show a static warning. Refresh controls signal work in their own icon slot. Reduced motion keeps a static mark. The New Environment card has a keyboard-operable default action and four independent shortcuts.

One actionable Cloud association row opens exact Runtime drawer. Separate connection, route and approval. Focus/hover info beside route explains direct vs Gateway in overview and picker. Confirm disconnect; route changes retain verification and operation receipt. Local/Cloud tabs own perspective through drawer close; split arrow opens anchored menu. Manage approval requires Cloud origin + ENV ID; open `/environments/{env_public_id}/access` there.

## Platform presentation

Only trusted startup/attach/health/management/hello supply `runtime_platform`/`runtime_linux_distribution`. Exact distro ID chooses bundled mark; never infer from ID_LIKE/name/WSL/image. Unknown Linux: Tux; otherwise device mark. Main persists by stable Environment identity. Renderer cannot write facts or infer health/access. Same slot/localized accessible name across disconnect/restart.

# Boundaries

Registration edits do not delete Runtime/Gateway/WSL/remote resources or change policy. Diagnostics transient. [Readiness](desktop-runtime-process-lifecycle.md#readiness) owns admission, [continuity](desktop-interaction-continuity.md) drafts/authority/fencing, [SSH](desktop-ssh-environment-settings.md)/[WSL](desktop-wsl-runtime-operations.md) their fields/lifecycle.

# Evidence

- `redeven:desktop/scripts/check-welcome-form-alignment.mjs` checks creation, picker hit targets and visible validation at desktop and touch widths.

 desktop/src/main/environmentAccess.ts and runtimeConnectionProjection.test.ts own projection/regressions.
