---
type: Product Architecture
title: Project Worker repository development
tags: [projects, flower, workers, sandbox]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Roles delegate bounded work in one registered tree. Redeven authorizes dispatch, controls attempt lifetime and verifies evidence. Redi confines tools to the workspace. External CLIs own their tools and permissions. Applying a verified patch requires separate confirmation.

# Contract

- List eligible repositories for roles and chosen repository in activity/inbox. At dispatch validate filesystem rights, restricted subroots, archive and role. Reject overlaps, Environment state, nested Git, mounts, special files and hard links. Reserve ID/path. Recheck directory identity before Redi, CLI or verifier launch.
- Scope isolated Floret agent file tools, AGENTS.md and private terminal to workspace. Sandbox commands there with thread scratch only. Deny host, extra paths and network. Share CLI delivery safeguards.
- Send one assignment from checkout, reviewed copy or [temporary directory](project-worker-routing.md). Preserve native CLI account, provider environment, trust, instructions, tools, permissions and session defaults. Hide Redeven variables. Supply no extensions, policy, approvals, MCP bridge or command loop. Ignore stdout instructions and model tool lists. See [model binding](project-worker-routing.md).
- Use [Codex exec](https://developers.openai.com/codex/noninteractive/) without shared daemon, [OpenCode run](https://opencode.ai/docs/cli/) with standalone JSON events, [Pi RPC](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md), [Claude Code print](https://code.claude.com/docs/en/cli-reference) with JSON or [Antigravity CLI](https://antigravity.google/docs/cli/headless/) with embedded server and one stream-json user event on stdin.
- Resolve fixed commands for versions, [model discovery](project-worker-routing.md) and delegation via fresh interactive non-login bash/zsh/sh/dash/ksh/fish on macOS/Linux. Trust user startup aliases, functions and PATH. Exclude terminal-local definitions and TTY prompts. Never parse dotfiles or retry standalone binaries.
- Start outside repository with isolated startup I/O. Pass paths/options positionally and task on stdin. Recheck target after cd. Reject repository PATH executables.
- Record group leader PID and phase (worker then verification). Retain bounded answers and evidence. Keep diagnostics and raw events private. Require OpenCode final step, error-free Claude success or one successful Antigravity result. Pi owns retries/follow-ups. Require prompt start, final assistant stop and settlement. Ignore notifications. Report blocking dialogs without changing permissions.
- Observe Redi authorized effects, workspace command snapshots and independent checks. Use only public CLI tool events. Before dispatch, probe help without a task for Codex JSONL with a separate private final message file or Claude verbose stream-json. Keep the original invocation when support is unclear. Ignore unknown notifications and unsupported tool shapes. Require valid control messages and final answers. Never inspect private sessions, scrape terminals or replay a task for progress.
- Recheck authority through launch, work, CLI exit and verification. Pre-settlement cancellation overrides zero exit. Signal Codex/OpenCode/Antigravity sessions before force. Give helpers ≤5s. After grace stop remaining group before wait closes inherited pipes. Unconfirmed group/output closure or forced termination after normal exit means unknown. Allow bounded post-stop snapshots without checks. See [receipts](project-workspaces.md).

## Single-work approval

A [reviewed brief](project-management.md#reviewed-development) pins Worker, model, CLI version and 30-minute deadline per item. Blocked review retries cannot launch. Send native_permissions=true only on confirmed delivery, renewal or seven-day grant. Schema 22 expires earlier scopes and revokes unattended grants without losing history, evidence or models. Require native approval bound atomically at creation or renewal, even for legacy reservations. Direct work needs live full-access process authority.

Queue ≤64 live authorized tickets for ≤90s in arrival order, skipping full Projects. Tickets cannot restart, count as runs or cancel launched processes. Revalidate permissions, snapshot, version and scope before atomic reservation. Enforce Project concurrency (1–8 including unknowns), rolling 24-hour starts (0 disables) and device cap eight starting/running without CLI substitution.

Launch in private `workspaces/<item>` cloned from approved local commit with independent Git, excluding hard links, templates, recursive submodules and uncommitted edits. Keep interrupted diffs. Continue only with matching snapshot, acknowledgment and fresh authorized delegation.

Before launch require role-supplied verification_command (1–8192 bytes) from criteria for approved copies only. Never derive from replies. After success apply nonempty UTF-8 Git diff (binary-capable, ≤1 MiB) to fresh baseline. Check once within two minutes under default-deny macOS sandbox allowing verification copy, private scratch and limited toolchain reads. Deny network, account files, Git metadata and agent configuration. Reject missing/failed checks or changed patches. Record patch, SHA-256, command, bounded output and exit per attempt. Show check facts and preview. Compare current copy to successful evidence before acceptance. Role judges test adequacy.

Apply accepted patches separately in foreground. Confirm repository ID/path, base, latest verified run and digest. Verify private snapshot, clean source and `git apply --check`. Claim unique unknown receipt before writing. Mark applied only on success. Read receipt on reopen without retrying uncertainty, staging or committing.

## Stopped work and handoff

Schema 16 persists edit claims and renewal receipts. Only owners with full live interactive access may claim retained edits from the latest failed/cancelled/interrupted scoped attempt. Stop live Workers first. Unknown blocks writes. Claims survive restart and exclude successors. Offer ≤32 regular UTF-8 files totaling ≤256 KiB from verified diff only. Drafts stay local. Discard releases claim unchanged.

Return reconstructs patch on original baseline in a fresh directory, edits eligible files and atomically publishes copy ID/digest. Preserve prior evidence. Show unverified snapshot in role context/report. Require acknowledged predecessor and returned digest at new delegation. Revalidate at admission and check combined result. No credentials, shell or source edits.

Renew expired stopped-work grants explicitly for 30 minutes. Verify snapshot, checkout, unchanged CLI version, role, routing and limits. Compare prior expiry, run and digest at commit. Never substitute targets, extend active grants or schedule follow-ups on edit/return/renewal.

# Boundaries

[Channel grants](project-channels.md#unattended-development) share this executor. Stopped background work needs interactive renewal against retained evidence.

Trust CLI installations and repositories. Starting directory cannot confine native network, shell, code or file access. Version pins cannot guarantee accounts or permissions across attempts. Offline verification covers only collected patches.

Direct macOS/Linux Claude Code work also accepts registered non-Git directories after identity and tree checks. Reviewed delivery requires the macOS verifier at review and launch.

# Evidence

- TestWorkerActivity checks optional events and redaction. TestInstalledWorkerNativeShell and TestInstalledWorkerReadOnlyProfile exercise loopback progress. TestRediWorkerRepository checks workspace rules and restart. On macOS enable sandboxed TestRediWorkerSandboxCommand with REDEVEN_TEST_REDI_SANDBOX=1.
- macOS `REDEVEN_PROJECT_CODEX_TEST=subscription` enables paid `TestProjectCodexSubscriptionProtocol` readiness and `TestUnattendedParallelDevelopment` (two concurrent verified patches with controlled model and ingress). Use `fixture` for loopback and revocation.
- TestProjectHandoff, TestProjectExpiredDeliveryRenewal and TestProjectDeliveryScopeMigrationAndEvidence check isolation, migration and recovery. TestIsolatedProjectDeliveryWithInstalledCodex checks routing, concurrency and intact sources.
- Run `pnpm run test:project-delivery` with WebKit, REDEVEN_PROJECT_TEST_BINARY, REDEVEN_PROJECT_TEST_CODEX and native sandbox admission through patch replay and explicit application to one of two clean repositories.
- TestWorkerShellLaunch, TestWorkerShellRejectsChangedDirectoryAndProfilePath and TestWorkerCancelDrainsHelperBeforeClosingOutput qualify shell and shutdown. TestProjectWorkerAntigravityDelivery and TestProjectWorkerFlowerDelivery check receipts. REDEVEN_TEST_HEADLESS_WORKERS=1 tests loopback Claude and unconfigured Antigravity in empty homes.
- REDEVEN_WORKER_TEST_AGENTS=pi or opencode selects parallel installed processes and loopback models for TestInstalledSharedConversation. RoleWorkContinuity and TestProjectWorkItemConcurrentContinuation check linking and competing successors.
