---
type: Protocol Contract
title: Computer semantic snapshots
tags: [ai, computer-use, accessibility, protocol]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

ComputerUseRuntime normalizes browser, macOS AX and Linux AT-SPI facts into bounded schema v2. Browser role resolution scans the complete authorized AX scope independently of the bounded model observation. A unique control after node 1000 remains resolvable; a duplicate beyond the presentation boundary remains ambiguous.

# Contract

## Snapshot and node identity

Return `document_id`, `roots`, `nodes`, `truncated` and optional focus, total and execution mode. Verify document revision and DOM/AX identity. Keep reciprocal edges. `child_refs` names returned nodes and `children_truncated` marks omissions. Use `root_ref` for subtrees. Surface native child-read errors.

Limit name, description and string value independently to 2,000 Unicode code points. Flag shortened fields separately from omitted nodes through compact, detailed, query (name) and node reads. Retain canonical/platform roles. Select full names. Bind refs to full-name SHA-256 and cursors to every match. Failed identity reads preserve token and sanitized method/code, blocking input until fresh validation. Only confirmed change invalidates.

Browser `document_id` covers the page. Child navigation may advance revision without replacing main refs. Include frame/document IDs per node/query item and table root. Text inherits frame IDs unless `frame_document_absent` clears document inheritance.

## Roles, states and relationships

Share Runtime aliases for landmarks, structural and live-region roles. Restrict `other` to refs. Reject invalid selectors predispatch with safe field/expected/recovery. Hash browser refs over controller, revision, frame, native identity, role and name digest. Keep one 2,000-entry access-ordered table. Refresh resolved and returned source refs. Retired documents can prove staleness. Missing refs yield `reference_not_retained` without inferred change or replay.

Browser `actions_scope:declared_only` excludes inferred abilities. Check actionability live and retain native semantics. Omitted/ignored targets may retain safe names/descriptions only.

## Browser presentation

Default snapshots retain the usual tree and controller references. Browser snapshots with `lean:true` require emission and exclude full output. They fold only redundant text leaves in the same frame without state or loss, mark the count in `folded_text` and issue decimal handles for emitted nodes. Guest nodes keep their original references. Only the current thread, turn and target namespace resolves handles to controller refs. Each emitted tree replaces the map. Every operation still checks identity, authority and document at the source. Read long fields through source pages. See [verified browser edits](computer-use-scripts.md#verified-browser-edits).

## Reading order

Preserve per-frame AX preorder through ignored ancestors including root/sibling order and omissions. Avoid visual or cross-frame inference. Associate fields by actual relationships/keys.

# Boundaries

## Privacy and output lifecycle
Check sensitive fields, CAPTCHA, origin/app and revision before disclosure. Runtime rejects secure AX subroles/password nodes, limits types/sizes and strips unknown metadata. Preserve confirmed actions on read failure without exposing failed content or replaying input.

# Evidence

- `redeven:internal/ai/computer_semantic.go` - Source.
- `redeven:internal/ai/computer_semantic_test.go` - Tests.

Browser identity-read failures and explicit recovery also have real Chromium and
connected-extension regressions in computerScrollReference.node-test.mjs and
computerExtension.node-test.mjs.
