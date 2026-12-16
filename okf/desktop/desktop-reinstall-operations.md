---
type: Desktop Contract
title: Desktop managed Environment reinstall
tags: [desktop, reinstall, runtime, ssh, containers]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Both Reinstall modes target Runtime only. Wipe can recover a confirmed root even with unknown processes or broken state. [Interaction continuity](desktop-interaction-continuity.md) owns confirmation. Preserve journal and diagnostics on timeout or cancellation.

# Contract

- Confirm target/root, open direct channel, resolve target, verify package, attempt stop. For wipe, isolate old root. Install, start, verify Runtime then catalog/Local UI, clean old data.
- Before SSH dispatch report host and transport diagnostic only. A new wipe has yet to begin.
- Wipe excludes deleted and out-of-root executables from fresh inventory without stop authority. Keep unresolved paths. Preserve-data checks full inventory. Require one verified current binary matching startup PID, package version and commit before verifying access.
- Journal the true failing phase outside the root. Revalidate current package cache on recovery without journaled package identity.

# Boundaries

Never scan a home directory, follow an unconfirmed symlink, prune containers globally or delete outside the confirmed root/quarantine. Remote commands perform bounded actions; Desktop owns sequence, journal commits, progress and retry.

# Evidence

- `redeven:desktop/src/main/reinstallTargetCoordinator.ts:1` - Source.
