---
type: Architecture Contract
title: Redi work profiles and installed-plugin Agent work
tags: [flower, ownership, plugins]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

Redi adapts chat, [Project roles](project-workspaces.md#flower-membership), Tessiven, plugins and workflows to Floret. One catalog scopes tools, skills and required submissions. Domain owners retain lifecycle and results. Check live ownership before effects.

# Contract

`flowerwork` resolves one profile per request or dispatch batch. Reject conflicting or unavailable owners. Use the same binding for tools, instructions and context sections. Recheck authority before effects. Exclude domain tools from chat. Bind `project.role` to owner, Project and role version. Designers/chat use [scratch](../ai/flower-task-files.md), workflows retained attempt directories. Bind sources/delivery explicitly.

Declare result kind, requirement, tool and guidance. Optional results need no artifact. Tessiven and ReDevPlugin check versions/packages. Automated publication requires canonical success and pinned-schema results. Fail missing/invalid submissions. No second artifact store.

In `approval_required`, `skill_use` reads enabled bundled guides directly. [Activation](../../internal/ai/run_extensions.go) rechecks source/profile/grants under catalog lock. Confirm installed skills even on name collision. Authorize edits separately. [Approval labels](../../internal/flower_ui/src/flowerApprovalPresentation.ts) pair localized action and skill name.

Read/save drafts without enabling. Reopen designer bindings without recreating. Workflow controls exclusively own run threads. Block chat mutation, fork, retry, queue, goal, subagent, computer and uploads. Recheck permissions and original grants. Disable unattended Floret input. Apply final allowlist to Goal and all built-ins.

Use published `agent.work` via platform bridge. Recheck original instance, fingerprint, revisions, grants and expiry on continuation. Owner fields/new bindings cannot renew. Require visible host review, model/directory choice and consent per request for ≤1 run. Analyze supplied materials without arbitrary tools. Preview lacks install rights.

Validate escaped JSON on submission/publication. Count `maxLength` in characters. Reject invalid results with schema feedback, retaining nothing. Limit workflows to 65,536 bytes. Return history intact or `WORK_UNAVAILABLE` without rewriting or replay.

# Boundaries

Profiles guide models. Domain and canonical owners authorize effects.

# Evidence

- `internal/flowerwork`, `internal/ai/flower_work.go`, `internal/ai/flower_work_test.go` check profiles.
- `internal/ai/tessiven_runtime_integration_test.go` checks uncertain saves.
- `internal/redevpluginintegration/author_model_qualification_test.go` qualifies real models on request.
- `internal/redevpluginintegration/agent_work*` checks retention.
