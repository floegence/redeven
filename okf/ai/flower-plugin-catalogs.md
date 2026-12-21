---
type: Runtime Contract
title: Redi plugin catalog integration
tags: [ai, flower, plugins, discovery]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Redi accepts up to 16 explicitly configured directories (1 MiB total). Require unique plugin-style IDs ≤128 characters, single-line names of 1–128 Unicode characters and unique HTTPS URLs with host. Reject userinfo, queries, fragments, unknown fields and malformed config.

# Contract

## Optional runtime configuration
Restart with `REDEVEN_AGENT_AI_PLUGIN_CATALOGS` set to a JSON array of `{id,name,url}`. Unset, blank or `[]` disables it. Both hosts use authenticated Runtime routes. No renderer overrides, defaults, startup fetch, search or auto-enrollment.

Memory-only `configured:<id>` entries (`managed:true`) shadow matching URLs until removed. User APIs cannot delete them. Saved UUID/CAS records remain intact (separate limit 16).

## Directory document
`flower.agent_plugin_catalog.v1` (≤1 MiB) requires plugin-style `id` and 0–128 `plugins` with unique plugin-style IDs ≤128 and GitHub `source`. Normalize public repo, ref, commit and path (default `.`). Reject overflow, null, trailing JSON, unsupported schema and unknowns except ignored `display` additions. Render single-line plain text (name/author ≤128 Unicode characters, description ≤512). Version breaking changes.

## Browse and install boundary
Browse bounded public JSON. Retry `catalog_unreachable`. Distinguish invalid data. Prepare GitHub manually, pin revision and review components before digest/selection commit. Paths install separately. Catalog loss preserves bundles, installs, credentials and execution. See [Extensions](../ui/flower-extensions.md) and [Agent Plugins](flower-agent-plugins.md).

# Boundaries

No endorsements, hosting, crawling, publishing, rankings, topic discovery, auth onboarding, native `.redevplugin` market integration or custom author layout.

# Evidence

- `internal/ai/agentplugins/catalog_test.go`

- `internal/ai/agent_plugin_catalog_test.go`

- `internal/envapp/ui_src/src/ui/flower/FlowerExtensions.browser.test.tsx`
