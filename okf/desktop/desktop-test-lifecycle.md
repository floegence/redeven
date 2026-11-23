---
type: Development Contract
title: Desktop qualification lifecycle
tags: [desktop, testing, lifecycle, qualification]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Desktop supervisor owns scenario/resource/cleanup deadlines. Acceptance leaves no owned processes, bridges or fixtures; preserve production Quit and independent Runtime. Names/ports grant no stop authority. Timeout/interruption/forced cleanup/residue fails with retained manifest evidence.

# Contract

## Choosing a launch path
Start with `scripts/dev_desktop.sh --dry-run` in a task-owned profile through the configured test runner. Check where the profile, temporary files, caches, logs and evidence will live. For services outside the runner, verify their data directories before launch. An unsuitable host service rules out that launch path, not necessarily the test.

If the feature does not depend on a platform-specific API, try the real dev Desktop in a task-owned graphical environment on approved storage, such as a Linux VM whose disk and logs are on that volume. Do not move user data, change permissions or use another task's running profile. For a native-only feature, retain the native requirement and identify the exact assertion that remains blocked.

For a Linux container on macOS, verify that the task's Runtime directory supports binding a Unix socket and changing its permissions. A shared checkout can build successfully while the Runtime cannot start on that filesystem. Use a task-owned Linux-native mount for the Runtime directory on the verified external Docker disk; keep reports in the project run directory and remove the mount with the session.

Exercise the user action in the actual product window and record the observable result and platform. A dry run, self-test, browser mock or working graphical session alone does not qualify the feature. Linux coverage does not certify macOS-specific behavior. When blocked, record the failing step and the applicable alternatives tried.

## One lifecycle owner
Maintained Electron and mixed browser launch entries use `scripts/desktop_test_session.mjs`. Normal completion, assertion failure, scenario deadline, SIGINT, SIGTERM, and worker failure enter the same idempotent cleanup promise.

Runtime target-root registration precedes launch so a startup failure or restarted Runtime remains discoverable through the existing inventory/digest stop contract.

## Cleanup and result ownership
Cleanup releases held requests, requests normal Desktop exit for at most five seconds, then identity-checks TERM and bounded escalation when necessary.

Retry cleanup operates only on the explicit saved manifest and never upgrades its test result.

# Boundaries

No-argument `scripts/check_desktop.sh` selects headless checks. Each broad qualification retains its own assertions, evidence, and original deadline.

# Evidence

- Lifecycle owner: `scripts/desktop_test_session.mjs` and `scripts/desktop_test_processes.py`.

- Failure and identity regressions: `scripts/desktop_test_session.test.mjs`.

- Gate and launch inventory policy: `scripts/desktop_test_session_policy.test.mjs`.
