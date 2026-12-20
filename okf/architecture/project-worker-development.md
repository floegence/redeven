---
type: Product Architecture
title: Project Worker repository development
tags: [projects, flower, workers, sandbox]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

A role can delegate a bounded assignment in one registered working tree to Redi or an installed CLI. Redeven authorizes dispatch, controls the attempt lifetime and verifies delivery evidence. Redi confines its tools to the assigned workspace. Each external CLI owns its tools and permissions.

# Contract

- Show eligible Project repositories in role context. At dispatch recheck filesystem permissions, restricted subroots, archival and role configuration. Reject overlapping registrations, Environment state, nested Git repositories, mounts, special files and hard links. Reserve by ID and canonical path. Check directory identity at CLI and verifier launch. Show the repository in activity and the role inbox.
- Redi uses an isolated Floret agent. Bind native file tools, applicable AGENTS.md documents and a private terminal manager to the assigned workspace. Recheck directory identity before dispatch. Restrict commands to the workspace sandbox with thread-owned scratch. Deny additional paths, host and network grants. Reuse the same copy, cancellation and independent evidence path as CLI delivery.
- Start the installed CLI in the selected checkout or reviewed copy. Send the role and assignment once. Preserve the CLI's local account, provider environment, project trust, instructions, tools, permissions and session defaults. Keep Redeven-internal variables private and use trusted executable paths. Redeven supplies no extensions, tool policy, approval responses, MCP bridge or per-turn command loop. Never interpret stdout as instructions or inspect model tool lists. See [model binding](project-worker-routing.md).
- Run [Codex exec](https://developers.openai.com/codex/noninteractive/) without its shared daemon, [OpenCode run](https://opencode.ai/docs/cli/) with standalone JSON events, [Pi RPC](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md), [Claude Code print](https://code.claude.com/docs/en/cli-reference) with JSON output or [Antigravity CLI](https://antigravity.google/docs/cli/headless/) with an embedded server and one stream-json user event on stdin.
- Resolve the fixed command name for version checks, [model discovery](project-worker-routing.md) and delegation in a fresh interactive, non-login Environment shell. Support bash, zsh, sh, dash, ksh and fish on macOS and Linux. Trust persistent user startup files, including functions, aliases and PATH settings. Definitions local to another running terminal and prompts requiring a TTY are unavailable. Never parse dotfiles or retry a standalone binary after a command fails.
- Initialize the shell outside the repository. Isolate startup output and stdin from the CLI protocol. Pass paths and options as positional arguments and the task on stdin. Check the target after changing directory and reject repository PATH executables. A configured function or alias is user code and retains the user's permissions.
- Record the process group leader PID and phase (worker, then verification). Retain bounded answers and check evidence. Keep tool events and diagnostics private. Require a final OpenCode step, a non-error Claude success or one successful Antigravity result. Pi owns retries and follow-ups. Require prompt start, final assistant stop and settlement. Ignore Pi notifications. Report blocking dialogs as input required without changing permissions.
- Check live development authority at launch, during work, at CLI exit and around verification. Cancellation before settlement wins over exit zero. Signal Codex, OpenCode and Antigravity to stop their own sessions before forced termination. Allow up to five seconds for session helpers to exit. On cancellation, stop remaining group members after a bounded grace period before the command wait closes inherited output pipes. Confirm exit separately. Unconfirmed group or output closure and forced termination after a normal exit mean unknown. A bounded post-stop snapshot can preserve edits without running checks. See [receipts](project-workspaces.md).

## Single-work approval

A [reviewed brief](project-management.md#reviewed-development) binds the [selected Worker and model](project-worker-routing.md), CLI version and 30-minute deadline across attempts. Retrying a blocked review never launches work.

The UI sends native_permissions=true only on confirmation of a reviewed delivery, renewal or seven-day grant. Schema 22 expires prior active scopes and revokes prior active unattended grants, keeping history, evidence and model choices. Bind a native approval to the item transactionally at creation or explicit renewal. Reservation rejects previous deliveries without this record, including legacy unscoped deliveries. Direct work outside the delivery flow requires live full-access process authority.

Only an authorized live delegation waits for admission. At most 64 tickets wait up to 90 seconds, in eligible arrival order, skipping Projects at capacity. Cancelling a queued ticket cannot stop an already launched process. Tickets are neither active runs nor restartable jobs. Recheck permissions, snapshot, version and scope after waiting. Reserve atomically under the Project concurrency limit (1–8, unknown outcomes count) and rolling 24-hour start limit (0 disables that limit). The device admits at most eight concurrent starts/runs. A budget failure does not try a different CLI.

Use the approved commit from an independent local Git directory. Clone without hard links, templates or submodule recursion under the Project store's `workspaces/<item>` directory. The working tree does not include uncommitted source edits. Launch in this private copy. Its path does not isolate the CLI from the registered source. An observed interruption retains its partial diff. Continuation requires the previous attempt's matching snapshot, acknowledgment and a new authorized role action. Neither reopening nor a missing receipt triggers execution.

For approved copies the delegating role supplies verification_command (1–8192 bytes) based on the acceptance criteria. Require it before launch and reject it for direct work. Never derive it from a Worker reply. After successful completion, apply the nonempty UTF-8 Git diff (binary-capable, ≤1 MiB) to a fresh baseline. Run the independent check once with a two-minute deadline under a default-deny macOS sandbox. Allow the verification copy, private scratch and limited toolchain reads. Deny network, account files, Git metadata and agent configuration. Reject a missing check, a failed check or a changed patch. Record the patch, SHA-256, command, bounded output and exit per attempt. Show check facts and a preview. Compare the current copy to successful evidence before acceptance. The role still judges test adequacy.

Applying the accepted patch to the original is a separate foreground write. Confirm the exact repository ID and path, base, latest verified run and digest. Verify the current private snapshot, clean source and `git apply --check`. Claim a unique unknown receipt before the effect, then mark it applied only on success. Reopening reads the receipt; an uncertain result never retries the write. Do not stage or commit.

## Stopped work and handoff

Schema 16 adds edit claims and renewal receipts. Only the authenticated owner with current full interactive access can claim the latest failed, cancelled or interrupted scoped attempt with retained changes. Stop a running Worker first. Unknown observation is never writable. A claim survives restart and excludes a successor reservation. The editor offers up to 32 changed regular UTF-8 files totaling 256 KiB. Paths come from the checked Git diff, not a directory supplied by the browser. Unsaved text is local to the open editor. Discard releases the claim without modifying the previous copy.

Returning reconstructs the exact patch on the original baseline in a new independent directory, edits only the eligible files and publishes a new copy ID and digest atomically in the store. The old attempt and evidence remain immutable. The returned patch has no passing check. A new delegation must name both the acknowledged predecessor and the returned digest; the role sees the unverified snapshot in the work context and report. Revalidate at admission, use the new generation and recheck the combined result. Return does not launch a Worker, issue credentials, expose a shell or edit the registered source.

An expired grant for such a stopped attempt can be explicitly renewed for 30 minutes. Check the current snapshot, eligible checkout, same CLI version, active role, routing and limits. Compare the prior expiry, last run and digest at commit; never extend an active grant or silently substitute a target. Neither renewal nor opening the editor schedules follow-up work.

# Boundaries

[Channel grants](project-channels.md#unattended-development) share this executor. Stopped background work needs interactive renewal against retained evidence.

For external CLIs the working directory sets the starting location only. Native permissions can allow network access, shell commands, project code and files elsewhere. Use trusted installations and repositories. A CLI version pin cannot guarantee the account or permissions across attempts. Redeven’s offline sandbox verifies only the collected patch and cannot attest to other effects.

Direct CLI execution supports macOS and Linux. Direct Claude Code work also accepts registered non-Git directories with identity and tree checks. Reviewed deliveries require the macOS verifier at review and launch.

# Evidence

TestRediWorkerRepository covers a combined assignment with selected text, workspace rules, native edits, model binding and continuation across restart. REDEVEN_TEST_REDI_SANDBOX=1 enables TestRediWorkerSandboxCommand on a macOS host supporting native sandbox execution. It checks a reviewed copy, a terminal command, an untouched original and independent verification.

On macOS `REDEVEN_PROJECT_CODEX_TEST=subscription` opts into paid CLI inference. `TestProjectCodexSubscriptionProtocol` requires a plain readiness reply. `TestUnattendedParallelDevelopment` requires two concurrent, independently verified patches; the role model and channel ingress are controlled. Set `fixture` for loopback inference and mid-run revocation.

TestProjectHandoff, TestProjectExpiredDeliveryRenewal and TestProjectDeliveryScopeMigrationAndEvidence cover migration, restart, claims, returned copies, expiry, owner isolation and stale or failed verification. TestIsolatedProjectDeliveryWithInstalledCodex covers proposal routing without another model, concurrent work, interruption, continuation and unchanged sources.

Run pnpm run test:project-delivery with WebKit, REDEVEN_PROJECT_TEST_BINARY, REDEVEN_PROJECT_TEST_CODEX and native sandbox admission. Verify approval, live execution, receipt, acceptance, independent patch replay and explicit application to one of two clean Git repositories.

TestWorkerShellLaunch and TestWorkerShellRejectsChangedDirectoryAndProfilePath check command resolution, argument boundaries, startup isolation and working directory checks. TestWorkerCancelDrainsHelperBeforeClosingOutput, TestProjectWorkerAntigravityDelivery and TestProjectWorkerFlowerDelivery cover delegation, cancellation and terminal receipts. REDEVEN_TEST_HEADLESS_WORKERS=1 runs TestInstalledHeadlessWorkers with a loopback Claude provider and the unconfigured standalone Antigravity error path in empty homes.

REDEVEN_WORKER_TEST_AGENTS selects installed adapters with isolated loopback models, not personal subscriptions. TestInstalledPiPersistentDialogue checks concurrent CLI isolation and cancellation. TestInstalledWorkerNativeShell checks native OpenCode and Pi commands. TestInstalledWorkerReadOnlyProfile confirms that Codex retains its configured write denial. TestWorkerNativeHelperLifecycle checks shutdown and cancellation. TestProjectWorkerInstalledFlowerDelivery exercises native edits, native project guidance, process stop and terminal notices. The per-adapter RoleWorkContinuity tests check concurrent repositories, new-chat continuation, receipts and acceptance. TestProjectWorkItemConcurrentContinuation fences competing successors.
