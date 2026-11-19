---
type: Architecture Contract
title: Flower conversations embedded in user plugins
tags: [flower, plugins, capabilities, isolation]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Published agent.conversation embeds official Flower or drives custom/headless UI. Redeven owns business bindings; ReDevPlugin owns SDK/Source/permissions/resources; Floret owns history/execution.

# Contract

## Public integration

Register contract 1.3 and all exact previous pins. `client.openAgent(id)` opens a packaged `agents.json` profile without starting a model or creating a conversation. The verified package owns the definition. Its optional `object_key` and profile ID can explicitly adopt an existing binding, preserving preferences and history. Revalidate the instance under the binding write lock; retired grants never cross versions. `bindAgent` remains the revision-checked dynamic profile path. Use `conversations.open({ key, lifetime: "temporary" })` for multi-turn context limited to the current window; omit lifetime for saved history. Both support custom UI or `agent.mount`.

A temporary conversation belongs to a live authenticated surface, installation and Agent binding. It uses the ordinary Flower execution path with a memory Floret host, private memory product stores, live binding authorization and a disposable tool workspace. Bounded reads carry temporary updates without writing chat content to platform subscription events. Closing an official view detaches; stopping a turn preserves the conversation. Explicit close invalidates the exact ID. Surface retirement releases the window; a new window cannot adopt it. Storage lifetime does not undo authorized external tool effects.

For temporary text chat, `temporary.reply` uses the released synchronous `agent.conversation.client.execute` route. The view owns optional prior exchanges in memory. A request-scoped Floret Host executes against `storage.Memory()` and shuts down before the call returns; no product thread, scratch directory or saved transcript is created. Binding and model preferences persist independently. No tools, replay or automatic fallback to durable chat. The [host guide](../../internal/redevpluginintegration/author_capabilities.go) specifies the SDK call and limits. Both preview and installed surfaces receive the same operation.

The closed redeven.flower.client/1 catalog provides history, model/reasoning, pins, queue/edit/fork, Goal/compaction, files, input/approval, live state and computer interaction. Byte schemas match JSON Base64. Host export handles empty/binary files up to 16 MiB. Workspace reads require file_read; creation adds file_write/full_access and Git filesystem coordination. Favorites and model/reasoning/directory preferences belong to the binding; revision conflicts fail without replay. Creation freezes only binding defaults, never ordinary personal defaults.

An in-plugin model picker uses `binding.describe` and `preferences.patch`. For trusted host settings, `agent.reviewConfiguration` returns `saved` or `cancelled`. Redeven marks only an explicit dismissal before any save attempt as cancellation; rejection on owner loss or a failed save remains a failure. The SDK bounds human review by the prepared confirmation expiry and uses the ordinary RPC timeout for transport. Neither expiry nor a lost response proves that a submitted write did not happen.

Trusted parent dialogs own grants, connection/provider management, mandatory native approval and official computer settings. Their routes acquire generation leases after permission checks; load failures stay visible and cancellable. Never disclose host credentials/confirmation IDs. Computer actions resolve the owned conversation; reread access and exact target after confirmation.

## Isolation and lifetime

pluginflower owns bindings, immutable membership, drafts/outbox and lifecycle/cleanup receipts, never messages. Bind before visibility. Ordinary list/search/direct/history/events/files/computer/orphan paths exclude plugin roots/descendants; guessed IDs and other bindings grant no access.

Author previews register the same published conversation capability and official view as installed plugins. Each released `authoring.Environment` retains its own Host, grants, package instance and session validation. The shared Flower adapter routes native methods, confirmations and MCP resources by that environment's current preview instance; it never retries a failed dispatch on the installed Host. The in-memory environment registration ends with its Host and is rebuilt from the released snapshot on reopen. Automation work authority stays unavailable in previews.

Preview audit IDs are local to each isolated platform store, so product lifecycle receipts include the preview instance as well as the event ID. Installed receipt identities remain unchanged. Draft deletion retains its existing owner RWX authorization; formal uninstall still requires admin. It first uninstalls only its preview with `DeleteData` through the published Host, then closes/removes the workspace. Actual audit outcomes drive the existing canonical conversation cleanup; interrupted removal resumes without reinstalling or affecting the formally installed copy.

Integration.Close owns observers/reconciliation independently of the canceled construction deadline. View close detaches observation without canceling work. Drafts/files survive fresh origins; flush before close and retain conflicting intent. Unknown sends retain original request identity for authoritative lookup, without replay/replacement creation. Scoped cursors reconnect with current-state reset, not a journal.

Retain uninstall seals history/clears grants; purge records cleanup before canonical deletion. Recovery exchanges both datasets once by verified plan hash. Unknown receipts seal exact binding IDs; original-plan successful commit/status reconciles regardless of audit order. Reinstall cannot resolve uncertainty. Resume cleanup before Floret activation; upstream stores stay opaque.

## Execution

Freeze/revalidate Source/profile/grants before provider work, effects and delayed disclosure. Expiry/revocation cancels exact run/turn plus descendants; new grants never revive old authority. Mandatory native approval remains under full_access; lost replies stay unknown and reviews are single-use.

Profiles declare methods/Skills and role-selected user Skills. MCP binds exact ID/slot/revision/schema and reviewed content scope, never display names. Native MCP uses released process/connectors with independent grants, minimal environment, revocation/cleanup and no global registry entry. Native credential refs require a configured host resolver; ordinary credential-bearing connections use the trusted MCP editor. No default native secret vault is claimed.

[MCP runtime](mcp-runtime.md) owns content/local OAuth and explicit unsupported capability flags. Background scheduling is separately authorized, never a retained browser session.

# Evidence

[Author preview regressions](../../internal/redevpluginintegration/author_flower_test.go) cover capability admission, independent grants/history, observer revocation, reopen identity and idempotent deletion. Shared native-method and MCP tests run against both installed and author Hosts. `REDEVEN_AUTHOR_FLOWER_BROWSER=1` enables `TestAuthorFlowerBrowser`: it starts without preview grants, opens exact-instance permissions from capability inspection and reviews grants through the trusted UI. It dismisses the model panel both immediately and after the ordinary bridge timeout, checks that neither dismissal writes configuration, then saves a model through `agent.reviewConfiguration`. A deterministic provider verifies that model selection and drives the real author workspace, published SDK, official Flower view, native method and trusted mandatory approval; reload and 390px layout checks retain evidence under `REDEVEN_AUTHOR_FLOWER_REPORT_DIR`. No user state or model credentials are used.

plugin_conversation_*/pluginflower tests cover authority, quotas, lifecycle and uncertain effects. Installed tests cover native methods, stdio/HTTP MCP, legacy contracts and recovery; browsers cover drafts, OAuth/computer management and exports. Opt-in TestInstalledPluginFlowerRealDeepSeek verifies unchanged source-profile hashes, public SDK/official bundle, mandatory approval, receipt loss and fresh-origin draft/files. Its parent is a fixture. `check_plugin_flower_product.mjs` separately installs the exported package into an isolated real binary and checks production approval, hidden history and restart persistence. [Full long-thread qualification](../operations/flower-long-thread-gate.md) remains mandatory and separate.
