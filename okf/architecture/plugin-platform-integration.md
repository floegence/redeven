---
type: Architecture Contract
title: Plugin platform integration
tags: [architecture, plugins, local-ui, redevplugin]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Local UI exchanges `app_session_credential` for readiness at `POST /api/local/app/session/ready` using `X-Redeven-App-Session`. The credential stays in the trusted parent. Center prepares each dedicated child at `/__center/app-origins`; neither routing nor a restored layout authorizes execution.

Redeven mounts one published ReDevPlugin Host, HTTP namespace, client and scope at an explicit root. Unproven identity fails closed. Session close uses the released durable four-hash drain; Redeven removes authentication only after exact acknowledgement for that session.

# Contract

[Adapters](redevplugin-redeven-adapters.md) owns module composition; [package lifecycle](redevplugin-package-lifecycle.md) owns inspection/installation. Local generations cancel replaced waits and fence late credentials. Shutdown closes Local UI/hijacked admission, cancels Agent sessions, drains leases/handlers, then closes Host idempotently. Runtime binds the canonical sibling executable, target, published IPC/WASM ABI, exact build, lease replay and limits. [Process](plugin-process-sessions.md), [background](plugin-background-entries.md) and [surface recovery](redevplugin-surface-recovery.md) own their lifetimes; containers are separate.

Activity uses fresh SDK slots in stable Shell-root windows; responsive chrome cannot remount/adopt iframes. Workbench projects widgets. Lost close replies reconcile exact authority; disposal alone does not revoke it. Each placement owns its iframe/slot, origin and released WebSDK. Web content needs no product renderer; children cannot borrow parent credentials or management authority.

Pure Web storage/settings use released APIs. Product forwards binary requests without protocol translation or replacing Surface/session checks. Actions use Execution/Event; backend/background uses Worker lifecycle. Atomic staging and coalesced snapshot watches imply neither zero-copy nor a change log. [Embedded Flower](../ai/flower-plugin-conversations.md) adds product-owned conversation bindings to this same platform.

# Boundaries

The Env App requests inventory after the current channel completes access authorization. Local entries also await plugin session registration. Counts belong to a returned session snapshot. App Center displays a dash while it has no snapshot, including after a failed initial read.

The [host boundary](redevplugin-boundary.md) owns platform separation. Activity, Workbench, windows/widgets, inventory keys and product layout/settings are not manifest fields.

# Evidence

`pluginWebBrowser.fixture.ts` qualifies Web modules, browser Worker/Canvas, storage/binary I/O and close/revoke. `TestPublishedAuthorWorkerRunsThroughRedevenRuntime` separately qualifies published backend WASM results and rejection/recovery.
