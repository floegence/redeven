---
type: OKF Lifecycle
title: OKF bundle lifecycle
tags: [okf, provenance, release]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Redeven builds its embedded OKF bundle from curated source files under the top-level `okf/` authoring root, verifies deterministic dist outputs under `okf/dist/`, and embeds the resulting bundle into the binary used by Runtime and AI features for local retrieval.

# Contract

## Mechanism
`build_assets.sh` invokes `build_okf_bundle.sh`. `cmd/okf-bundle` emits deterministic bundle, manifest and checksum from explicit roots. Embed Summary, Contract, Boundaries and full Evidence per [read rules](okf-search-tool.md#tool-workflow). Evidence counts toward source only.

## Quality gates
Report layout, index, summaries, evidence, duplicates, lifecycle and budget. Final integration requires source integrity, strict quality and bundle verification in order.

## Source budget
Count Unicode after CRLF→LF across Markdown including index/log, excluding dist. Report totals, remaining and categories. Warn above 900,000. Strict fails above 1,000,000. At or above 1,000,000 require separate review and reduction to ≤900,000 before integration.

## Review and log lifecycle
Invalid/overdue `lifecycle` or `reviewed_at` warns in reports and fails strict. Review contracts every 180 days, active evidence 90, retained history 365 with `retention_reason`. Revalidate, consolidate or remove deliberately. Move durable facts into concepts. Limit `log.md` to compact 30-day updates.

## Index and retention
Index categories and concepts. Derive summaries from `# Summary`. Consolidate decisions and counterevidence in existing concepts. Leave obsolete detail to Git.

# Boundaries

Author Markdown only. Length exceptions preserve structure, lifecycle and corpus limits.

# Evidence

- `redeven:scripts/build_assets.sh:53` - Source.
