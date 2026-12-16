---
type: UI Contract
title: Flower extensions
tags: [ui, flower, skills, mcp, plugins]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Shared Flower retains Skills/MCP/Plugins management through typed authenticated carrier adapters. MCP edits HTTP endpoints or local executable/one-argument-per-line. Never prefill secrets: omission preserves, explicit empty object clears. Retain search/enabled filter/tools/checks/confirmed removal.

# Contract

## Navigation

Interactive Env App roots may use `extension_query`/`extension_change`. Each change needs call approval, even with full access, plus current channel management authority. Exclude children, specialized work, embedded plugin threads and restored identities without fresh entry authority. Verify the next model request before claiming visibility. Credentials/OAuth/destructive removal stay in Settings.

`redeven flower ext query|change --origin ORIGIN --target RUNTIME_ID`: one stdin JSON action over authenticated global Env App route. Direct/Gateway/Cloud name persistent Local Environment ID; Cloud must match active binding/namespace. Optional private `--session-file` binds cookie to exact origin. HTTPS except explicit loopback, no redirects. Reject wrong target before dispatch. `flower.extensions.v1` receipt identifies target/action; check original operation after unknown result. Native `.redevplugin` installs belong to App Center.

Use the host title when embedded. Standalone mode owns its title and back action. Icon tabs support Arrow/Home/End and direct navigation from Settings search. Start panels with filters/actions. Timestamps in details. Decorative 32px icons retain name/height, no untrusted SVG or icon-only actions. [MCP configuration](../ai/mcp-runtime.md#configuration-and-identity) owns icon discovery/storage.

## Skills and MCP

Chat/CLI writes managed Environment user root, not shared `~/.agents`. Manual edits require whole-file digest. No in-place edits to imported/system/plugin Skills. Public GitHub import binds exact directory/commit via bounded snapshot, without Git fallback, ambient credentials or overwrite. Load metadata for usable connections. Fence reads/mutations against stale refresh; browsing never installs bundled files.

Show type and endpoint or executable/arguments. Advanced optional name/ID defaults to Automatic; Runtime allocates, existing ID selectable/read-only. Add creates; Save edits. Explain enabled local execution once; no remote intro. Failed save retains draft; reopen resets disclosure.

## Agent Plugins

Without configured catalogs, omit Discover and remote catalog requests. If the runtime includes official packages, show an Official tab by default using the locally bundled package list, including while the external network is unavailable. An administrator installs a bundled official Skill in one action. The card then shows the installation state and a Manage action. Keep installed management and catalog discovery as distinct accessible views, with responsive cards, separate searches and selected source. Load catalogs only on Discover. Switching or leaving fences late replies. Distinguish primary and local tabs. No raw environment IDs or repeated headings. Empty states use a factual title and action, not marketing or dashed frames. Show installed search only with entries; discovery search persists through loading. A miss offers Clear filters. One detail prioritizes description, enable state and components. Disclose hashes and configuration. Gallery does not duplicate management. Show consequences at decision. Readable in both themes and narrow widths.

Retry a failed preparation status read against the same operation. Preserve filters and cards during refresh, then clear stale results when source or authority changes. Prepare executes nothing. Separate review/commit, explicit component/enable choice. Close fences late preview polls; operation remains resumable. Preserve failed input. Named password fields support replace/clear, never return secrets. Confirm uninstall separately; retain data by default. Owned Skills/MCP link back to plugin management. Changes invalidate mounted catalogs without resetting tabs/filters or reopening dismissed dialogs. Reader/admin/process permissions independent.

Manage sources separately with administrator-only mutations. Keep failed input and prevent removal of Runtime-managed sources. After removing the last catalog, return to installed management. An unreachable catalog shows a quiet status and Retry. An invalid catalog still shows an error. Neither state replaces the official gallery or installed plugins. Catalog metadata is inert. Community catalog cards use the existing preparation and review flow. The official gallery uses bytes bundled with the runtime and installs only the approved Skill through the existing plugin manager. [Catalogs](../ai/flower-plugin-catalogs.md) owns schema and activation. [Agent Plugins](../ai/flower-agent-plugins.md) owns format, storage, updates and permissions.

# Boundaries

Nested editors/confirmations follow host presence and valid category/tab. Hidden portals retain drafts, invalid targets lose active editor. Visibility grants no mutation. [MCP runtime](../ai/mcp-runtime.md) owns persistence/wire/dependencies/execution authority.

# Evidence

- `internal/ai/extension_operations.go`, `internal/ai/extension_runtime_test.go`, `cmd/redeven/flower_ext.go`

- `internal/flower_ui/src/FlowerSurface.tsx`
- `internal/flower_ui/src/extensions/FlowerExtensionsSurface.tsx`
