---
type: Product Architecture
title: Docs team spaces, notifications and tracked suggestions
tags: [documents, collaboration, permissions, storage]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

[Docs](documents.md) shares one Environment library across Desktop and web. Space membership grants document access. Suggestions stay private until submitted. Schema v6 keeps content, grants and folders without inferring authors. Enforce Environment permissions.

# Contract

## Spaces and shared folders

Only owners manage members, roles, folders and placement via `/spaces`. Join with name, same namespace and single-use five-minute code. Reinviting or changing access invalidates it.

Match space version and placement head. Clear invites/direct grants before team sharing. Editors create for owner. Allow one space and ≤1 shared folder. Delete empty folders only. Document roles override folder then space. Hidden folders block contents. Detach/archive permanently clears team access and overrides.

Rotate [grants](document-collaboration.md#access) atomically on role changes. New access starts at head. Removal revokes personal placement, private work, presence and notices. Invalidate affected sessions.

## Mentions and inbox

`/:id/directory` lists eligible document/thread members. Publish `#member/<id>` links. Edited comment mentions lose bindings. Commit notices once per event to eligible participants and mentions except actor. Notify reviewers of submissions and authors of decisions. `/inbox` pages 50 accessible items newest first. Acknowledge one or through sequence across clients. Guard drafts on open.

## Human revision tracking

Exclude suggestions from autosave/live merge. Editors/commenters submit immutable drafts with ID, head and grant to `/:id/revisions`. Readers see authorized revisions. Authors may withdraw. Editors/owners reject or [publish selected parts](documents.md#selective-review) once. Check grant/head/indices. Commit author, reviewer, time, selection, decision and version together. Head change or access loss voids affected drafts.

# Boundaries

Personal organization and Redi reviews remain private.

# Evidence

[Store tests](../../internal/documents/teams_test.go) and [browser checks](../../internal/envapp/ui_src/scripts/checkDocs.mjs) exercise inheritance, inbox and review.
