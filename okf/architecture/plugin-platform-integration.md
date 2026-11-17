---
type: Architecture Contract
title: Plugin platform integration
tags: [architecture, plugins, local-ui, redevplugin]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Redeven mounts one published ReDevPlugin Host/HTTP namespace/client/scope at an explicit root. Unproven identity fails closed. Session close uses the released durable four-hash drain; remove authentication only after exact acknowledgement.

# Contract

[Adapters](redevplugin-redeven-adapters.md) owns module composition; [package lifecycle](redevplugin-package-lifecycle.md) owns inspection/installation. Local generations cancel replaced waits and fence late credentials. Shutdown closes Local UI/hijacked admission, cancels Agent sessions, drains leases/handlers, then closes Host idempotently. Runtime binds the canonical sibling executable, target, published IPC/WASM ABI, exact build, lease replay and limits. [Process](plugin-process-sessions.md), [background](plugin-background-entries.md) and [surface recovery](redevplugin-surface-recovery.md) own their lifetimes; containers are separate.

Activity uses fresh SDK slots in stable Shell-root windows; responsive chrome cannot remount/adopt iframes. Workbench projects widgets. Lost close replies reconcile exact authority; disposal alone does not revoke it. Each placement owns its iframe/slot, origin and released WebSDK. Web content needs no product renderer; children cannot borrow parent credentials or management authority.

Pure Web storage/settings use released APIs. Product forwards binary requests without protocol translation or replacing Surface/session checks. Actions use Execution/Event; backend/background uses Worker lifecycle. Atomic staging and coalesced snapshot watches imply neither zero-copy nor a change log. [Embedded Flower](../ai/flower-plugin-conversations.md) adds product-owned conversation bindings to this same platform.

# Boundaries

The [host boundary](redevplugin-boundary.md) owns platform separation. Activity, Workbench, windows/widgets, inventory keys and product layout/settings are not manifest fields.

# Evidence

`internal/redevpluginintegration/integration.go` constructs Host. `pluginWebBrowser.fixture.ts` explicitly qualifies Center/Gateway Web modules, browser Worker, Canvas, private storage, binary roundtrip and close/revoke; it does not qualify backend WASM. `TestPublishedAuthorWorkerRunsThroughRedevenRuntime` uses the released worker-template package and verified product runtime to check WASM results, structured rejection and a subsequent successful invocation.
