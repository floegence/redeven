---
type: Architecture Contract
title: Precise automation definition editing
tags: [automation, flower, editing]
lifecycle: contract
reviewed_at: "2026-11-19"
---
# Summary

Automation keeps its format-2 JSON definition. Flower and canvas edits target fields, exact string fragments and stable collection members. One revision-bound transaction preserves untouched data, records actual differences and supports retry and guarded undo.

# Contract

Only bound designers discover and activate `redeven-automation-authoring`. The skill owns guidance for turning the requested outcome into a minimal draft, including when to stop; execution threads do not load it. Draft validation and runtime completion receipts do not require review nodes or user-facing files. Separate defensive verification, validation or audit nodes require an explicit user request.

Canvas attachments use root `/attachments` members by ID; task `/attachment_ids` members use their string value. Change these collections by identity, and remove links in the same batch when removing a file.

A new draft starts with Flower’s conversation model (otherwise its current directory model). On first designer submission the resolved composer model wins unless the workflow model was explicitly selected or the create intent already frozen. Interactive-only models never become background grants; leave the workflow model unset for explicit selection. Existing bindings do not follow later composer changes.

Tasks inherit workflow reasoning unless explicitly overridden. Designer draft reads, designer edit receipts, publish preflight and publication check effective selections against the background model catalog. An unsupported override identifies the stable task path and level; the publish dialog offers inheritance only when that task’s model supports it. Choosing inheritance edits just that override; publishing still requires explicit confirmation.

## Identity and operations

`automation_read_schema` returns full schema/edit rules. `automation_read_definition {}` reads the current flat outline with scoped IDs, relations/counts. Draft reads omit `request_id`; only `view=changes` takes the ID of a retained edit. Wrong-mode, missing and unknown receipt IDs identify the field and correction; none means the draft is missing. Offset/limit pages outline or exact array; full/node/field reads pin observed revision and fail on change. Return next offset/total/completeness and exact line bounds. Oversize fails without truncation. Read immutable receipt changes by request/page and large before/after values by line.

`automation_edit_definition` is designer-only. `node_path` is ancestor block IDs then local ID, or empty for workflow fields. Member IDs identify references/items; dependencies use exact strings. Relative JSON Pointer addresses properties, never node-array indexes. Arbitrary business indexes need exact expected values. Flower uses `value_json`, HTTP native JSON; shared decoding preserves numeric precision.

Set, replace_text, insert, remove and move operate on exact targets. Set never merges/creates parents; text must match once in decoded field. Insert/move use collection and optional before-ID. Remove never rewires/cascades beyond subtree. Validate final batch, not intermediate references. IDs, runtime fields and captured bytes aren't assignable. Empty items runs zero, absent once.

## Commit and recovery

Authenticate session/thread owner; refuse archived, plugin-owned and execution-bound definitions. Full save/edit share lock and draft validation; publication is stricter and separately authorized. Check stored `request_id` before `expected_revision`: exact retry returns original receipt, changed payload conflicts. New designer edits need a revision observed by a successful draft read or edit in the current run; reading an old receipt does not observe the current draft. Commit definition/receipt atomically; failed operations write neither. No-op records receipt without revision increase.

Receipts bind request/workflow/base/result revisions, validation, actual changes and guarded inverses. Model ACK has bounded locations, user can read full values. Unknown outcome retains exact pending payload through reopen/retry without dropping later edits. Undo is a new revision-bound batch, guarding affected values/members or business array against later conflicts and preserving unrelated edits. No whole-document rollback. Restore exact immutable publication through same edit transaction: bind version/revision, invert changed fields only, keep precise numbers/captured references, recapture fixed files on explicit republication. No schedule/run mutation.

## Review and presentation

Server diff matches nested IDs and compares leaf values/text/dependencies/order without similarity matching; ignore object key order. Reveal full text behind exact excerpts. Conflict review uses base/local/current: disjoint fields compose, overlaps and delete/edit need explicit choices. Merge collections by identity. Review order separately; chosen order keeps merged content and inserts other-side unique IDs before next surviving anchor. Preserve absent/empty items. Review neither writes nor rebases; submit with reviewed revision and final validation. Retain invalid local JSON.

Canvas emits scoped valid operations. Retained receipt opens a full localized change/locate/guarded-undo panel, preserving canvas selection/viewport, Flower owner and scroll. [Editor interaction](automation-interaction.md) owns review layout.

# Boundaries

The existing format-2 schema and publication/execution authority remain canonical. Editing introduces no second DSL, model runtime or cross-product editing framework; receipts do not replace the definition store.

# Evidence

`internal/automation/edit*_test.go` covers local identities, exact text, precision, empty collections, atomic rollback, request replay/restart, races, migration, guarded undo and conflict candidates. AI designer qualification traverses the canonical provider/tool/result boundary. Appserver tests cover session ownership, write permissions and receipts; browser tests cover scoped canvas intent, recursive changes, narrow/themes and retained authoring interactions. These deterministic fixtures do not claim paid-provider qualification.
