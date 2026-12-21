---
type: OKF Lifecycle
title: OKF bundle lifecycle
tags: [okf, provenance, release]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Redeven builds a deterministic bundle, manifest and checksum from curated Markdown under `okf/`. Verify these generated artifacts in `okf/dist/` before embedding the bundle for local Runtime and AI retrieval. Source budgets include the index and log but exclude generated files.

# Contract

## Mechanism
`build_assets.sh` calls `build_okf_bundle.sh`. `cmd/okf-bundle` embeds all four sections from explicit roots per [read rules](okf-search-tool.md#tool-workflow). Evidence counts toward source only.

## Quality gates
Check layout, index, summaries, evidence, duplicates, lifecycle and budget. Integrate after source integrity, strict quality then bundle verification.

## Source budget
Count Unicode after CRLF→LF. Report total, remainder and categories. Warn above 900,000. Strict fails above 1,000,000. At ≥1,000,000 require independent review and reduction to ≤900,000 before integration.

## Review and log lifecycle
Invalid/expired `lifecycle` or `reviewed_at` warns and fails strict. Review contracts every 180 days, active evidence 90 and retained history 365 with `retention_reason`. Revalidate, merge or remove. Keep durable facts in concepts, `log.md` to 30 days.

## Index and retention
Index categories and concepts by `# Summary`. Retain decisions and counterevidence. Leave obsolete detail to Git.

# Boundaries

Author Markdown only. Length exceptions preserve structure, lifecycle and corpus limits.

# Evidence

- `redeven:scripts/build_assets.sh:53` - Source.
