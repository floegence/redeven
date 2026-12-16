---
type: Architecture Contract
title: Flower conversations embedded in user plugins
tags: [flower, plugins, capabilities, isolation]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Published `agent.conversation` embeds official Flower or drives custom/headless UI. Redeven owns business bindings; ReDevPlugin owns SDK, Source, permissions and resources; Floret owns history and execution. Saved and temporary sessions share authorization but have different retention.

# Contract

## Development bindings and reply identity

Scope published SDK development resources and stable CRUD/send IDs to each draft binding. Require trusted selection for ordinary chats. Installation inherits neither history nor grants.

`client.read` → `conversation.reply` resolves saved/temporary sends by conversation and request ID. Only completion yields ordered final text. Failures expose at most scoped `failure_code`. Pages never execute and previews may be partial. Floret distinguishes queued, admitted, removed (cancelled) and redirected (interrupted, legacy failure) inputs. Later turns cannot satisfy removed/redirected requests.

## Public integration

[Author recipes](../../internal/redevpluginintegration/authorreference/flower.md) cover SDK imports, method selection, lifetimes, model controls and send recovery without a checkout. `section:"sdk"` returns published SDK and `next_section` declarations, grants and confirmation. Register 1.4 and exact earlier pins.

`createAgentClient(bridge, { capabilityBinding }).openAgent(id)` from `@floegence/redevplugin-ui/agent-conversation` reads verified `agents.json` without execution. Revision-check `bindAgent`. One authorized handle serves mounted/headless selection, history/watch/body, attachments and send/findSend/result/cancel. Persist request ID before send. Recover via `findSend`. Watch/history use `tool_status`, stable ID/order and empty preview. Restart cursor conflicts from page one. Reauthorize unavailable conversations. Neither justifies resend.

Adopt explicit key/profile only after exact-instance check under write lock. Preserve history/preferences, never version grants. Reject persona changes at a key. Saved is default. `{key,lifetime:"temporary"}` is window-scoped. Its forks retain their agent after source closure.

Trusted picker controls search, paging and selection. Close returns `null`. Consume confirmed preparation once. Bind read/continue to fingerprint, installation, binding, namespace and ordinary root. Reselect after revoke. Scope before paging/search, local window first. Recheck pages and delayed returns. Library read covers existing/future ordinary chats only, excluding sends, creation, management, original bytes and private tool/provider data.

Temporary sessions bind live surface/installation/Agent, in-memory stores, disposable workspace and bounded update reads. Detach/stop retains them. Close/retirement releases only that ID without undoing effects. No cross-window adoption or platform subscription. Text-only `temporary.reply` (`agent.conversation.client.execute`) may include view-held exchanges. Close request-local `storage.Memory()` before return. No durable thread, scratch, history, tools or replay. [Host limits](../../internal/redevpluginintegration/author_capabilities.go)

Keep `redeven.flower.client/1` closed. JSON Base64 export accepts empty/binary ≤16 MiB. Workspace reads need `file_read`, creates `file_write`/`full_access` and Git coordination. Trusted parent owns providers, grants, approvals and computer settings. Authorize before lease, recheck after confirmation and hide credentials/confirmation IDs.

## Isolation and lifetime

Custom UI has one role picker. Embed selects models in composer and tools/access in settings. Freeze defaults on creation. Revision-check `preferences.patch` against `binding.describe`. Empty clears override to `binding.describe.default_model_id`, omission preserves. Per-send choices leave defaults intact. Existing-chat `agent.reviewConfiguration` requires its identity. Distinguish saved, explicit dismissal before save and owner/save failure. Neither confirmation expiry nor RPC timeout rules out a write.

`pluginflower` owns immutable membership, drafts/outbox and lifecycle receipts, not messages. Bind before visibility. Exclude its whole tree from ordinary inventory, direct reads, events, files, computer and orphan handling. Scope root list/cursor before paging and live baseline/updates by authenticated endpoint/namespace, then installation. Record ownership root on create/adoption; children inherit within that domain. Check thread binding/deletion record and, when needed, recorded root's current binding. Lookup remains bounded through nesting and deletion.

Each `authoring.Environment` registers its capability/view with its own Host, grants and session/instance checks. Route native/approval/MCP only to current preview. Rebuild registration with Host; no preview automation. Bind receipts to instance and audit ID. Draft deletion requires owner RWX and preview-only `DeleteData` before workspace removal; uninstall requires admin. Resume from actual audit, never reinstall to clean.

`Integration.Close` owns observation/reconciliation past construction deadline. Flush drafts/files before close; preserve cross-origin conflict. Unknown send looks up exact request; scoped reconnect resets state, not journal. Retain uninstall seals history and clears grants; purge records before canonical deletion. Exchange both datasets once per verified recovery plan hash. Unknown seals binding IDs until exact plan status/commit, regardless of event order. Resume cleanup before Floret activation; stores stay opaque.

## Execution

Freeze and recheck Source/profile/grants before model, effect and delayed disclosure. Revoke/expiry cancels exact turn/run and descendants, never another client's turn. Renewal cannot revive. Mandatory native approval survives `full_access`; use one-use review and preserve unknown outcomes. Profiles declare methods/skills and role-selected user skills. Bind MCP ID/slot/revision/schema/content scope. Native uses released processes, independent grants, minimal env and host credential resolver, not global registry/default vault. Ordinary credentials/OAuth use [MCP management](mcp-runtime.md). Scheduling requires separate authorization without retained browser session.

# Boundaries

Preview and installation never share authority. A role or lifetime grants no ordinary history. Shared turns use the native persona and initiating plugin's current grants, not native tool approvals. No grant opens another installation's private conversation.

# Evidence

`REDEVEN_PLUGIN_UNIFIED_FLOWER_BROWSER=1` runs `TestInstalledUnifiedFlowerConsumers` with published SDK and deterministic provider. Compare displayed/native history, recover original send and verify private business result. `TestInstalledPluginFlowerLibraryHonorsActualGrantsAndTrustedPick` covers installed selection/library grants.

[Preview tests](../../internal/redevpluginintegration/author_flower_test.go) cover isolation, revocation, reopen and delete. `REDEVEN_AUTHOR_FLOWER_BROWSER=1` runs `TestAuthorFlowerBrowser` with published Host/SDK, deterministic provider and isolated state. Check zero grants, exact-instance review, dismissal across timeout, save, native approval/execution, reload and 390 px layout. Report to `REDEVEN_AUTHOR_FLOWER_REPORT_DIR`.

`plugin_conversation_*` and `pluginflower` cover authority, MCP, legacy and uncertain effects. `TestInstalledPluginFlowerRealDeepSeek` checks fixture parent, profile hashes, SDK, approval, lost receipt and fresh-origin drafts. `check_plugin_flower_product.mjs` checks installed approval, hidden history and restart. [Long-thread qualification](../operations/flower-long-thread-gate.md) runs separately.
