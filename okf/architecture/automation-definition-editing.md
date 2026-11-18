---
type: Architecture Contract
title: Precise automation definition editing
tags: [automation, flower, editing]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Automation keeps its format-2 JSON definition. Flower and canvas edits target fields, exact string fragments and stable collection members. One revision-bound transaction preserves untouched data, records actual differences and supports retry and guarded undo.

# Contract

Canvas attachments use root `/attachments` members by ID; task `/attachment_ids` members use their string value. Change these collections by identity, and remove links in the same batch when removing a file. Model and reasoning are ordinary draft fields, resolved against the model catalog at publication.

## Identity and operations

`automation_read_schema` exposes the complete definition schema plus editing rules. `automation_read_definition` defaults to a flat outline with scoped identities, relationships and collection counts; offset/limit page that outline or an explicitly selected array field. Full/node/field views carry the observed revision. Repeated reads pin that revision or fail on change. Pages report next offset, total and completeness; string ranges report exact line bounds. Oversized reads fail explicitly, never silently truncate. Immutable receipt changes are separately readable by request ID and page, with before/after line reads for large values.

`automation_edit_definition` is the designer's mutation tool; execution/plugin analysis profiles cannot discover it. `node_path` contains ancestor block IDs followed by a local node ID; empty targets workflow properties. References/items use member IDs, dependencies their exact string value. JSON Pointers address fields relative to that identity. Node arrays are never addressed by indexes. Arbitrary business array indexes require exact expected values; JSON numbers retain precision.

The Flower adapter passes arbitrary values as JSON text (`value_json`) within the published runtime’s supported typed tool-schema subset; HTTP uses native JSON values. Both decode into the same operation/validation path without numeric conversion.

Five operations suffice: set, replace_text, insert, remove and move. Set never deep-merges or creates missing parent objects. Exact text replacement matches once within the decoded string field; zero/ambiguous matches fail. Insert and move use explicit collection/optional before-ID anchors. Remove never guesses rewiring or cascades outside a selected subtree. A related batch may temporarily break references, but final draft validation remains authoritative. IDs/runtime fields/captured reference bytes are not assignable. Empty items means zero executions; absent items means one. Preserve this distinction.

## Commit and recovery

Owner derives from authenticated session/thread binding. Archived, plugin-owned or execution-bound definitions are not editable through this tool. Full product saves and edits share draft validation and the Store write lock; publication retains stricter validation and separate authority.

Every batch carries expected_revision and a stable request_id. Lookup the persisted receipt before rejecting an old revision: identical retries return the original result, changed payloads conflict. Definition update and receipt commit in one SQLite transaction. A failed operation/validation/commit writes neither. No-op batches record an unchanged receipt without incrementing the definition revision. Snapshot reads and mutation receipts grant no execution authority.

Receipts bind request/workflow/base/result revisions, actual changes, summary, validation and guarded inverse operations. Model acknowledgements preserve confirmed identity and bounded change locations, explicitly excluding large values; the same retained receipt supplies full user-visible differences. Unknown outcomes never imply that an edit failed. The canvas retains its pending request identity/payload across retry/reopen, including later local edits.

Undo submits a new revision-bound transaction. Inverse field/member operations check the state they would replace; unrelated later edits remain. Conflicting later edits prevent undo. It is not a whole-definition rollback. Array deletion inverses guard the affected business array. Receipts are not an event-sourced definition store. Published-version restoration reuses the same atomic edit transaction and retained receipts. The server reads the selected immutable publication and records guarded inverse fields only for changed definition properties. A stable restoration identity binds the requested version and expected revision; restoring never changes publication or execution authority. Restored snapshots retain exact JSON numbers and captured references; subsequent publication captures fixed files again.

## Review and presentation

Server diff recursively matches nested nodes and identity members, compares leaf properties, text and dependency membership, and records explicit moves without similarity heuristics. Object key order is irrelevant; identity-collection order remains visible. Full text is available behind bounded exact excerpts.

Conflict review carries the original local base, local draft and current saved definition. Disjoint changes compose into a candidate for explicit review; overlaps require a saved/draft choice at the affected path. Structural collections merge by stable member identity even when both sides insert or remove members. Delete-versus-edit remains an explicit member choice. Order is reviewed separately as identity sequences; choosing an order preserves independently merged member content and inserts the other side’s unique members before their next surviving anchor. Absent and empty execution items retain distinct semantics. Review does not write or silently rebase. Final submission still uses the reviewed revision and final graph validation. Independent local invalid JSON remains intact until corrected.

The canvas emits scoped operations for valid edits. A compact retained receipt opens a full change panel, avoiding nested scrolling inside Flower. Changes expose localized before/after values, locate nodes and offer guarded undo. Opening them preserves canvas viewport/selection and canonical Flower owner/scroll. Saving only changes a draft; published schedules and running instances retain their pinned definitions.

# Boundaries

The existing format-2 schema and publication/execution authority remain canonical. Editing introduces no second DSL, model runtime or cross-product editing framework; receipts do not replace the definition store.

# Evidence

`internal/automation/edit*_test.go` covers local identities, exact text, precision, empty collections, atomic rollback, request replay/restart, races, migration, guarded undo and conflict candidates. AI designer qualification traverses the canonical provider/tool/result boundary. Appserver tests cover session ownership, write permissions and receipts; browser tests cover scoped canvas intent, recursive changes, narrow/themes and retained authoring interactions. These deterministic fixtures do not claim paid-provider qualification.
