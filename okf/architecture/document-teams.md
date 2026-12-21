---
type: Product Architecture
title: Docs team spaces, notifications and tracked suggestions
tags: [documents, collaboration, permissions, storage]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

[Docs](documents.md) stores team spaces and human reviews in the Environment. The same authenticated library serves Desktop and web. Space membership supplies document access, while personal organization and Redi drafts remain private. A suggestion becomes visible to collaborators only upon submission.

# Contract

## Spaces and shared folders

Schema v6 preserves prior content, grants and folders without inferring authors. Environment permissions apply. Only the owner manages membership, roles, folders and placement via `/spaces`. Joining requires a name, same namespace and single-use five-minute code. Inviting again or changing access invalidates it.

Match space version and placement head. Clear invitations and remove direct grants before team sharing. Editors may create for the owner. One space and at most one shared folder apply. Delete empty folders only. Document roles override folder then space, except hidden folders block contents. Detach or archive removes team access and overrides permanently.

Rotate [grants](document-collaboration.md#access) transactionally on role changes. Fresh access starts at head. Revoke personal placement, private work, presence and notices on removal. Invalidate affected sessions.

## Mentions and inbox

`/:id/directory` scopes collaborators to document or thread eligibility. Link `#member/<id>` on publication. Editing a comment mention clears its binding. Notify eligible participants and mentions once per event, excluding the actor. Submissions notify reviewers, decisions notify authors. Commit notices with events. `/inbox` pages 50 accessible items newest first. Acknowledge one or through a sequence across clients. Respect draft guards when opening.

## Human revision tracking

Isolate suggestions from autosave and live merging. Editors and commenters submit immutable drafts with ID, head and grant to `/:id/revisions`. Readers see accessible revisions. Authors can withdraw. Editors and owners reject or [publish selected parts](documents.md#selective-review) once. Validate grant, head and indices. Commit author, reviewer, time, selection, decision and version atomically. Head changes or permission loss invalidate affected drafts.

# Boundaries

Personal organization and Redi reviews remain private.

# Evidence

[Store tests](../../internal/documents/teams_test.go) and [browser checks](../../internal/envapp/ui_src/scripts/checkDocs.mjs) exercise inheritance, inbox and review.
