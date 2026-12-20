---
type: Development Contract
title: Desktop qualification lifecycle
tags: [desktop, testing, lifecycle, qualification]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Desktop supervisor owns scenario/resource/cleanup deadlines. Acceptance leaves no owned processes, bridges or fixtures; preserve production Quit and independent Runtime. Names/ports grant no stop authority. Timeout/interruption/forced cleanup/residue fails with retained manifest evidence.

# Contract

## Choosing a launch path
Run `scripts/dev_desktop.sh --dry-run` via the configured runner in a task-owned profile. Verify storage for profiles, temp files, caches, logs, evidence and external services. Rule out unsuitable paths individually.

For portable features try real dev Desktop on an approved task-owned graphical host, such as a Linux VM with disk and logs on approved storage. Preserve user data, permissions and other profiles. Native features require native coverage.

For Linux containers on macOS, verify Runtime can bind and chmod Unix sockets even if the shared checkout builds. Use a task-owned Linux-native mount on the verified external Docker disk. Keep reports in the project run and remove the mount afterward.

Record platform and visible effects of actual product-window actions. Dry runs, self-tests, mocks or graphical startup alone cannot qualify them. Record blocked assertions and alternatives tried.

## One lifecycle owner
Register Runtime roots before launch for inventory/digest stop across failure or restart. Maintained Electron and mixed-browser entries share `scripts/desktop_test_session.mjs` and one idempotent cleanup promise for success, assertion/worker failure, deadline, SIGINT and SIGTERM.

## Cleanup and result ownership
Release requests, allow 5 s for normal exit, then verify identity for TERM and bounded escalation. Retry only from the saved manifest, preserving the test result.

# Boundaries

`scripts/check_desktop.sh` defaults to headless. Broad runs keep their assertions, evidence and deadlines.

# Evidence

- [Redi thinking details](../../desktop/scripts/check-redi-thinking.mjs) checks a native Environment window with a matching development bundle, isolated profile and offline model. Run it explicitly with a built Desktop and `REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT`. It records disclosure frames, inner and outer scrolling, neighboring tools, keyboard focus and reduced motion.

- [Shared terminal Quit](../../desktop/scripts/check-shared-terminal-quit.mjs) uses a built Desktop, its matching development bundle and the real Quit flow. It checks Electron process exit, unchanged Runtime and Bash identities, offline model input, Activity replay and user control after relaunch. The HTTP model fixture runs independently of Desktop.

- Lifecycle owner: `scripts/desktop_test_session.mjs` and `scripts/desktop_test_processes.py`.

- Failure and identity regressions: `scripts/desktop_test_session.test.mjs`.

- Gate and launch inventory policy: `scripts/desktop_test_session_policy.test.mjs`.
