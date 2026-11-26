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

Schema v2 returns `document_id`, `roots`, `nodes`, `truncated` and optional focus, total and execution mode. Validate current document revision and DOM/AX identity. Within the returned tree parent/child edges agree; `child_refs` names returned nodes only. `children_truncated` means omitted, not empty/virtualized. Use `root_ref` for bounded subtrees. A failed native child read is not an empty list.

Name, description and string value each allow 2,000 Unicode code points. Set each field's truncation flag only when shortened, independently of omitted-node flags; preserve in compact, detailed, query (name) and single-node reads. Use canonical role and retain platform role. Select on full names; bind refs to complete-name SHA-256, cursors to every match across pages. Malformed/failed identity observation preserves token and sanitized method/code, blocks input and needs explicit fresh validation. Only confirmed change invalidates.

Browser `document_id` covers page; expose actual frame and frame-document IDs on nodes/query items (once at table root). Child navigation can advance page revision without replacing main-frame refs. Text trees inherit frame IDs unless `frame_document_absent` clears document inheritance.

## Roles, states and relationships

One Runtime alias inventory normalizes/expands standard landmarks, structural and live-region roles. `other` is reference-only. Reject invalid canonical selectors predispatch with safe field/expected/recovery. Browser ref hashes bind controller, revision, frame, native identity, role and full-name digest. Bound the sole access-ordered table to 2,000, refreshing successful resolution/returned source refs. Retired documents may still prove stale; missing means `reference_not_retained`, never inferred change, automatic resolution or replay.

Browser `actions_scope:declared_only` does not infer abilities from role/focusability or replace live actionability checks. Native actions retain platform meaning. Omitted/ignored targets get no invented ref; safe name/description may remain.

## Reading order

Preserve source AX preorder through ignored ancestors within each authorized frame, including root/sibling order and omission flags. Parents precede children. This is not visual or cross-frame order. Use actual relationships/object keys, never zip independently filtered fields into records.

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
