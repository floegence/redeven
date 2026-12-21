---
type: Product Architecture
title: Sheets workbooks, calculations and versioned editing
tags: [documents, spreadsheets, storage, permissions, redi]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Desktop and web open Sheets in the [Docs library](documents.md#personal-library). Runtime versions inputs and layouts. Clients calculate formulas and colors locally. Editing works without models or filesystem access. Readers resolve live report data with their own workbook access.

# Contract

## One library

Schema v7 pairs each spreadsheet revision with a `workbook_versions` snapshot and empty Markdown. Type is fixed. Summaries and search omit cells. [Team roles](document-teams.md) apply. PUT checks grant and base. Format 1 allows 1–16 UUID tabs with distinct case-insensitive names up to 31 characters, A1:CZ10000, 8,192 bytes per input, 50,000 inputs and 50,000 styled cells within 2 MiB.

## Editing and calculation

Virtual grid and formula bar share drafts, IME and undo. IronCalc workers evaluate English formulas in UTC and shift references. Discard late replies. Import CSV/TSV into new tabs as literals. Export protected display values. Clipboard accepts formulas. Limit transfers to 50,000 positions. Reject overflow and deletion of referenced or last tabs. Sort stably on three keys, blanks last. Local filters disable editing. Replace raw text only.

## Range tools

Use inclusive A1 pairs. Freeze up to 20 rows and 12 columns, reducing visible pins as needed. Keep 128 disjoint merges within 50,000 positions per tab, data at top left, clear of validation and freeze boundaries. Allow 64 conditions and 64 validation ranges per tab. Enforce decimal intervals, 1–50 choices or booleans on every commit. Preview cleanup as one undoable change protecting formulas, merges and neighbors.

## Table analysis

Use unmerged sources with headers within 50,000 cells. Per tab allow 32 disjoint tables and 12 pivots following table expansion. Conversion pins the source. Group up to three row levels and 12 columns within 200 row nodes. Bucket ISO dates by month, quarter or year. Keep slicer choices local. Use a worker above 4,096 cells. Aggregate up to four measures from records including subtotals. Missing operands and zero divisors skip only that calculation. Localize number codes after evaluation.

## Shared grid and charts

[Presence](document-collaboration.md#online-sessions) binds revision, tab and rectangle. Comments keep coordinates and detach on tab removal. Support 12 UUID charts per tab over 2–7 columns and 2–201 rows. Preserve gaps. Donuts require one nonnegative series with positive sum.

## Excel interchange

POST `/xlsx` requires write access. Preview in memory within 8 MiB compressed, 32 MiB expanded and 512 entries. Reject protected or hidden sheets, VBA and external references. Confirm a private copy. Export rechecks head and grant after encoding. Preserve supported formulas, styles, widths, merges and panes. Dates import as text. Native chart, rule, pivot and table objects stay in the original.

## Synchronization and history

Rebase independent changes under matching grant and revision floor. Structural edits, sort and moves advance the floor. Peer revisions end undo. Resolve overlaps or copy drafts. Restore appends history.

## Redi creation

`sheets_create` uses [Docs authorization](documents.md#conversation-tools-and-review) and named rows from A1. Bind private IDs to caller, operation and request ID. Return confirmed link, revision and tab count without cells.

## Selection conversations and review

Bind actor, revision, tab, selection and turn count. Send at most 1,000 cells and 64 KiB without fetching dependencies. Only analysis includes untrusted projections. Accept analysis, 128 distinct in-range edits at most or one server-bound chart or pivot. Cleaning replaces existing literals with nonempty literals. Reject invalid batches. Validate grant, head, thread, count and selected positions before one reviewed revision. Undo records a user edit.

## Live reports

Private Docs can include revision-labeled narrative and `#docs/<book>/sheet/<tab>/<kind>/<key>` links. Preview 12 links across four books. Resolve current reader access per book and drop derived values on revocation. With four numeric observations detect outliers by median absolute deviation and extrapolate three rows by linear regression preserving gaps.

# Boundaries

Runtime validates inputs. Computed values stay local.

# Evidence

[Storage](../../internal/documents/workbooks_test.go), [pivots](../../internal/documents/sheet_analysis_test.go) and [browser checks](../../internal/envapp/ui_src/scripts/checkDocs.mjs) with `--excel-interop`.
