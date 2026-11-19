---
type: Architecture Contract
title: Flower work profiles and installed-plugin Agent work
tags: [flower, ownership, plugins]
lifecycle: contract
reviewed_at: "2026-11-18"
---
# Summary

Flower uses one owner-bound profile to adapt ordinary conversations, Tessiven, plugin authoring and workflow work to canonical Floret. Domain stores own results and lifecycle; profiles never grant authority. One declarative catalog scopes tools, skills and required results; live owner checks remain mandatory.

# Contract

`flowerwork` resolves one owner-bound profile per model-context snapshot: plugin authoring/analysis, Tessiven design or workflow design/execution. Fail closed on conflicting/unavailable owners. The catalog scopes tools, skill discovery/activation and result contracts without business-name branches; live adapters validate ownership. Ordinary chat exposes no domain tools. Designers/chat use [thread-owned scratch](../ai/flower-task-files.md); workflow execution uses its retained attempt directory. Source and delivery need explicit bindings.

Canonical context declares result kind, requirement, submission tool and guidance. Optional results don't require artifacts. Tessiven/ReDevPlugin validate their versions/packages. Automated nodes require a result validated against the pinned schema after canonical success; missing/invalid results fail and failed/unknown turns cannot publish. No extra lifecycle or artifact store.

Design reads/saves drafts without enabling execution. Reopening a workflow designer reads its retained thread binding; it never resubmits creation using changed title or permission settings. Workflow controls own run threads, rejecting ordinary chat mutation/fork/retry/queue/goal/subagent/computer/upload takeover. Tools recheck permissions and the original grant. Unattended Floret disables user input; optional Goal and all built-ins obey the exact final allowlist.

Installed plugins use published agent.work through the platform bridge. Retain its exact binding; revalidate instance/fingerprint/revisions/permissions/expiry before continuation. Plugin owner fields/new bindings cannot renew authority. Each request creates visible host review and permits at most one run after user model/directory selection and authorization. Analysis uses provided materials without arbitrary tool grants; author preview cannot borrow installed-host authority.

Plugin analysis validates stored JSON (including escaping) at submission/publication against upstream `agent.work`; `maxLength` counts characters, not bytes. Reject without retaining the candidate and give schema feedback. Workflow submission retains its 65,536-byte cap. Return valid retained results intact; missing/undeliverable historical results return `WORK_UNAVAILABLE` without rewrite/replay.

# Boundaries

Profile declarations are model guidance, not grants. Original domain and canonical owners remain authoritative for effects and retained results.

# Evidence

- `internal/flowerwork` and `internal/ai/flower_work_test.go`: profile declaration conformance, capability scoping and required result contracts.
- `internal/ai/tessiven_runtime_integration_test.go`: actual canonical saves and unknown-effect handling.
- `internal/redevpluginintegration/author_model_qualification_test.go`: opt-in real-model build/install/delete and browser qualification.
- `internal/redevpluginintegration/agent_work*`: installed-host authority, result encoding and retained canonical work.
