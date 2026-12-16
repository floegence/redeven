---
type: Architecture Contract
title: Precise automation definition editing
tags: [automation, flower, editing]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Automation keeps its format-2 JSON definition. Flower and canvas edits target fields, exact string fragments and stable collection members. One revision-bound transaction preserves untouched data, records actual differences and supports retry and guarded undo.

# Contract

Only bound designers load `redeven-automation-authoring`. Hand off intermediate files by the run-relative path in the predecessor result. Keep previous attempts read-only and never infer their paths from labels. Design the minimal requested workflow; validation needs no extra review node or delivery file. Add separate audits only on request. Edit root `/attachments` by ID and task `/attachment_ids` by string; remove links with the file in one batch.

Initialize a draft from Flower's conversation or directory model. First designer Send uses its resolved composer model unless the user chose one or froze create intent. Never grant interactive-only models to background work; leave selection open instead. Existing bindings do not track the composer. Validate effective model/reasoning at draft read, edit and publish. Report unsupported overrides at the stable task path. Offer inheritance only if supported; editing an override is not publication consent.

## Identity and operations

`automation_read_schema` returns the edit rules. `automation_read_definition {}` reads a scoped outline; only `view=changes` accepts a retained `request_id`. Invalid receipt IDs do not mean a missing draft. Page outlines/arrays by offset and limit; pin full/node/field reads to observed revision. Report completeness, next offset and line bounds, never silent truncation. Read immutable changes by request/page and large values by line.

Designer-only `automation_edit_definition` uses ancestor and local IDs in `node_path` (empty for workflow), member IDs and dependency strings. Relative JSON Pointer addresses fields, not node-array indices; business indices require expected values. Decode `value_json` (Flower) or native JSON (HTTP) without numeric loss.

Set never merges or creates parents; replace_text needs one decoded match. Insert/move use optional before-ID; remove never rewires or cascades beyond subtree. Validate the complete batch. IDs, runtime fields and captured bytes are immutable. Absent items run once; empty items run zero times.

Drafts may retain disconnected tasks. With explicit triggers, publication requires reachability from at least one entry. Nested blocks and triggerless manual graphs retain their local roots. Preserve exact JSON numbers across form edits, requests and conditional execution. Distinguish missing paths from null.

## Commit and recovery

Authenticate session/thread owner; reject archived, plugin-owned and execution-bound definitions. Save/edit share lock and validation; publication is stricter. Check `request_id` before revision: same payload returns original receipt; changed payload conflicts. New designer edits require this run's observed draft revision, not an old receipt. Commit changes and receipt together or neither; no-op gets a receipt without advancing revision.

Receipts bind request, workflow, revisions, validation, differences and inverses. Bound model ACK locations but expose complete values. Retain exact pending payload across unknown outcomes and reopen without losing subsequent edits. Undo guards changed fields/members or business array against later conflict. Restore inverts only differences from a bound immutable version, preserving numbers and captured refs; explicit republication recaptures fixed files. Neither operation rolls back unrelated changes or mutates schedules/runs.

## Review and presentation

Match nested members by identity and compare leaves, dependencies and order, ignoring object key order. Merge disjoint base/local/current differences; overlaps and delete/edit require choice. Resolve order separately: keep merged values and insert other-side additions before the next surviving anchor. Preserve absent versus empty. Review does not write/rebase; submit against reviewed revision with final validation. Keep invalid local JSON. The [editor](automation-interaction.md) locates retained changes and guarded undo without losing selection, viewport, Flower owner or scroll.

# Boundaries

The existing format-2 schema and publication/execution authority remain canonical. Editing introduces no second DSL, model runtime or cross-product editing framework; receipts do not replace the definition store.

# Evidence

`internal/automation/edit*_test.go` covers local identities, exact text, precision, empty collections, atomic rollback, request replay/restart, races, migration, guarded undo and conflict candidates. AI designer qualification traverses the canonical provider/tool/result boundary. Appserver tests cover session ownership, write permissions and receipts; browser tests cover scoped canvas intent, recursive changes, narrow/themes and retained authoring interactions. These deterministic fixtures do not claim paid-provider qualification.
