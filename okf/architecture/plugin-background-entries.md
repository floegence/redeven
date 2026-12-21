---
type: Architecture Contract
title: Plugin background entries
tags: [architecture, plugins, background, redevplugin]
lifecycle: contract
reviewed_at: "2026-10-31"
---
# Summary

ReDevPlugin owns headless Workers and durable intervals. runtime_start and on_demand use its background manager. Starts are idempotent per instance and Environment, independent of Activity or Workbench visibility. Ordinary install and enable review authorizes the declared lifecycle.

# Contract

Intervals require background.method.v1 and background.interval.v1. Supply method, parameters, synchronous Environment job Worker without preflight/confirmation, period 1,000–86,400,000 ms and budget 1–300,000 ms within period.

Claim durably before serial per-instance dispatch. Wait one period initially and after completion. Coalesce missed runs. Preserve completed plans on restart. Mark unfinished claims unknown without later replay or resolution. Disable, uninstall, replacement and revocation fence and cancel exact work. Drain before closing state.

Intersect validated Runtime LocalMax snapshot with Env App cap. Deny admin and unknown effects. Jobs use no user session, cached authority or overrides. Permission loss blocks dispatch but preserves intent. ReDevPlugin checks owner, trust, grants, revisions, admission and claim. File, process, secret and network adapters retain approval scope, lifetime and live-session requirements.

# Presentation

Localize cadence in review. Expand method, period and budget. Refresh owner inventory for `background_interval` (scheduled with next run, running, stopped or blocked). Prior failures/unknowns offer no Retry or status override. Separate process diagnostics.

# Boundaries

ReDevPlugin schedules, recovers and migrates. Redeven enforces policy. Apps own business state. See [integration](plugin-platform-integration.md), [process sessions](plugin-process-sessions.md) and [host boundary](redevplugin-boundary.md).

# Evidence

- ReDevPlugin 3.11.0 publishes BackgroundModule.Policy, verified summaries and status. 3.11.1 admits declared Environment-private storage by active durable claim. Management requires sessions. Diagnostics follow closed platform contracts.
- `background_policy_adapter_test.go` checks immutable caps, absent policy and sessionless cancellation. Inventory/security and AppManagement browser tests cover state changes, disclosure, narrow layouts and themes.
