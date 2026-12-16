---
type: Runtime Contract
title: Flower plugin catalog integration
tags: [ai, flower, plugins, discovery]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Flower accepts up to 16 explicitly configured directories (1 MiB total). Require unique plugin-style IDs ≤128 characters, nonempty single-line names ≤128 Unicode characters and unique HTTPS URLs with host. Reject userinfo, queries, fragments, unknown fields and malformed configuration.

# Contract

## Optional runtime configuration
Set `REDEVEN_AGENT_AI_PLUGIN_CATALOGS` to a Runtime JSON array of `{id,name,url}` and restart. Unset, blank or `[]` disables configured sources. Both hosts use authenticated Runtime routes. No renderer overrides, defaults, startup fetch, search or automatic enrollment.

Memory-only `configured:<id>` sources have `managed:true`. They shadow duplicate URLs without changing user UUID/CAS records (separate limit 16). Removal reveals saved sources. User APIs cannot remove managed entries.

## Directory document
`flower.agent_plugin_catalog.v1` requires plugin-style `id` and `plugins` array (0–128 entries, document ≤1 MiB). Require unique plugin-style entry IDs ≤128 and GitHub `source`. Normalize public repository, ref, commit and path (default `.`). Reject overflow, null, trailing JSON, unsupported schema and unknown fields except discarded additions to optional `display`. Render single-line plain text only (name/author ≤128 Unicode characters, description ≤512). Version breaking changes.

## Browse and install boundary
Browse bounded public JSON only. Show Retry on `catalog_unreachable` and report invalid data separately. Install via manual GitHub preparation, pinning revision and reviewing actual components before digest/selection commit. Distinct paths install independently. Gallery bundles and installed state, credentials and execution survive catalog loss. See [Extensions](../ui/flower-extensions.md) and [Agent Plugins](flower-agent-plugins.md).

# Boundaries

No endorsements, hosting, crawling, publishing, rankings, topic discovery, auth onboarding, native `.redevplugin` market integration or custom author layout.

# Evidence

- `internal/ai/agentplugins/catalog_test.go`

- `internal/ai/agent_plugin_catalog_test.go`

- `internal/envapp/ui_src/src/ui/flower/FlowerExtensions.browser.test.tsx` covers default absence, configured browsing, failure/retry, source management, actual preview metadata, responsive layouts and retained state.
