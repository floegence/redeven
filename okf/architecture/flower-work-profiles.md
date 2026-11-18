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

flowerwork resolves one owner-bound thread profile: plugin authoring, Tessiven design, workflow design/execution or plugin analysis. Profiles supply guidance, tools, skills, result contracts and context references. Product stores retain lifecycle; Floret retains history, without a parallel ledger. Ordinary chats expose no owner-specific tools. Designers and ordinary conversations use [thread-owned scratch](../ai/flower-task-files.md). Workflow execution uses its retained attempt directory; source data and external delivery require separate explicit bindings.

One profile catalog drives tool scoping, model-visible skill discovery and explicit skill activation. A new declared capability needs no business-name branch in these selectors. Owner adapters still validate live domain ownership; declarations never grant permission. Resolve work once when collecting a model-context snapshot and fail closed on an unavailable or conflicting owner.

Typed result contracts declare kind, requirement, submission tool and domain guidance in canonical model context. Optional results add no general artifact-creation policy; submission tools describe available interfaces. Existing Tessiven and ReDevPlugin owners validate their own versions/packages. Automated node results are required: the existing publication boundary validates the submitted candidate against the pinned node schema after canonical completion. Missing/invalid results fail; failed or unknown canonical turns never publish a candidate as successful. No extra turn lifecycle or artifact database is introduced.

Design reads/saves drafts without enabling execution. Reopening a workflow designer reads its retained thread binding; it never resubmits creation using changed title or permission settings. Workflow controls own run threads, rejecting ordinary chat mutation/fork/retry/queue/goal/subagent/computer/upload takeover. Tools recheck permissions and the original grant. Unattended Floret disables user input; optional Goal and all built-ins obey the exact final allowlist.

Installed plugins use published agent.work through the platform bridge. Retain its exact binding; revalidate instance/fingerprint/revisions/permissions/expiry before continuation. Plugin owner fields/new bindings cannot renew authority. Each request creates visible host review and permits at most one run after user model/directory selection and authorization. Analysis uses provided materials without arbitrary tool grants; author preview cannot borrow installed-host authority.

Plugin analysis results must also fit the published agent.work response schema. Submission and canonical publication validate the stored JSON representation, including persistence escaping, through the upstream validator; maxLength counts Unicode characters, not UTF-8 bytes. Rejected submissions retain no candidate and return schema feedback for correction. Ordinary workflow submission keeps its 65,536-byte limit. Reads deliver valid retained results intact; a completed historical run with an undeliverable or missing result returns WORK_UNAVAILABLE without rewriting history or replaying work.

# Boundaries

Profile declarations are model guidance, not grants. Original domain and canonical owners remain authoritative for effects and retained results.

# Evidence

- `internal/flowerwork` and `internal/ai/flower_work_test.go`: profile declaration conformance, capability scoping and required result contracts.
- `internal/ai/tessiven_runtime_integration_test.go`: actual canonical saves and unknown-effect handling.
- `internal/redevpluginintegration/author_model_qualification_test.go`: opt-in real-model build/install/delete and browser qualification.
- `internal/redevpluginintegration/agent_work*`: installed-host authority, result encoding and retained canonical work.
