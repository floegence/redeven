---
type: Product Architecture
title: Project Worker repository development
tags: [projects, flower, workers, sandbox]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

One authorized Redi role invocation delegates one bounded assignment to one registered working tree. The CLI owns its conversation and tool decisions. Redeven grants bounded access to the selected repository, controls the attempt lifetime and verifies delivery evidence.

# Contract

- The role sees eligible repository IDs and names from its own Project. The service resolves the ID again at dispatch, including filesystem permissions, restricted subroots, Project archival and role configuration. It refuses overlapping registrations, Environment state, nested Git repositories, mounted trees, special files and pre-existing hard-linked regular files. Reservation atomically checks both ID and canonical path. The CLI and each command start through a directory identity check. The active row and role inbox identify the selected repository.
- Start one CLI process per attempt from a private directory. Send the role and assignment once. Never manufacture follow-up turns, interpret stdout as instructions, forward raw diagnostics or select a model by inspecting internal tools. The Worker owns authentication and provider requests. See [model binding](project-worker-routing.md).
- Grant repository access via the official MCP clients and the published MCP Go SDK. Each attempt gets a private loopback Streamable HTTP endpoint with a fresh bearer secret outside command arguments and prompts. Require the exact host and path. Reject browser origins. Serialize calls, check admission and live authority, and revoke access and drain commands before settlement. The server accepts only a command and optional verification intent. It never accepts repository paths or permission changes as parameters.
- Codex uses ephemeral `exec` with `CODEX_HOME` authentication, a minimal local read profile, no local tool network or inherited shell environment and a required authenticated [MCP server](https://developers.openai.com/codex/mcp/). OpenCode uses a standalone archived session with [policy](https://opencode.ai/docs/policies/) and permission grants limited to this workspace. Pi uses one sessionless RPC process with its built-in MCP client and a task-local configuration in the private directory. Limit MCP tools to the task server. Leave personal configuration untouched.
- Retain command observations independently from the final report. For Pi require a matching prompt start, assistant stop and settled event. For OpenCode require a complete final step. Intermediate tool events belong to the CLI. Report the live CLI PID through model and command phases without inventing a model round count. Stop on lost observation, cancellation or exhausted budgets.
- On macOS the executor starts each command in the selected Git root under a default-deny Seatbelt policy. Selected files and private scratch are writable; Git metadata and agent configuration directories are excluded. System runtime and toolchain paths have limited read/execute access. Command subprocesses have no network grant, user credentials, unrestricted home directory or global temp directory. Only the model client uses its account and provider network. Unsupported hosts do not get a general shell fallback.
- Bound time, output and command count. Sandboxed commands cannot escape the managed process group. Unconfirmed closure means unknown. Cancellation before settlement wins over exit zero; a bounded post-stop snapshot can preserve edits but never rerun checks. No reset or replay. See [receipts](project-workspaces.md).

## Single-work approval

A [reviewed brief](project-management.md#reviewed-development) binds the [selected Worker and model](project-worker-routing.md), CLI version and 30-minute deadline across attempts. Retrying a blocked review never launches work.

Only an authorized live delegation waits for admission. At most 64 tickets wait up to 90 seconds, in eligible arrival order, skipping Projects at capacity. Cancelling a queued ticket cannot stop an already launched process. Tickets are neither active runs nor restartable jobs. Recheck permissions, snapshot, version and scope after waiting. Reserve atomically under the Project concurrency limit (1–8, unknown outcomes count) and rolling 24-hour start limit (0 disables that limit). The device admits at most eight concurrent starts/runs. A budget failure does not try a different CLI.

Use the approved commit from an independent local Git directory. Clone without hard links, templates or submodule recursion under the Project store's `workspaces/<item>` directory. The working tree does not include uncommitted source edits. Commands run in this private copy, not the registered source. An observed interruption retains its partial diff. Continuation requires the previous attempt's matching snapshot, acknowledgment and a new authorized role action. Neither reopening nor a missing receipt triggers execution.

For approved copies the Worker marks its final workspace regression command with `verify=true`. Only a successful check can be replayed. A later workspace command invalidates that selection. Reject a missing check even when the CLI reports success. Apply the nonempty UTF-8 Git diff (binary-capable, ≤1 MiB) to a fresh baseline and rerun offline. Reject missing checks, failure or changed patches. Record patch, SHA-256, command, bounded output and exit per attempt. Show check facts and a preview. Compare the current copy to successful evidence before acceptance. This does not judge test adequacy or apply changes.

Applying the accepted patch to the original is a separate foreground write. Confirm the exact repository ID and path, base, latest verified run and digest. Verify the current private snapshot, clean source and `git apply --check`. Claim a unique unknown receipt before the effect, then mark it applied only on success. Reopening reads the receipt; an uncertain result never retries the write. Do not stage or commit.

## Stopped work and handoff

Schema 16 adds edit claims and renewal receipts. Only the authenticated owner with current full interactive access can claim the latest failed, cancelled or interrupted scoped attempt with retained changes. Stop a running Worker first. Unknown observation is never writable. A claim survives restart and excludes a successor reservation. The editor offers up to 32 changed regular UTF-8 files totaling 256 KiB. Paths come from the checked Git diff, not a directory supplied by the browser. Unsaved text is local to the open editor. Discard releases the claim without modifying the previous copy.

Returning reconstructs the exact patch on the original baseline in a new independent directory, edits only the eligible files and publishes a new copy ID and digest atomically in the store. The old attempt and evidence remain immutable. The returned patch has no passing check. A new delegation must name both the acknowledged predecessor and the returned digest; the role sees the unverified snapshot in the work context and report. Revalidate at admission, use the new generation and recheck the combined result. Return does not launch a Worker, issue credentials, expose a shell or edit the registered source.

An expired grant for such a stopped attempt can be explicitly renewed for 30 minutes. Check the current snapshot, eligible checkout, same CLI version, active role, routing and limits. Compare the prior expiry, last run and digest at commit; never extend an active grant or silently substitute a target. Neither renewal nor opening the editor schedules follow-up work.

# Boundaries

[Channel grants](project-channels.md#unattended-development) share this executor. Stopped background work needs interactive renewal against retained evidence. Never forward raw CLI stderr.

This profile targets offline development. Git commits, dependency downloads, access to neighboring checkouts, privileged services and arbitrary user-specific toolchains are not granted. Registered paths and the local machine are administered by the same trusted Environment owner: isolation from a concurrent external actor moving or relinking project files during a run is not attested. The CLI is installed trusted software, not a hostile executable made trustworthy by a version check. Linux has text-only adapters; Windows and Antigravity do not launch these jobs.

# Evidence

On macOS `REDEVEN_PROJECT_CODEX_TEST=subscription` opts into paid CLI inference. `TestProjectCodexSubscriptionProtocol` requires a plain readiness reply. `TestUnattendedParallelDevelopment` requires two concurrent, independently verified patches; the role model and channel ingress are controlled. Set `fixture` for loopback inference and mid-run revocation.

TestProjectHandoff, TestProjectExpiredDeliveryRenewal and TestProjectDeliveryScopeMigrationAndEvidence cover migration, restart, claims, returned copies, expiry, owner isolation and stale or failed verification. TestIsolatedProjectDeliveryWithInstalledCodex covers proposal routing without another model, concurrent work, interruption, continuation and unchanged sources.

Run pnpm run test:project-delivery with WebKit, REDEVEN_PROJECT_TEST_BINARY, REDEVEN_PROJECT_TEST_CODEX and native sandbox admission. Verify approval, live execution, receipt, acceptance, independent patch replay and explicit application to one of two clean Git repositories.

REDEVEN_WORKER_TEST_AGENTS selects installed adapters with isolated loopback models, not personal subscriptions. TestInstalledPiPersistentDialogue checks concurrent CLI isolation and cancellation. TestInstalledWorkerWorkspaceRevoked verifies the denial reaches each real CLI without an edit. TestProjectWorkerInstalledFlowerDelivery exercises native commands, sibling and Git write denial, process stop and terminal notices. The per-adapter RoleWorkContinuity tests check concurrent repositories, new-chat continuation, receipts and acceptance. TestProjectWorkItemConcurrentContinuation fences competing successors.
