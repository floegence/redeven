---
type: Product Architecture
title: Project Worker repository development
tags: [projects, flower, workers, sandbox]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

One authorized Redi role invocation delegates one bounded assignment to one registered working tree. The CLI decides what to do; Redeven, not the CLI or a prompt, owns command execution and cancellation. This is local development, not a general-purpose host terminal.

# Contract

- The role sees eligible repository IDs and names from its own Project. The service resolves the ID again at dispatch, including filesystem permissions, restricted subroots, Project archival and role configuration. It refuses overlapping registrations, Environment state, nested Git repositories, mounted trees, special files and pre-existing hard-linked regular files. Reservation atomically checks both ID and canonical path. The CLI and each command start through a directory identity check. The active row and role inbox identify the selected repository.
- Codex uses ephemeral `exec` and the built-in OpenAI provider. Preserve `CODEX_HOME` for the CLI, including subscription tests. On macOS, 0.177.4 uses `respect_system_proxy` for the model client. Repository commands stay offline. Account-level guidance can still apply; user provider overrides, repository discovery, shell, MCP and extension tools are not the development authority. OpenCode uses standalone archived sessions and a deny-all tool policy. Pi disables tools, MCP, extensions, session files and project context. Use print for text only. On macOS keep one RPC process per attempt. Send the task once and only the newest observation thereafter. Require a matching prompt start, assistant stop and agent_settled. Reject tool requests, retries and unconfirmed answers; never replay on disconnect. The CLI owns authentication; the shell receives no tokens.
- In private storage the CLI receives the role, task and bounded untrusted observations. It returns one JSON command or final report per decision. Require valid OpenCode stream completion. Stop on malformed or oversized answers, exhausted budgets or lost observation. Retain commands and results in Redi; exit alone proves nothing.
- On macOS the executor starts each command in the selected Git root under a default-deny Seatbelt policy. Selected files and private scratch are writable; Git metadata and agent configuration directories are excluded. System runtime and toolchain paths have limited read/execute access. Command subprocesses have no network grant, user credentials, unrestricted home directory or global temp directory. Only the model client uses its account and provider network. Unsupported hosts do not get a general shell fallback.
- Bound time, output and command count. Sandboxed commands cannot escape the managed process group. Unconfirmed closure means unknown. Cancellation before settlement wins over exit zero; a bounded post-stop snapshot can preserve edits but never rerun checks. No reset or replay. See [receipts](project-workspaces.md).

## Single-work approval

A [reviewed brief](project-management.md#reviewed-development) binds the [selected Worker and model](project-worker-routing.md), CLI version and 30-minute deadline across attempts. Retrying a blocked review never launches work.

Only an authorized live delegation waits for admission. At most 64 tickets wait up to 90 seconds, in eligible arrival order, skipping Projects at capacity. Cancelling a queued ticket cannot stop an already launched process. Tickets are neither active runs nor restartable jobs. Recheck permissions, snapshot, version and scope after waiting. Reserve atomically under the Project concurrency limit (1–8, unknown outcomes count) and rolling 24-hour start limit (0 disables that limit). The device admits at most eight concurrent starts/runs. A budget failure does not try a different CLI.

Use the approved commit from an independent local Git directory. Clone without hard links, templates or submodule recursion under the Project store's `workspaces/<item>` directory. The working tree does not include uncommitted source edits. Commands run in this private copy, not the registered source. An observed interruption retains its partial diff. Continuation requires the previous attempt's matching snapshot, acknowledgment and a new authorized role action. Neither reopening nor a missing receipt triggers execution.

Require a verification command in the final answer or, only for approved copies, `verify_on_success` alongside a command. Exit zero submits directly; otherwise return the observation for a new decision. Apply the nonempty UTF-8 Git diff (binary-capable, ≤1 MiB) to a fresh baseline and rerun offline. Reject missing checks, failure or changed patches. Record patch, SHA-256, command, bounded output and exit per attempt. Show check facts and a preview. Compare the current copy to successful evidence before acceptance. This does not judge test adequacy or apply changes.

Applying the accepted patch to the original is a separate foreground write. Confirm the exact repository ID and path, base, latest verified run and digest. Verify the current private snapshot, clean source and `git apply --check`. Claim a unique unknown receipt before the effect, then mark it applied only on success. Reopening reads the receipt; an uncertain result never retries the write. Do not stage or commit.

## Stopped work and handoff

Schema 16 adds edit claims and renewal receipts. Only the authenticated owner with current full interactive access can claim the latest failed, cancelled or interrupted scoped attempt with retained changes. Stop a running Worker first. Unknown observation is never writable. A claim survives restart and excludes a successor reservation. The editor offers up to 32 changed regular UTF-8 files totaling 256 KiB. Paths come from the checked Git diff, not a directory supplied by the browser. Unsaved text is local to the open editor. Discard releases the claim without modifying the previous copy.

Returning reconstructs the exact patch on the original baseline in a new independent directory, edits only the eligible files and publishes a new copy ID and digest atomically in the store. The old attempt and evidence remain immutable. The returned patch has no passing check. A new delegation must name both the acknowledged predecessor and the returned digest; the role sees the unverified snapshot in the work context and report. Revalidate at admission, use the new generation and recheck the combined result. Return does not launch a Worker, issue credentials, expose a shell or edit the registered source.

An expired grant for such a stopped attempt can be explicitly renewed for 30 minutes. Check the current snapshot, eligible checkout, same CLI version, active role, routing and limits. Compare the prior expiry, last run and digest at commit; never extend an active grant or silently substitute a target. Neither renewal nor opening the editor schedules follow-up work.

# Boundaries

[Channel grants](project-channels.md#unattended-development) share this executor. Stopped background work needs interactive renewal against retained evidence. Never forward raw CLI stderr.

This profile targets offline development. Git commits, dependency downloads, access to neighboring checkouts, privileged services and arbitrary user-specific toolchains are not granted. Registered paths and the local machine are administered by the same trusted Environment owner: isolation from a concurrent external actor moving or relinking project files during a run is not attested. The CLI is installed trusted software, not a hostile executable made trustworthy by a version check. Linux has text-only adapters; Windows and Antigravity do not launch these jobs.

# Evidence

On macOS `REDEVEN_PROJECT_CODEX_TEST=subscription` opts into paid CLI inference. `TestProjectCodexSubscriptionProtocol` requires a no-command JSON result. `TestUnattendedParallelDevelopment` requires two concurrent, independently verified patches; the role model and channel ingress are controlled. Set `fixture` for loopback inference and mid-run revocation.

TestProjectHandoff, TestProjectExpiredDeliveryRenewal and TestProjectDeliveryScopeMigrationAndEvidence cover migration, restart, claims, returned copies, expiry, owner isolation and stale or failed verification. TestIsolatedProjectDeliveryWithInstalledCodex covers proposal routing without another model, concurrent work, interruption, continuation and unchanged sources.

Run pnpm run test:project-delivery with WebKit, REDEVEN_PROJECT_TEST_BINARY, REDEVEN_PROJECT_TEST_CODEX and native sandbox admission. Verify approval, live execution, receipt, acceptance, independent patch replay and explicit application to one of two clean Git repositories.

REDEVEN_WORKER_TEST_AGENTS selects installed adapters with isolated loopback models, not personal subscriptions. TestInstalledPiPersistentDialogue checks concurrent CLI isolation, cancellation and continuity, not repository access. TestProjectWorkerInstalledFlowerDelivery exercises native commands, sibling and Git write denial, process stop and terminal notices. The per-adapter RoleWorkContinuity tests check concurrent repositories, new-chat continuation, receipts and acceptance. TestProjectWorkItemConcurrentContinuation fences competing successors.
