---
type: Runtime Contract
title: Flower Agent Plugins
tags: [ai, flower, plugins, skills, mcp, permissions]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Flower loads environment-scoped Agent Plugins1.0.0 Skills/MCP, separate from native .redevplugin SDK/packages/market. Root plugin.json uses https://agent-plugins.org/schemas/1.0.0/plugin.schema.json, validated locally; diagnose unknown top-level fields,ignore foreign namespaces.

# Contract

## Format/ownership
Redeven owns distribution/admission/state/credentials/UI; Floret dispatch/approval/effects/history/recovery; official MCP Go SDK wire/sessions. No copied dependencies or second lifecycle.

Immediate skills/<name>/SKILL.md children define Skills; mcp.json uses canonical matching schema. Isolate invalid entries; malformed MCP disables component type. stdio/Streamable HTTP supported; legacy SSE diagnosed/skipped. No hooks/commands/postinstall/private format interpretation.

stdio executable token or ./ package path,never shell expression. Expand PLUGIN_ROOT snapshot/PLUGIN_DATA persistent path once in args/env/cwd; keep cwd contained,no ambient secrets. HTTP headers literal,generated auth/protocol wins,no redirects.

## Distribution
Admins select readable local dirs,public GitHub repo/ref/path or explicit HTTPS catalogs. Freeze refs to commit receipts before bounded download; local dirs snapshot. Product catalog schema flower.agent_plugin_catalog.v1 has id/plugins{id,source{type:github,repository,ref,path}},outside Agent Plugins standard.

The runtime bundles the official `cli-agents` Skill from `floegence/agent-plugins` commit `90528e8c87e162b7c8dac11df35e9d9c9f83014c`. Its manifest and `skills/cli-agents/SKILL.md` are embedded in the Redeven binary and verified against their recorded SHA-256 values in `internal/ai/agentplugins/official_test.go`. The official gallery reads these local bytes. An administrator can install the single Skill in one action, which stores and enables it through the existing manager. Listing, installation and updates use no network. A newer bundled version becomes available with a runtime release. No MCP component or external catalog is involved.

The product `builtin` source is restricted to this repository and package path. Persisted full commit IDs keep earlier embedded installations readable, while prepare normalizes them to the snapshot shipped by the current runtime.

Catalog only recommends GitHub; no local install/enable/credentials/execution/default market/address/auto-search. [Catalogs](flower-plugin-catalogs.md) owns opt-in metadata. ASCII HTTPS/valid ports only; reject private DNS targets,unsafe redirects,archive links/duplicates,Windows drive/stream paths. Count entries before extraction,max32 separators,pinned os.Root writes. Materialize contained local symlinks,reject escapes. Limits4096 entries,16MiB/file,128MiB package/archive,1MiB manifest/catalog.

## Review/state/recovery
Preparation runs up to four workers for two minutes each and executes no commands. Manual installs default to disabled and require source and component review. The official Skill action explicitly installs and enables its single component. Updates require review. A changed MCP configuration clears its credentials. Every update clears discovery.

Under `<stateDir>/ai/agent-plugins/`, `registry.sqlite` owns installations, components and discovery with revision checks on writes. The database kind is `flower_agent_plugins`. Schema 1 → 2 adds MCP output schemas and 2 → 3 admits bundled sources. Both steps verify the previous format and preserve the payload. Older binaries reject schema 3 before decoding it. Future, unknown and drifted stores fail read-only preflight without mutation.

Packages under `packages/` use a SHA-256 digest over paths, executable bits and bytes. Staging directories use operation UUIDs. Retained data uses installation UUIDs.

Scope by namespace/endpoint/user; request ID+reviewed digest binds commit,changed-selection replay fails. Ready expires30min but resumes across disconnect; restart fails interrupted prep. Shutdown drains/cancels; cleanup only unreferenced packages/stages,never retained data. Conversation backup/restore omits extensions/config/data/credentials and creates no second manager.

SecretsStore schema 6 preserves immutable write-only references introduced in schema 5. Secret values stay out of listings and audits. Replace/clear invalidates discovery; empty object clears,omission preserves. Uninstall retains data unless explicit permanent delete validates UUID/pinned root; reject escaping replacement. Snapshot stat/read/link uses rooted handles.

Explicit GitHub auto-check preference defaults enabled,<=once/6h,availability only. Apply repeats preparation/review; checks never download/apply/enable/execute.

## Projection/authority
Chat/CLI `prepare` stages an explicit source, `status` reads its owner-bound receipt and `commit` binds the digest and selected component keys. `list` exposes configured catalog IDs; `catalog_fetch` may contact only the selected configured source. `plugin_set_enabled` uses installation revision without replacing the package. No agent-facing credential or trust-source mutation. [Extension entry points](../ui/flower-extensions.md) owns carrier/admission rules.

Use existing Skills/MCP managers,not copies. Skills bind plugin name/install UUID/name; MCP install/digest/component/revision/credential/schema. Reject namespaced standalone writes. Readers inspect; authenticated admins manage; stdio additionally write+execute.

Every skill read/MCP call resolves authority and leases resource. Digest mismatch rejects; update/uninstall cannot retire leased install,disable blocks new dispatch immediately. Recheck MCP config after connect/before dispatch. Floret owns in-flight/unknown-effect semantics,no replay. Explicit checks discover tools without bypassing conversation permissions.

# Boundaries

Snapshots/containment are not OS sandbox: enabled commands run as Runtime user. Native signed packages/markets unchanged. Private GitHub auth,OAuth onboarding,legacy SSE/external marketplace publishing excluded.

# Evidence

- `internal/ai/agentplugins/`
- `internal/ai/agentplugins/official_test.go` verifies the bundled hashes, offline updates and recovery. `internal/ai/agentplugins/store_test.go` verifies that upgrades from schemas 1 and 2 preserve installations.
- Manifest SHA-256 `187750040e27fe69303761ea06848d7db9f6c65f70cbc1e3234d0b8f22d38aad`
- Skill SHA-256 `770db46d6cdec0343c98daa707e1cc29e578266bb743746f6783c364be77c06b`.
- `internal/ai/agent_plugin_integration_test.go`
- `https://agent-plugins.org/specification`,canonical1.0.0 schemas reviewed October28,2026.
