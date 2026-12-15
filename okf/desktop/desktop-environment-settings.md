---
type: Desktop Contract
title: Environment settings sessions, connections and presentation
tags: [desktop, environments, settings, interaction]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

One target-bound settings session owns connection/access drafts and immediate opening. Local opens Access & security without a connection editor. Access management uses existing WSL authority only after exact-distribution discovery confirms it is running; opening/loading never starts stopped distros. Distinguish current password constraints from saved next-start configuration.

# Contract

## Settings session

Each opening owns connection baseline/draft and lazy access baseline/draft. Health refresh retains running facts, nodes, listeners, filters/selection/scroll and QR, never reloads access/security config. Save fences old reads; late closed-session failures notify without affecting new editor. Access groups current connection/browser/sign-in/HTTPS; restore recovery-pending protection first.

Keep one editing session per selected environment. A target switch requires explicit discard of pending edits. Present a stable footer, distinguish same-name environments and explain read-only access. Commit a new password to the draft only after confirmation. Back and Cancel clear unconfirmed input and keep other edits. Distinguish immediate verification changes from saved configuration awaiting restart. Check HTTPS readiness before offering an immediate restart. Keep runtime-dependent categories bound to their opening environment and offer recovery if the target changes.

## Presentation

Embed the canonical editor in the [global host](../ui/runtime-settings.md#host-and-destinations); standalone caps at 50rem × 44.375rem. Tabs/loading/disclosures retain origin and drafts. Show current connection facts together, selectable and wrapping; distinguish pending password removal from saved state and never show passwords. Keep QR/recovery geometry independent of actions. Floe owns focus, Escape and forced colors. Loading, narrow stacking and disclosure must not remount, recenter or intercept inputs. Welcome shares compact theme/language and model feedback.

## Connection facts

Preserve namespaces; failure proves no exit, explicit Stop clears addresses. Name Environment before URLs; no SSH alias/WSL localhost guesses. Address counts cannot resize host. Browser disclosure shows scope/filtered and total counts, preserves expansion, excludes copy/share/access for environment-only routes. Gateway display/clipboard/QR omit secrets; routes confer no lifecycle authority. Public access is separate. Bind/protocol/port/password/cert changes apply at next start; draft does not invent URL; failure preserves verifier.

# Boundaries

[Verified routes](desktop-environment-access.md) owns identity association/saved access defaults; [SSH settings](desktop-ssh-environment-settings.md) fields/secrets; [library](desktop-environment-library.md#library) grouping/grids/search/counts/pins; [interaction continuity](desktop-interaction-continuity.md) open sessions, drafts, invalidation and stale replies. Unsupported legacy links retain recovery facts. Presentation adds no modal, focus, persistence or lifecycle owner.

# Evidence

- `redeven:desktop/scripts/check-environment-settings.mjs` - Actual inventory grouping, localized field geometry, retained drafts and selector lifetime at 320/768/1280px in light/dark themes.
- `redeven:desktop/scripts/check-settings-hit-targets.mjs` - Tests.

- `redeven:desktop/src/welcome/EnvironmentSettingsDialog.css` - Source.
