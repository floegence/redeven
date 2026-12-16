---
type: Architecture Contract
title: Plugin background entries
tags: [architecture, plugins, background, redevplugin]
lifecycle: contract
reviewed_at: "2026-10-31"
---
# Summary

ReDevPlugin owns headless Worker lifecycle and durable intervals. A plugin may declare runtime_start, on_demand or interval. The first two use the platform background manager: starts are idempotent, scoped to the installed instance and environment, and independent of visible Activity or Workbench surfaces.

# Contract

Interval entries require background.method.v1 and background.interval.v1. Declare method and parameters, a synchronous environment job Worker without confirmation/preflight, period 1,000–86,400,000 ms and budget 1–300,000 ms within that period.

ReDevPlugin durably claims before dispatch, serially per instance. Wait one period before first run and after each completion. Coalesce missed periods. Restart retains completed plans and marks unfinished claims unknown. Later intervals neither replay nor resolve them. Disable, uninstall, replacement and revocation fence and cancel exact work. Host drains before closing state.

Redeven applies method effects to a snapshot of validated Runtime LocalMax intersected with the Env App cap. Deny admin and unknown effects. Environment jobs use no user session, cached authority or overrides. ReDevPlugin verifies owner, package trust, grants, revisions, admission and claim. Filesystem, process, secret and network access still require their adapters' approvals, including live sessions where required. File and connection approvals keep owner and lifetime.

Ordinary install/enable review authorizes the declared lifecycle. Disable stops it. Permission loss blocks dispatch but preserves enabled intent.

# Presentation

Localize cadence in install review. Disclose method, period and budget on expansion. Refresh owner inventory for `background_interval` status (scheduled with next run, running, stopped or blocked). Show prior failure/unknown without Retry. Old diagnostics never override status. Keep process diagnostics separate.

# Boundaries

ReDevPlugin owns scheduling through recovery and contiguous store migration. Redeven owns policy and controls. Applications own business state. See [integration](plugin-platform-integration.md), [process sessions](plugin-process-sessions.md) and [host boundary](redevplugin-boundary.md).

# Evidence

- ReDevPlugin 3.11.0 published BackgroundModule.Policy, verified summaries and inventory status.
- 3.11.1 admits declared environment-private storage by active durable claim. Management still needs a session. Failure diagnostics use the closed platform contract.
- `background_policy_adapter_test.go` checks immutable caps, absent policy and sessionless cancellation.
- Inventory/security and AppManagement browser tests check state, changes, disclosure, narrow layouts and both themes.
