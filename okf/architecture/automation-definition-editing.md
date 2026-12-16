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

Only bound designers load `redeven-automation-authoring`. Pass run-relative paths from predecessor results. Never infer from labels or write prior attempts. Build requested nodes only. Validation needs no extra review or delivery. Audit separately on request. Edit `/attachments` by ID and `/attachment_ids` by string. Remove files and links together.

Start from Flower conversation or directory model. First designer Send uses resolved composer model unless choice or create intent is fixed. Leave interactive-only selection open for background work. Existing bindings stay fixed. Validate effective model/reasoning on read, edit and publish. Flag unsupported overrides by stable task path. Offer supported inheritance only. Require separate publication consent.

## Identity and operations

`automation_read_schema` gives edit rules. `automation_read_definition {}` returns scoped outline. Only `view=changes` accepts retained `request_id`. Distinguish invalid receipts from missing drafts. Page outlines/arrays by offset/limit. Pin full/node/field reads to observed revision. Report completeness, next offset and line bounds. Page immutable changes by request and large values by line.

Designer-only `automation_edit_definition` takes ancestor/local IDs in `node_path` (empty for workflow), member IDs and dependency strings. Use relative JSON Pointer for fields, never node indices. Require expected values for business indices. Preserve numbers decoding Flower `value_json` or HTTP JSON.

Set neither merges nor creates parents. `replace_text` needs one decoded match. Insert/move accept before-ID. Remove only subtree without rewiring. Validate entire batch. Protect IDs, runtime fields and captured bytes. Missing items run once, empty never.

Allow disconnected drafts. With explicit triggers publish only tasks reachable from an entry. Preserve nested and triggerless manual roots. Keep exact numbers through forms, requests and conditions. Distinguish absent from null.

## Commit and recovery

Verify session/thread owner. Exclude archived, plugin and execution definitions. Save/edit share validation and lock. Publish more strictly. Check `request_id` before revision. Replay identical receipts only, conflicting on changed payload. New designer edits need revision observed this run. Commit change and receipt together. Receipt-only no-ops keep revision.

Bind request, workflow, revisions, validation, differences and inverses. Limit model ACK locations while exposing complete values. Preserve exact uncertain requests and later edits across reopen. Guard undo by changed fields, members or business array. Restore only bound immutable-version differences with exact numbers and captured refs. Republish explicitly to recapture fixed files. Preserve unrelated changes, schedules and runs.

## Review and presentation

Match nested IDs. Compare leaves, dependencies and order ignoring object key order. Merge disjoint base/local/current changes. Ask on overlaps and delete/edit. Resolve order separately, inserting additions before next surviving anchor. Keep absent distinct from empty. Review without write/rebase. Validate against reviewed revision on submit. Preserve invalid JSON. [Editor](automation-interaction.md) keeps selection, viewport, Flower owner and scroll through review/undo.

# Boundaries

Format 2 and existing publication/execution owners govern edits. No new DSL, runtime or shared framework. Receipts supplement the store.

# Evidence

`internal/automation/edit*_test.go` covers identity, precision, exact text, empty collections, rollback, replay/restart, races, migration, undo and conflicts. Designer fixtures exercise provider/tool/results without paid-provider qualification. Appserver verifies ownership, writes and receipts. Browser covers intent, nested changes, narrow/themes and authoring continuity.
