---
type: Architecture Contract
title: Precise automation definition editing
tags: [automation, flower, editing]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redi and canvas edits change only targeted format-2 JSON fields, text or members. Revision-bound transactions record exact changes for retry and guarded undo. Start with the conversation or directory model. Publication needs separate consent and stricter checks.

# Contract

Only bound designers load `redeven-automation-authoring`. Use predecessor run-relative paths, never labels. Leave prior attempts intact. Build only requested nodes. Validate without review/delivery. Audit on request. Edit `/attachments` by ID, `/attachment_ids` by string. Remove files with links.

First Send uses resolved composer model unless choice or creation intent is fixed. Leave interactive-only selection open for background work. Keep bindings. Check effective model and reasoning on read, edit and publish. Flag unsupported overrides by stable path. Offer supported inheritance only.

## Identity and operations

`automation_read_schema` gives rules. `automation_read_definition {}` scopes the outline. Only `view=changes` accepts retained `request_id`. Distinguish invalid receipt from missing draft. Page outlines/arrays by offset/limit, changes by request, large values by line. Pin full/node/field reads to observed revision. Report completeness, next offset and line bounds.

Designer-only `automation_edit_definition` uses ancestor/local IDs in `node_path` (empty for workflow), member IDs, dependency strings and relative JSON Pointers. Forbid node indices. Require expected values for business indices. Preserve exact numbers across Redi `value_json`, HTTP, forms and conditions.

Set never merges or creates parents. `replace_text` requires one decoded match. Insert/move accept before-ID. Remove subtree without rewiring. Validate whole batches. Protect IDs, runtime fields and captured bytes. Missing items run once, empty never.

Allow disconnected drafts. With explicit triggers publish only reachable tasks. Keep nested and triggerless manual roots.

## Commit and recovery

Verify session/thread owner. Exclude archived, plugin and execution definitions. Save/edit share checks and lock. Check `request_id` before revision. Replay identical receipts, reject payload changes. New edits need revision seen this run. Commit changes with receipts. No-ops retain revision.

Bind request, workflow, revisions, validation, differences and inverses. Limit model ACK locations but expose full values. Retain uncertain requests and later edits across reopen. Guard undo by changed fields, members or business array. Restore only bound immutable-version differences with exact numbers and captured refs. Republish to recapture fixed files. Preserve unrelated edits, schedules and runs.

## Review and presentation

Match nested IDs. Compare leaves, dependencies and order ignoring key order. Distinguish absent/null/empty. Merge disjoint base/local/current edits. Ask on overlap or delete/edit. Order separately, inserting before next surviving anchor. Review without writes/rebase. Submit reviewed revision. Keep invalid JSON. [Editor](automation-interaction.md) owns review continuity.

# Boundaries

Keep format 2, store, runtime and publication owners.

# Evidence

`internal/automation/edit*_test.go` checks edits, precision, rollback, replay, races and undo. Designer fixtures simulate providers. Appserver and browser tests cover receipts and continuity.
