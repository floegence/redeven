---
type: Architecture Contract
title: Plugin platform integration
tags: [architecture, plugins, local-ui, redevplugin]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Redeven mounts one published ReDevPlugin Host, HTTP namespace, client and scope at an explicit root. Verify identity before admission. On close, remove authentication only after the released four-hash drain durably acknowledges that session. Layout and routing confer no authority.

Local UI keeps `app_session_credential` in the trusted parent for `POST /api/local/app/session/ready` via `X-Redeven-App-Session`. Center prepares each child at `/__center/app-origins`.

# Contract

[Adapters](redevplugin-redeven-adapters.md) compose modules. [Lifecycle](redevplugin-package-lifecycle.md) owns inspection/install. Local generation changes cancel waits and fence credentials. Stop Local UI/hijacked admission, cancel Agent sessions, drain leases/handlers, then close Host idempotently. Bind canonical sibling executable, target, IPC/WASM ABI, exact build, lease replay and limits. [Process](plugin-process-sessions.md), [background](plugin-background-entries.md), [surface](redevplugin-surface-recovery.md) and container lifetimes differ.

Each Activity window or Workbench widget owns a fresh WebSDK slot, iframe and origin. Responsive chrome preserves Shell-root windows and frames. Reconcile lost close replies against exact authority. Disposal cannot revoke. Children need no product renderer and receive no parent credentials or management rights.

Pure Web uses released storage/settings. Forward binary traffic intact with Surface/session checks. Actions use Execution/Event, backend and background use Workers. Atomic staging need not be zero-copy. Coalesced watches report snapshots. [Embedded Flower](../ai/flower-plugin-conversations.md) binds product conversations.

# Boundaries

Inventory awaits channel access and, locally, plugin session registration. App Center counts the returned snapshot and shows a dash until available, including on failure.

The [host boundary](redevplugin-boundary.md) owns platform separation. Activity, Workbench, windows/widgets, inventory keys and product layout/settings are not manifest fields.

# Evidence

`pluginWebBrowser.fixture.ts` qualifies Web modules, browser Worker/Canvas, storage/binary I/O and close/revoke. `TestPublishedAuthorWorkerRunsThroughRedevenRuntime` separately qualifies published backend WASM results and rejection/recovery.
