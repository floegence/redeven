---
type: Protocol Contract
title: Computer semantic snapshots
tags: [ai, computer-use, accessibility, protocol]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

ComputerUseRuntime projects browser, macOS AX and Linux AT-SPI into bounded schema v2. Browser role resolution scans the entire authorized AX scope independently of presentation limits. Beyond node 1000, unique controls still resolve and duplicates still make matches ambiguous.

# Contract

## Snapshot and node identity

Return `document_id`, `roots`, `nodes`, `truncated` and optional focus, total and execution mode. Verify revision and DOM/AX identity. Require reciprocal edges to returned `child_refs`. Mark omissions with `children_truncated`. Use `root_ref` for subtrees. Surface native child-read errors.

Cap each name, description and string value at 2,000 code points. Separate field/node loss across compact, detailed, query (name) and node reads. Keep canonical/platform roles. Match full names. Bind cursors to all matches. Identity errors preserve token and safe method/code but block input until checked. Only confirmed change invalidates.

Page `document_id` may advance on child navigation without replacing main refs. Include frame/document IDs per node, query item and table root. Text inherits IDs unless `frame_document_absent` clears document inheritance.

## Roles, states and relationships

Share Runtime landmark, structure and live-region aliases. Restrict `other` to refs. Reject invalid selectors predispatch with safe field/expected/recovery. Hash controller, revision, frame, native ID, role and full-name SHA-256 into browser refs. Keep one 2,000-entry access-ordered table. Refresh resolved and returned source refs. Retired documents can prove staleness. Missing refs yield `reference_not_retained` without inferred change or replay.

Browser `actions_scope:declared_only` excludes inferred abilities. Check actionability live. Preserve native semantics. Omitted/ignored targets retain safe names/descriptions only.

## Browser presentation

Default and guest trees retain controller refs. Browser `lean:true` requires emission without full output. Fold redundant same-frame text leaves without state or loss. Report `folded_text` count. Each emission replaces thread/turn/target decimal handles. Recheck identity, grants and document per operation. Page long fields via source. See [verified edits](computer-use-scripts.md#verified-browser-edits).

## Reading order

Preserve per-frame AX preorder through ignored ancestors, including roots, siblings and omissions. Use actual relationships/keys without visual or cross-frame inference.

# Boundaries

## Privacy and output lifecycle
Check sensitive fields, CAPTCHA, origin/app and revision before disclosure. Reject secure AX subroles/password nodes. Bound types/sizes and strip unknown metadata. Failed reads preserve confirmed actions without leaking content or replaying input.

# Evidence

- `redeven:internal/ai/computer_semantic.go` - Source.
- `redeven:internal/ai/computer_semantic_test.go` - Tests.
- computerScrollReference.node-test.mjs and computerExtension.node-test.mjs cover Chromium and extension identity failures/recovery.
