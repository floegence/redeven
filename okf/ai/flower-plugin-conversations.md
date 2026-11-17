---
type: Architecture Contract
title: Flower conversations embedded in user plugins
tags: [flower, plugins, capabilities, isolation]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Published agent.conversation embeds official Flower or drives custom/headless UI. Redeven owns business bindings; ReDevPlugin owns SDK/Source/permissions/resources; Floret owns history/execution.

# Contract

## Public integration

Consume coordinated ReDevPlugin 3.31.1/Floe 0.101.44. Register contracts 1.1.0 and exact legacy 1.0.0. Import createAgentClient/defineAgentProfile from `@floegence/redevplugin-ui/agent-conversation`, bind objectKey/profile, open a conversation, call agent.mount. The host builds the official FlowerSurface; authors implement no chat transport.

The closed redeven.flower.client/1 catalog provides history, model/reasoning, pins, queue/edit/fork, Goal/compaction, files, input/approval, live state and computer interaction. Byte schemas match JSON Base64. Host export handles empty/binary files up to 16 MiB. Workspace reads require file_read; creation adds file_write/full_access and Git filesystem coordination. Favorites and model/reasoning/directory preferences belong to the binding; revision conflicts fail without replay. Creation freezes only binding defaults, never ordinary personal defaults.

Trusted parent dialogs own grants, connection/provider management, mandatory native approval and official computer settings. Their routes acquire generation leases after permission checks; load failures stay visible and cancellable. Never disclose host credentials/confirmation IDs. Computer actions resolve the owned conversation; reread access and exact target after confirmation.

## Isolation and lifetime

pluginflower owns bindings, immutable membership, drafts/outbox and lifecycle/cleanup receipts, never messages. Bind before visibility. Ordinary list/search/direct/history/events/files/computer/orphan paths exclude plugin roots/descendants; guessed IDs and other bindings grant no access.

Integration.Close owns observers/reconciliation independently of the canceled construction deadline. View close detaches observation without canceling work. Drafts/files survive fresh origins; flush before close and retain conflicting intent. Unknown sends retain original request identity for authoritative lookup, without replay/replacement creation. Scoped cursors reconnect with current-state reset, not a journal.

Retain uninstall seals history/clears grants; purge records cleanup before canonical deletion. Recovery exchanges both datasets once by verified plan hash. Unknown receipts seal exact binding IDs; original-plan successful commit/status reconciles regardless of audit order. Reinstall cannot resolve uncertainty. Resume cleanup before Floret activation; upstream stores stay opaque.

## Execution

Freeze/revalidate Source/profile/grants before provider work, effects and delayed disclosure. Expiry/revocation cancels exact run/turn plus descendants; new grants never revive old authority. Mandatory native approval remains under full_access; lost replies stay unknown and reviews are single-use.

Profiles declare methods/Skills and role-selected user Skills. MCP binds exact ID/slot/revision/schema and reviewed content scope, never display names. Native MCP uses released process/connectors with independent grants, minimal environment, revocation/cleanup and no global registry entry. Native credential refs require a configured host resolver; ordinary credential-bearing connections use the trusted MCP editor. No default native secret vault is claimed.

[MCP runtime](mcp-runtime.md) owns content/local OAuth and explicit unsupported capability flags. Background scheduling is separately authorized, never a retained browser session.

# Evidence

plugin_conversation_*/pluginflower tests cover authority, quotas, lifecycle and uncertain effects. Installed tests cover native methods, stdio/HTTP MCP, legacy contracts and recovery; browsers cover drafts, OAuth/computer management and exports. Opt-in TestInstalledPluginFlowerRealDeepSeek verifies unchanged source-profile hashes, public SDK/official bundle, mandatory approval, receipt loss and fresh-origin draft/files. Its parent is a fixture. `check_plugin_flower_product.mjs` separately installs the exported package into an isolated real binary and checks production approval, hidden history and restart persistence. [Full long-thread qualification](../operations/flower-long-thread-gate.md) remains mandatory and separate.
