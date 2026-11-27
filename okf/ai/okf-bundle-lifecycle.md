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
`build_assets.sh` calls `build_okf_bundle.sh`; `cmd/okf-bundle` deterministically generates bundle, manifest and checksum from explicit roots. Embed structured Summary, Contract, Boundaries and full Evidence; for [default/explicit reads](okf-search-tool.md#tool-workflow) use the tool contract. Evidence counts toward source, not contract/body length.

## Quality gates
Report mode flags layout, index, summaries, evidence, duplication, lifecycle and budget. Final integration checks source integrity, strict content quality, then generated bundle consistency. Strict rejects structural/integrity failures, overdue reviews and totals above the hard cap.

## Source budget
Count Unicode after CRLF→LF over authored Markdown including index/log, excluding dist. Report total, remaining and category usage. Above 900,000 warns; above 1,000,000 fails strict. At exactly 1,000,000 the validator accepts the count, but repository policy already requires a separate review and reduction to ≤900,000 before integration.

## Review and log lifecycle
Require `lifecycle` and `reviewed_at`: contract 180 days, active evidence 90, retained history 365 plus `retention_reason`. Invalid/overdue metadata warns in report, fails strict. Revalidate, consolidate or remove; expiry alone never deletes. After moving durable knowledge to its concept, retain only compact updates from the past 30 days in `log.md`.

## Index and retention
Index categories and concept links; derive summaries from `# Summary`. Prefer existing concepts. Keep decision-relevant history and counterevidence; Git retains obsolete detail.

# Boundaries

Author only Markdown source, never dist. Generated outputs verify it. No concept length exception waives structure, lifecycle or corpus limits.

# Evidence

- `redeven:scripts/build_assets.sh:53` - Source.
