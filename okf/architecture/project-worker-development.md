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
- Codex uses ephemeral `exec` and the built-in OpenAI provider. Preserve `CODEX_HOME` for the CLI, including subscription tests. On macOS, 0.177.4 uses `respect_system_proxy` for the model client. Repository commands stay offline. Account-level guidance can still apply; user provider overrides, repository discovery, shell, MCP and extension tools are not the development authority. OpenCode uses standalone archived sessions and a deny-all tool policy. Pi uses noninteractive, sessionless print without built-in tools, MCP, extensions or project context. The CLI owns authentication; the shell receives no tokens.
- In private storage the CLI receives the role, task and bounded untrusted observations. It returns one JSON command or final report per decision. Require valid OpenCode stream completion. Stop on malformed or oversized answers, exhausted budgets or lost observation. Retain commands and results in Redi; exit alone proves nothing.
- On macOS the executor starts each command in the selected Git root under a default-deny Seatbelt policy. Selected files and private scratch are writable; Git metadata and agent configuration directories are excluded. System runtime and toolchain paths have limited read/execute access. Command subprocesses have no network grant, user credentials, unrestricted home directory or global temp directory. Only the model client uses its account and provider network. Unsupported hosts do not get a general shell fallback.
- Bound time, output and command count. Sandboxed commands cannot escape the managed process group. Unconfirmed closure means unknown. Cancellation before settlement wins over exit zero; a bounded post-stop snapshot can preserve edits but never rerun checks. No reset or replay. See [receipts](project-workspaces.md).

## Single-work approval

For a [reviewed brief](project-management.md#reviewed-development), resolve installed development adapters within the role selection. The schema 15 policy JSON stores automatic, preferred, fixed or instruction-based routing and optional role overrides. A Project pin is absolute. Honor a specified adapter; omission on continuation retains the previous one. Automatic and preferred routes minimize active load, favor the configured preference on ties and break remaining ties by stable ID. Never replace an unavailable pin. If no eligible route remains, distinguish a failed sandbox probe on an allowed candidate from a missing CLI. Retrying a blocked review never launches work. Probes do not attest accounts, quotas or models. Approval binds one CLI version and a 30-minute deadline across attempts.

An instruction contains 1–280 Unicode code points, with nonblank text and no NUL or Worker ID field. For a new unpinned delegation or concrete proposal, use the recipient role’s effective policy. Send one tool-free request to the current model with the rule, role and repository names, goal, checks, optional task and active counts for authorized, available development Workers. Treat task fields as data. Exclude chat history. Limit selection to 30 seconds and 512 output tokens. Require a completed answer naming one eligible ID. Abstention, model failure or invalid output stops selection. Only fixed settings enforce an exclusive target.

Resolve the instruction at proposal creation. Pin the result for review and verify version and policy on read. Never reroute on poll, approval, continuation or a reviewed dispatch. Check the policy revision again when reserving a newly routed Worker.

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

TestProjectWorkerInstructions checks persistence, overrides, length and stale decisions. TestProjectPolicyRoutingInstruction and TestProjectPolicyRoutingProvider verify candidate filtering, refusal, exact model selection and the loopback provider exchange.

On macOS `REDEVEN_PROJECT_CODEX_TEST=subscription` opts into paid CLI inference. `TestProjectCodexSubscriptionProtocol` requires a no-command JSON result. `TestUnattendedParallelDevelopment` requires two concurrent, independently verified patches; the role model and channel ingress are controlled. Set `fixture` for loopback inference and mid-run revocation.

`TestProjectHandoff` uses Git, restart, competing reservation, discard, invalid targets and a real returned copy. `TestProjectExpiredDeliveryRenewal` upgrades a version 15 database, checks owner and patch identity and refuses repeated extension.

`pnpm run test:project-delivery` requires macOS, WebKit, `REDEVEN_PROJECT_TEST_BINARY`, `REDEVEN_PROJECT_TEST_CODEX` and the product command sandbox. It signs in, links two Git repositories, approves scoped work, checks a live Worker, acknowledgment and acceptance, downloads the patch and repeats the regression on a fresh clone. Both originals must remain clean until explicit confirmation, which modifies only the target without staging or committing. Reopen the receipt. Both model endpoints are deterministic loopback fixtures, not online accounts or autonomous model judgment.

`TestIsolatedProjectDeliveryWithInstalledCodex` starts from ordinary approval-required conversations and checks one model-routed proposal and one explicit choice, concurrent work, interrupted continuation, role-visible evidence, exact admissions and unchanged sources. `TestProjectDeliveryWorkspace` checks patch round trips and stale evidence. `TestProjectDeliveryScopeMigrationAndEvidence` covers v13 data preservation, parallel scopes, version pinning, owner isolation and failed-check rejection by both role and manager.

`TestInstalledCodexRoleWorkContinuity`, `TestInstalledOpenCodeRoleWorkContinuity` and `TestInstalledPiRoleWorkContinuity` run separately on macOS (`REDEVEN_WORKER_TEST_AGENTS` selects the adapter). One role assigns two Git repositories concurrently. After a command interruption, a new chat receives only that item's evidence and finishes the edit. Tests check both loopback models for leaks, deny sibling reads and writes in both directions, independently rerun tests and verify exactly three runs, predecessor, receipts and acceptance. `TestProjectWorkItemConcurrentContinuation` separately checks competing successor reservations and rejects wrong-item, wrong-repository, stale and unreviewed acceptance requests.

`TestProjectWorkerInstalledFlowerDelivery` with `REDEVEN_WORKER_TEST_AGENTS=codex,opencode,pi` exercises the actual executables, two separately committed Git fixtures, the Projects store, Floret and the final model-visible receipt. It selects a repository different from the conversation directory, reads and changes tracked source, runs the repository test and independently checks its diff and result. Direct reads and writes to the sibling, writes via a symlink and Git metadata writes are negative controls. In-flight stop records a real test process ID and checks it no longer exists after receipt. Other scenarios cover normal completion, role cancel, user stop, Environment shutdown and model failure. CLI/provider exchanges use isolated test configuration and deterministic loopback models, not personal subscriptions or a test of model judgment. `TestDevelopmentWorkerProtocolAndRepositoryAdmission` covers malformed responses, shared inodes and nested repositories.
