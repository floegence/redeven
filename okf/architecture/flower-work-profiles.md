---
type: Architecture Contract
title: Redi work profiles and installed-plugin Agent work
tags: [flower, ownership, plugins]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Redi adapts ordinary chat, [Project roles](project-workspaces.md#flower-membership), Tessiven, plugins and workflows to canonical Floret. Domain owners retain lifecycle and results. One catalog scopes tools, skills and required submissions subject to live owner checks.

# Contract

`flowerwork` resolves one profile per model-context snapshot. Reject conflicting/unavailable owners. Declare discovery, activation and tool scope centrally. Ordinary chat excludes domain tools. Bind `project.role` to owner, Project and role version. Designers/chat use [thread scratch](../ai/flower-task-files.md), workflow execution its retained attempt directory. Require explicit source and delivery bindings.

Declare result kind, requirement, tool and guidance. Optional results need no artifact. Tessiven and ReDevPlugin validate versions/packages. Automated publication requires canonical success and pinned-schema results. Fail missing/invalid submissions. No parallel artifact store.

In `approval_required`, `skill_use` reads an enabled bundled guide directly. [Activation](../../internal/ai/run_extensions.go) checks the current source again under the catalog lock and enforces profile and grant restrictions. Installed skills require confirmation even when they shadow a bundled name. Draft edits have their own permission decision. [Approval labels](../../internal/flower_ui/src/flowerApprovalPresentation.ts) pair the localized action with the skill name.

Read/save drafts without enabling. Reopen retained designer bindings without resubmitting creation. Workflow controls own run threads exclusively, blocking chat mutation, fork, retry, queue, goal, subagent, computer and uploads. Recheck permissions and original grants. Unattended Floret disables user input. Apply exact final allowlist to Goal and all built-ins.

Use published `agent.work` via platform bridge. Recheck original instance, fingerprint, revisions, permissions and expiry on continuation. Owner fields and new bindings cannot renew. Each request requires visible host review, model/directory choice and authorization for at most one run. Analysis uses supplied materials without arbitrary tools. Preview cannot borrow installation authority.

Validate escaped JSON against `agent.work` at submission and publication. Count `maxLength` in characters. Reject invalid candidates with schema feedback without retention. Cap workflow submissions at 65,536 bytes. Return intact results or `WORK_UNAVAILABLE` for missing/undeliverable history without rewrite or replay.

# Boundaries

Profiles guide models. Domain and canonical owners authorize effects and retain results.

# Evidence

- `internal/flowerwork`, `internal/ai/flower_work.go` and `internal/ai/flower_work_test.go`: profile declaration conformance, capability scoping and required result contracts.
- `internal/ai/tessiven_runtime_integration_test.go`: actual canonical saves and unknown-effect handling.
- `internal/redevpluginintegration/author_model_qualification_test.go`: opt-in real-model build/install/delete and browser qualification.
- `internal/redevpluginintegration/agent_work*`: installed-host authority, result encoding and retained canonical work.
