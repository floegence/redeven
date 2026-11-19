---
type: Protocol Contract
title: Computer semantic snapshots
tags: [ai, computer-use, accessibility, protocol]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

ComputerUseRuntime normalizes browser, macOS AX and Linux AT-SPI facts into bounded schema v2. Browser role resolution scans the complete authorized AX scope independently of the bounded model observation. A unique control after node 1000 remains resolvable; a duplicate beyond the presentation boundary remains ambiguous.

# Contract

## Snapshot and node identity
Observations include `semantic_schema_version: 2`, `document_id`, `roots`, `nodes`, `truncated`, optional `focus_ref`, `total` and `execution_mode`.

References still require document revision and fresh DOM/AX identity validation.

`children_truncated` marks omitted descendants, including byte pruning, not emptiness or virtualization. Use `root_ref` for row/table subtrees and check truncation before claiming completeness. Single-node reads share adapter bounds; `child_refs` links only returned nodes. Native child-list failure stops observation, never becomes an empty array.

Name, description and string value have a 2,000 Unicode code-point budget.
name_truncated, description_truncated and value_truncated are true only when
the adapter omitted part of that field; snapshot truncated continues to describe
omitted nodes. Runtime validates these flags and preserves them in compact,
detailed and single-node output; model-facing selection, snapshot and node use canonical role while preserving platform_role. A detailed read does not remove field limits.
Browser query items also carry name_truncated when needed.

Selectors use full names on every adapter. References compare full-name SHA-256, never displayed prefixes; changed names cannot rebind tokens. Collection cursors digest every match, including other pages. Keep one table/cursor owner. Failed/malformed DOM/AX identity reads preserve token and sanitized method/code, reject input before dispatch and require explicit fresh validation. Only confirmed changes invalidate tokens.

Both directions of every parent/child edge must agree. An observation describes the bounded returned tree, not an exhaustive view of every application node.

Browser `document_id` is page-wide; source nodes/query items expose actual `frame_id` and `frame_document_id`, once at the root for tables. Unrelated iframe replacement may advance the page revision without changing main-frame refs. Existing frame/document records validate refs. Text trees inherit frame IDs unless `frame_document_absent` clears document inheritance.

## Roles, states and relationships
One Runtime alias inventory owns normalization and canonical selector expansion.
Standard landmarks including navigation, main, banner, contentinfo and
complementary, plus supported structural/live-region roles, round-trip through
this inventory. Unknown `other` remains reference-only, never a wildcard. Invalid
canonical selectors return safe field/expected/recovery diagnostics before dispatch.
Browser references are opaque bounded hashes of controller, document revision,
frame, native node identity, role and complete-name digest. The existing reference table remains their sole
owner; no second alias registry exists. At most 2,000 records remain in access order; successful resolution and returned source refs refresh retention. Retired document records stay bounded in that same table so known replacement still rejects as stale. A missing record means reference_not_retained, not proof that a node changed. It never triggers automatic resolution or replay.

Browser nodes report actions_scope:declared_only instead of guessing click/fill
support from roles or focusability. The listed actions are not an input allowlist;
target capabilities expose generic inputs and dispatch validates current
actionability. Native source-declared actions retain their platform meaning.

An ignored or truncated target has no invented reference; a platform-computed name or safe description may still be available.

## Reading order
Browser snapshot/query enumeration and Runtime normalization preserve preorder depth-first source AX child order through ignored ancestors within each authorized frame; this is not a visual or cross-frame interleaving order. They preserve root/sibling order, including guest/full/model output. Parents precede children, preserving valid bounded prefixes and omission flags. Structure never joins independently filtered fields into invented records; use source relationships and explicit object keys.

# Boundaries

## Privacy and output lifecycle
Adapters retain the existing sensitive-field, CAPTCHA, origin/application and revision checks before exposing content. Runtime additionally rejects secure AX subroles and password-text nodes, constrains types and sizes, and strips unknown metadata.

Confirmed actions survive an observation failure; failed content never enters model history and input is not replayed.

# Evidence

- `redeven:internal/ai/computer_semantic.go` - Source.
- `redeven:internal/ai/computer_semantic_test.go` - Tests.

Browser identity-read failures and explicit recovery also have real Chromium and
connected-extension regressions in computerScrollReference.node-test.mjs and
computerExtension.node-test.mjs.
