---
type: Runtime Contract
title: Flower Agent Plugins
tags: [ai, flower, plugins, skills, mcp, permissions]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Flower loads Environment-scoped Agent Plugins 1.0.0 Skills and MCP separately from native `.redevplugin` packages. Validate root `plugin.json` locally against https://agent-plugins.org/schemas/1.0.0/plugin.schema.json. Diagnose unknown top-level fields and ignore foreign namespaces.

# Contract

## Format/ownership
Redeven manages distribution, admission, state, credentials and UI. Floret owns dispatch, approval, effects, history and recovery. Use official MCP Go SDK sessions.

Read immediate `skills/<name>/SKILL.md` and canonical `mcp.json`. Isolate bad entries. Malformed MCP disables that component type. Support stdio and Streamable HTTP. Diagnose and skip legacy SSE. Ignore hooks, commands, postinstall and private formats.

Use a stdio executable token or `./` package path without shell syntax. Expand snapshot `PLUGIN_ROOT` and persistent `PLUGIN_DATA` once in args/env/cwd. Contain cwd and exclude ambient secrets. HTTP headers are literal. Generated auth/protocol wins. Reject redirects.

## Distribution
Admins snapshot readable local directories or select public GitHub repo/ref/path directly or via opt-in HTTPS `flower.agent_plugin_catalog.v1` [catalogs](flower-plugin-catalogs.md). Pin refs in commit receipts before bounded download.

The official gallery uses `builtin` only for `floegence/agent-plugins`, `plugins/cli-agents` at `5ac2d6fde9beeac5bdc705bda9bda7646b300ce4`. The 1.1.0 Skill adds OpenCode through the existing terminal. Runtime releases embed the manifest and `skills/cli-agents/SKILL.md`. List, install and update offline without MCP or catalogs. Read prior full commit IDs but normalize preparation to the shipped snapshot.

Require public DNS and ASCII HTTPS with valid ports. Reject unsafe redirects, archive links/duplicates and Windows drive/stream paths. Materialize only contained local symlinks. Pin `os.Root` writes. Count before extraction. Allow 4,096 entries, 32 separators, 16 MiB/file, 128 MiB/package or archive and 1 MiB/manifest or catalog.

## Review/state/recovery
Prepare with ≤4 workers, two minutes each, without executing commands. Review sources/components before manual install (disabled by default) and updates. The official admin action installs and enables its sole Skill. Updates clear discovery and changed MCP configs lose credentials.

`<stateDir>/ai/agent-plugins/registry.sqlite` (`flower_agent_plugins`) revision-checks installation, component and discovery writes. Verify and preserve payloads across 1→2 (MCP output schemas) and 2→3 (bundled sources). Read-only preflight rejects future, unknown or drifted stores before decoding unsupported versions.

Hash paths, executable bits and bytes with SHA-256 under `packages/`. Key stages by operation UUID and retained data by installation UUID. Bind namespace/endpoint/user, request ID, reviewed digest and selection. Reject changed replay. Ready survives disconnect for 30 minutes. Restart fails interrupted preparation. Drain/cancel on shutdown and reclaim only unreferenced packages/stages. Conversation backup excludes extensions, config, data and credentials.

SecretsStore 6 retains schema 5 immutable write-only refs. Hide values in listings/audits. Replacement or clear invalidates discovery. `{}` clears and omission preserves. Uninstall retains data unless explicit permanent delete verifies UUID and pinned root. Use rooted stat/read/link and reject escaping replacements.

GitHub availability checks default on, at most once per six hours. Only explicit apply prepares packages for review.

## Projection/authority
Chat/CLI `prepare` stages explicit sources. `status` reads owner receipts and `commit` binds digest/component keys. `list` gives configured IDs for scoped `catalog_fetch`. `plugin_set_enabled` checks installation revision in place. Agents cannot change credentials or trusted sources. [Extension entry points](../ui/flower-extensions.md) defines admission.

Use existing Skills/MCP managers. Bind Skills by plugin, installation UUID and name. Bind MCP by installation, digest, component, revision, credentials and schema. Reject namespaced standalone writes. Readers inspect. Authenticated admins manage. Stdio also requires write and execute.

Reauthorize and lease each read/call. Reject digest mismatch. Updates and uninstall respect leases. Disable blocks new dispatch immediately. Recheck MCP config after connect and before dispatch. Floret handles in-flight/unknown effects without replay. Discovery cannot bypass chat permissions.

# Boundaries

Enabled commands run as the Runtime user. Exclude private GitHub auth, OAuth onboarding, legacy SSE and external publication.

# Evidence

- `internal/ai/agentplugins/`
- `internal/ai/agentplugins/official_test.go` checks hashes, offline updates and recovery. `internal/ai/agentplugins/store_test.go` checks upgrades from 1 and 2.
- Manifest SHA-256 `d7ee9d6add619063fc8ef2fb960551fe5d5e1faa548a2e888abf6a70b6ca3c9c`
- Skill SHA-256 `0cfb4ba961ed433b33ca8dcd86b19e904f0f47a318c42545480e94791c634bc9`.
- `internal/ai/agent_plugin_integration_test.go`
- `https://agent-plugins.org/specification`, 1.0.0 schemas reviewed October 28, 2026.
