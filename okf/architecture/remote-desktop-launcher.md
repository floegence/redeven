---
type: Interaction Contract
title: Remote desktop connection launcher
tags: [desktop, applications, interaction, accessibility]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Host Applications separates connection, setup and feature management. Access settings directly manages independent application-window and desktop access. Local application launch needs no remote-access permission. Setup asks only for missing grants; daily connection stays focused.

# Contract

Daily view shows host, multi-display picker if needed, control/view-only and Connect. In [access settings](host-applications.md#feature-access), offer setup, missing prerequisites, confirmed pause retaining preferences or resume. Exclude reset/removal. Explain screen and input grants. View-only needs no input. Refresh preserves intent, viewer and errors. Disabling reuse changes future confirmation only.

One [SSH deployment](remote-desktop-ssh-deployment.md) dialog spans challenge through opening without changing OS grants. Dismiss clears credentials and auto-open, releases pending viewers and retains one operation/subscription. Reopen restores progress, challenge with original deadline or result. Require Connect after setup. Cancel rolls back. Navigation, disposal and Desktop close cancel owned work.

Show observed stages. Show media only in `preparing_media`, retaining prior bytes. Require measured count and total for percentages. One indeterminate cue for validation/unpack. Interruptions stay incomplete. Keep step visible, scroll bounded, footer reachable and focus stable. Use labeled native selectors, atomic announcement and progressbar semantics. Honor reduced motion/forced colors. Artwork grants nothing.

# Boundaries

Desktop validates origin-only targets and Environment admission for every adapter.

# Evidence

- `HostAccess.browser.test.tsx` covers management, launch, grants, lifecycle, narrow locales and art.
- `RemoteDesktopPanel.browser.test.tsx` covers selectors, focus, access, locales and forced colors.
- `src/styles/remoteDesktopLauncher.browser.test.tsx` covers connection, setup, focus, dismissal, credentials, challenges, cancellation and late viewer release.
- `RemoteDesktopIcon.tsx`, `WorkbenchSoftIcons.tsx`, `navigationIcons.browser.test.tsx` cover monitor/pointer, themed Dock, actual size and contrast.
