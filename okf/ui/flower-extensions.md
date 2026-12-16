---
type: UI Contract
title: Flower extensions
tags: [ui, flower, skills, mcp, plugins]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Typed authenticated Flower adapters manage Skills, MCP and Plugins. Edit HTTP endpoints or local executables with one argument per line. Never prefill secrets. Omission preserves, empty object clears. Retain search, enabled filter, tools, checks and confirmed removal.

# Contract

## Navigation

Interactive Env App roots may call `extension_query`/`extension_change`. Every change requires call approval even at full access and current channel management rights. Exclude children, specialized work, plugin threads and restored identities lacking fresh entry authority. Verify visibility on next model request. Reserve credentials, OAuth and destructive removal for Settings.

`redeven flower ext query|change --origin ORIGIN --target RUNTIME_ID`: one stdin JSON action over authenticated global Env App route. Direct/Gateway/Cloud name persistent Local Environment ID; Cloud must match active binding/namespace. Optional private `--session-file` binds cookie to exact origin. HTTPS except explicit loopback, no redirects. Reject wrong target before dispatch. `flower.extensions.v1` receipt identifies target/action; check original operation after unknown result. Native `.redevplugin` installs belong to App Center.

Use host title when embedded, own title/Back standalone. Order tabs Plugins, Skills, MCP. Default to Plugins, honor explicit destinations and focus Settings search matches. Arrow/Home/End follow visual order. Mount each panel on first visit and retain drafts and filters. Lead with filters/actions, keep timestamps in details. Pair decorative 32px icons with names, preserving height. Exclude untrusted SVG and icon-only actions. [MCP configuration](../ai/mcp-runtime.md#configuration-and-identity) owns icon discovery/storage.

## Skills and MCP

Chat/CLI writes managed Environment user root, excluding shared `~/.agents`. Require whole-file digests for manual edits. Keep imported/system/plugin Skills immutable. Pin public GitHub directory/commit in bounded snapshots without Git fallback, ambient credentials or overwrite. Load metadata on usable connections. Fence stale refresh. Browsing never installs.

Group Skills by scope and MCP servers by transport. Show filtered counts and independent controls. Use two columns for multi-item groups on wide surfaces. Prefer supplied icons, then local artwork. Localize known system Skills by scope and name. Match the bundled CLI Skill by installation ID from the builtin listing. Preserve original instructions and identifiers in details and search. Presentation never changes model inputs.

Show MCP tool counts and search by server or tool name. Expand for connection details, last check and tool descriptions. Edit local arguments one per line. Advanced name/ID defaults to Automatic via Runtime. Existing ID is selectable read-only. Add creates, Save edits. Explain local execution once only. Preserve failed drafts. Reopen resets disclosure.

## Agent Plugins

Default to offline-capable Official when Runtime bundles packages. One admin action installs and enables only the approved bundled Skill via plugin manager. Show installation state and Manage. Readers can preview bundled content before installation. Localized examples for cli-agents 1.1.0 only copy text. They never execute a command or send a message. Match installed details to the installed version. Review updates with current enable choices. Omit Discover and remote requests without catalogs. Fetch only on Discover. Fence replies on switch/exit.

Separate accessible installed/discovery views, searches and source selection. Distinguish primary/local tabs. Use responsive cards across themes. Omit raw environment IDs, repeated headings and duplicate management. Use factual empty title/action without dashed frames. Hide empty installed search, retain discovery search while loading and offer Clear filters on misses. Prioritize description, enable state and components. Disclose hashes/configuration and decision consequences.

Retain cards/filters on refresh. Clear stale results when source/authority changes. Preparation never executes. Retry status on same operation. Close fences polls, permitting resume. Review before commit with explicit component/enable choices. Keep failed input. Named password fields replace/clear only. Confirm uninstall separately, retaining data by default. Owned Skills/MCP link to management. Invalidate catalogs without resetting tabs/filters or reopening dialogs. Separate reader/admin/process rights.

Manage sources separately with admin-only writes. Retain failed input. Protect Runtime-managed sources from removal. Last removal returns to installed. Show quiet Retry on unreachable catalogs, errors on invalid ones, preserving Official and installed. Community cards require preparation/review. [Catalogs](../ai/flower-plugin-catalogs.md) governs inert metadata and activation. [Agent Plugins](../ai/flower-agent-plugins.md) governs format, storage, updates and permissions.

# Boundaries

Nested editors/confirmations follow host presence and valid category/tab. Hidden portals retain drafts, invalid targets lose active editor. Visibility grants no mutation. [MCP runtime](../ai/mcp-runtime.md) owns persistence/wire/dependencies/execution authority.

# Evidence

- `internal/ai/extension_operations.go`, `internal/ai/extension_runtime_test.go`, `cmd/redeven/flower_ext.go`

- `internal/flower_ui/src/FlowerSurface.tsx`
- `internal/flower_ui/src/extensions/FlowerExtensionsSurface.tsx`
- `internal/envapp/ui_src/src/ui/flower/FlowerExtensions.browser.test.tsx`
