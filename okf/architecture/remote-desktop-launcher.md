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

Daily connection shows display picker only for multiple displays, control/view-only and one Connect action. Retain host identity, omit completed setup. Access settings manages independent features per [feature access](host-applications.md#feature-access). Offer setup for unconfigured, complete missing prerequisites, pause enabled or resume paused. Confirm pause, preserve preferences; no reset/removal. Local app launch needs neither grant. Explain missing screen/input grants by purpose; view-only needs no input grant. Refresh changes no intent, viewer or failure. Disabling approval reuse affects future confirmation, not OS grants.

Keep SSH challenge, preparation, progress and opening in one dialog. [SSH deployment](remote-desktop-ssh-deployment.md) owns credentials/admin scope. Opening changes no OS permission. Dismissal clears credentials/auto-open and releases pending viewers but retains one operation/subscription; reopening restores progress/challenge/outcome. Completed setup still needs Connect. Explicit Cancel rolls back; navigation, disposal or Desktop close cancels owned work. Challenges keep original deadlines.

Show observed stages only. Forward media substate only in `preparing_media`, retaining prior byte reports. Determinate requires measured counts/total; validation/unpack use one indeterminate cue. Never imply completion after interruption. Keep active step visible in bounded scroll region, footer reachable and focus stable. Use labeled native selectors, one atomic announcement and real progressbar semantics; decorative artwork conveys no authority. Respect reduced motion/forced colors.

# Boundaries

Desktop retains origin-only target validation and environment-scoped admission. Adapters cannot bypass either.

# Evidence

- `HostAccess.browser.test.tsx`: management, local launch, grants, lifecycle, narrow locales and artwork.
- `RemoteDesktopPanel.browser.test.tsx`: selectors, focus, authorization and localized/forced-color layouts.
- `src/styles/remoteDesktopLauncher.browser.test.tsx`: connection/setup views, focus, dismissal continuity, explicit connection, credential clearing, challenges, cancellation and late-viewer release.
- `RemoteDesktopIcon.tsx`, `WorkbenchSoftIcons.tsx` and `navigationIcons.browser.test.tsx`: monitor/pointer navigation, themed Dock tile, actual-size silhouettes and high contrast.
