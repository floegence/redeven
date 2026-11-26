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

`build_assets.sh` calls `build_okf_bundle.sh`; `cmd/okf-bundle` deterministically generates bundle, manifest and checksum from explicit roots. Embed Summary, Contract, Boundaries and full Evidence as structured sections. Default open returns Summary; explicit Evidence open returns bounded narrative and references. Evidence counts toward authored source, not contract/body length. Never author in `dist/`.

## Quality gates
Report mode exposes layout, indexing, summary, evidence, duplication, lifecycle and budget issues without blocking cleanup. Strict mode fails structural and source-integrity violations, overdue reviews, and source totals above the hard cap. Final integration runs strict content quality after source integrity and before verifying the generated bundle.

## Source budget

Count Unicode characters after CRLF-to-LF normalization across authored Markdown including index/log, excluding dist. Report total, remaining and per-category usage. Above 900,000 warns; above 1,000,000 fails strict. At or above the hard limit the repository requires review and reduction to ≤900,000 before integration, even though the validator accepts equality. Per-concept exceptions never waive the corpus limit.

## Review and log lifecycle

Declare `lifecycle` and `reviewed_at`: contract 180 days, active evidence 90, retained history 365 with `retention_reason`. Invalid/overdue metadata warns in report and fails strict. Revalidate, consolidate or remove expired content; expiry never automatically deletes it. Keep only compact last-30-day updates in `log.md` once durable knowledge reaches its concept.

## Index and retention
Keep categories and concept links in the index; the parser derives each retrieval summary from the concept's `# Summary`. Prefer an existing concept, preserve only decision-relevant historical conclusions and counterevidence, and remove obsolete detail from the current tree so Git history remains the recovery path.

# Boundaries

Markdown concepts are the sole maintained knowledge source. Generated outputs verify that source; a per-concept length exception cannot waive structure, lifecycle or corpus checks.

# Evidence

- `redeven:scripts/build_assets.sh:53` - Source.
