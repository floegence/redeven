---
type: Runtime Contract
title: Redi Agent Plugins
tags: [ai, flower, plugins, skills, mcp, permissions]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Redi admits Environment-scoped Agent Plugins 1.0.0 Skills and MCP separately from native `.redevplugin`. Validate root `plugin.json` locally against https://agent-plugins.org/schemas/1.0.0/plugin.schema.json. Diagnose unknown top-level fields. Ignore foreign namespaces.

# Contract

## Format/ownership
Redeven owns distribution, admission, state, credentials and UI. Floret handles dispatch, approval, effects, history and recovery.

Read immediate `skills/<name>/SKILL.md` and `mcp.json`. Isolate bad entries. Malformed config disables MCP. Use official MCP Go SDK for stdio/Streamable HTTP. Flag and skip SSE. Ignore hooks, commands, postinstall and private formats.

Use stdio executable token or `./` package path without shell syntax. Expand snapshot `PLUGIN_ROOT` and persistent `PLUGIN_DATA` once in args/env/cwd. Contain cwd, exclude ambient secrets. Generated auth/protocol overrides literal HTTP headers. Reject redirects.

## Distribution
Admins snapshot local directories or select public GitHub repo/ref/path directly or via opt-in HTTPS `flower.agent_plugin_catalog.v1` [catalogs](flower-plugin-catalogs.md). Pin commits before bounded download.

Only `floegence/agent-plugins`, `plugins/cli-agents` at `5a21834d97aac585b79fd6991a4d56a7987ac594` uses `builtin`. Runtime embeds manifest and `skills/cli-agents/SKILL.md` (1.1.1, independent command tools) for offline listing/install/update without MCP/catalogs. Upgrade exact built-in 1.0.0 and 1.1.0 snapshots once on open. Verify both digests, keep installation identity, component choices and data, and expire obsolete staged reviews. Leave external sources alone.

Require public DNS, ASCII HTTPS and valid ports. Reject unsafe redirects, archive links/duplicates and Windows drive/stream paths. Materialize contained local symlinks only. Pin `os.Root` writes. Before extraction enforce 4,096 entries, 32 separators, 16 MiB/file, 128 MiB/package or archive and 1 MiB/manifest or catalog.

## Review/state/recovery
Prepare without execution (≤4 workers, two minutes each). Review sources/components before manual installation (disabled) or update. Official admin install enables the sole Skill. Updates clear discovery and changed MCP credentials. GitHub checks default on every six hours at most. Require explicit apply before preparation.

`<stateDir>/ai/agent-plugins/registry.sqlite` (`flower_agent_plugins`) checks installation, component and discovery revisions. Verify payloads across 1→2 (MCP output schemas) and 2→3 (bundled sources). Read-only preflight rejects unknown, future or drifted stores before unsupported decoding.

SHA-256 covers paths, executable bits and bytes in `packages/`. Key stages by operation UUID and data by installation UUID. Bind namespace/endpoint/user, request ID, reviewed digest and selection. Reject changed replay. Ready survives disconnect for 30 minutes. Restart fails interrupted preparation. Drain/cancel on shutdown. Reclaim unreferenced packages/stages only. Exclude extensions, config, data and credentials from conversation backup.

SecretsStore 6 retains schema 5 immutable write-only refs. Hide secrets in listings/audits. Replace or clear (`{}`) invalidates discovery. Omission preserves. Uninstall keeps data unless permanent delete verifies UUID and pinned root. Root stat/read/link operations and reject escapes.

## Projection/authority
Chat/CLI `prepare` stages explicit sources. `status` reads receipts. `commit` binds digest/component keys. `list` supplies scoped `catalog_fetch` IDs. `plugin_set_enabled` checks installation revision in place. Agents cannot change credentials or trusted sources. See [admission](../ui/flower-extensions.md).

Use existing managers. Bind Skills by plugin, installation UUID and name, MCP by installation, digest, component, revision, credentials and schema. Reject standalone namespaced writes. Readers inspect. Authenticated admins manage. Stdio requires write and execute.

Reauthorize, lease and verify digest per read/call. Updates/uninstall honor leases. Disable blocks dispatch immediately. Recheck MCP config after connect and before dispatch. Never replay unknown or in-flight effects. Discovery respects chat permissions.

# Boundaries

Commands run as Runtime user. Exclude private GitHub auth, OAuth onboarding and external publication.

# Evidence

- `internal/ai/agentplugins/` (`official_test.go`, `store_test.go`) and `internal/ai/agent_plugin_integration_test.go`
- Manifest SHA-256 `fddc8555ba0722f153129f614cb6a3254cc706dc4a8254382ed320692dd886b8`
- Skill SHA-256 `771eabad9c6659d07c6ee7d18013c22dda12b4cef9731fe4e4ee6582623683a3`
- `https://agent-plugins.org/specification`, 1.0.0 reviewed Oct 28, 2026.
