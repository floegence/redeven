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

- Confirm target/root, open direct channel, resolve target, verify package and attempt stop. Isolate old root on wipe. Install, start, verify Runtime then catalog/Local UI and clean old data.
- Before SSH dispatch report host and transport only. Wipe has not begun.
- Wipe excludes deleted/out-of-root executables from fresh inventory without granting stop authority. Keep unresolved paths. Preserve-data checks all. Verify one current binary matching startup PID, package version and commit before access.
- Journal actual failure phase outside root. Recheck cache on recovery without journaled package identity.

# Boundaries

Never scan home, follow unconfirmed symlinks, prune containers globally or delete outside confirmed root/quarantine. Desktop sequences bounded remote actions, journal commits, progress and retries.

# Evidence

- `redeven:desktop/src/main/reinstallTargetCoordinator.ts:1` - Source.
