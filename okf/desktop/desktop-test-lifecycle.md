---
type: Development Contract
title: Desktop qualification lifecycle
tags: [desktop, testing, lifecycle, qualification]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Desktop supervises deadlines and cleanup without changing Quit or independent Runtime. Timeout, interruption, forced cleanup or residue fails qualification. Retain the manifest. Names and ports grant no stop authority. Leave no owned processes, bridges or fixtures.

# Contract

## Choosing a launch path
Run `scripts/dev_desktop.sh --dry-run` via configured runner and task profile. Verify profile, temp, cache, log, evidence and external service storage. Record platform, visible product-window effects, blocked assertions and alternatives. Startup, dry runs, mocks and self-tests alone cannot qualify behavior.

Try portable features on real dev Desktop on an approved task-owned graphical host with compliant storage. Preserve user data, permissions and other profiles. Test native features natively.

For Linux containers on macOS verify Runtime socket bind and chmod on a temporary Linux-native mount on verified external Docker storage. Keep project-run reports and remove mount.

## Electron test runtime on macOS
With managed project and run roots, preflight, preload tests and supervised stock launches use one read-only Electron.app in the Redeven cache per version, architecture and pinned archive checksum. This keeps the Launch Services registration path stable across checkouts. Validate the downloaded archive and the extracted bundle, including helpers and links. Reject damaged caches without replacing a possibly running app.

Only the runtime is shared. Keep user data, writable browser state, temporary files and evidence scoped to the run. Development identities, signing and packaged-app checks keep their separate launch paths.

## One lifecycle owner
Register Runtime roots before launch for inventory/digest stop across restarts. Electron and mixed-browser entries share `scripts/desktop_test_session.mjs` and idempotent cleanup on success, failure, deadline, SIGINT or SIGTERM.

## Cleanup and result ownership
Release requests, allow 5 s for exit and verify identity before TERM and bounded escalation. Retry only from saved manifest. Preserve original result.

# Boundaries

`scripts/check_desktop.sh` defaults to headless. Preserve broad assertions, evidence and deadlines.

# Evidence

Use built Desktop, matching development bundle and offline model.

- [Workbench zoom](../../desktop/scripts/check-workbench-zoom.mjs) uses `REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT` and `FLOEGENCE_TEST_REPORTS`. It runs the [zoom budget](../ui/workbench-composition.md) on a visible Environment window, captures settled text and verifies selection and local scrolling.
- [Redi thinking](../../desktop/scripts/check-redi-thinking.mjs) checks native Environment disclosure, nested scroll, adjacent tools, focus and reduced motion with isolated profile and `REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT`.
- [Terminal Quit](../../desktop/scripts/check-shared-terminal-quit.mjs) verifies Electron exit, unchanged Runtime/Bash IDs, model input, Activity replay and control after relaunch with independent HTTP fixture.
- `scripts/desktop_test_processes.py`, `scripts/desktop_test_session.test.mjs` and `scripts/desktop_test_session_policy.test.mjs` cover processes, failures, identity and launch policy.
