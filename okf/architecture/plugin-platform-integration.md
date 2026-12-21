---
type: Architecture Contract
title: Plugin platform integration
tags: [architecture, plugins, local-ui, redevplugin]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Mount one published ReDevPlugin Host, HTTP namespace, client and explicit scope root. Authenticate before admission. Remove authentication only after durable four-hash session drain. Local UI keeps `app_session_credential` in trusted parent for `POST /api/local/app/session/ready` via `X-Redeven-App-Session`. Center prepares children at `/__center/app-origins`.

# Contract

[Adapters](redevplugin-redeven-adapters.md) compose modules. [Lifecycle](redevplugin-package-lifecycle.md) owns inspection/install. Local generation changes cancel waits and fence credentials. Stop Local UI/hijacked admission, cancel Agent sessions, drain leases/handlers, then close Host idempotently. Bind canonical sibling executable, target, IPC/WASM ABI, exact build, lease replay and limits. [Process](plugin-process-sessions.md), [background](plugin-background-entries.md), [surface](redevplugin-surface-recovery.md) and container lifetimes differ.

Give each Activity window or Workbench widget a fresh WebSDK slot, iframe and origin. Preserve Shell-root windows and frames across layouts. Reconcile lost closes against exact authority. Disposal cannot revoke. Children need no product renderer and receive no parent credentials or management rights.

Use released Web storage/settings. Check Surface/session on intact binary traffic. Route actions through Execution/Event and backend/background through Workers. Atomic staging may copy. Coalesced watches report snapshots. [Embedded Redi](../ai/flower-plugin-conversations.md) binds conversations.

# Boundaries

Inventory requires channel access and local plugin session registration. App Center counts only returned snapshots, otherwise shows a dash.

The [host boundary](redevplugin-boundary.md) excludes Activity, Workbench, windows/widgets, inventory keys and product layout/settings from manifests. Layout and routing convey no authority.

# Evidence

`pluginWebBrowser.fixture.ts` qualifies Web modules, browser Worker/Canvas, storage/binary I/O and close/revoke. `TestPublishedAuthorWorkerRunsThroughRedevenRuntime` separately qualifies published backend WASM results and rejection/recovery.
