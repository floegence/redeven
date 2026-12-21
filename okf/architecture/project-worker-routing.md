---
type: Product Architecture
title: Project task Worker routing and models
tags: [projects, flower, workers]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

The delegating role determines which authorized Worker handles new work. The Project can select a model per Worker independently of the role’s Redi model. [Development](project-worker-development.md) uses the selected Worker in one authorized working tree. The role chooses an independent check for an approved copy.

# Contract

## Built-in Redi Worker

Redi is enabled by default for every role, including roles without a bound directory. New managers also start with the five CLI entries. Use one versioned list, `worker_agents`. An explicit selection replaces the list, including an empty selection. Omitting it on edit preserves the current list. A manager cannot restore Redi access the user has removed from an existing role.

Schema 24 adds `redi` once to every version of roles that have never listed it, including versions pinned by existing conversations. Preserve all choices for roles with recorded Redi access so a later revocation survives the upgrade. Leave CLI grants, routing and models unchanged. Check the intersection of the conversation and current role grants at admission, before further model requests and at effect boundaries.

Default routing context includes grant counts, a short checkout index and linked work summaries, not catalogs or retained output. Use `capability_lookup` for scoped checkout paths or eligible Redi extension keys, names, plugin provenance and MCP operation names. Pass an explicit `extensions` list of up to 16 distinct keys per assignment. No selection means no extensions. Reject bulk opt-in, stale keys and revoked references. Bind skills to source and content, servers to revision and tool set. Intersect pinned role grants with live grants before merging Project-wide selections. Recheck at admission, model and effect boundaries. Only the Worker receives selected instructions and tool schemas. CLI Workers use their own configuration, never the role SOUL or Redi extension grants.

A single assignment can combine a working directory and explicitly selected [sources](project-sources.md). The optional repository ID determines file and terminal access. Source references, configured web tools and approved role extensions require explicit selection. Reviewed deliveries stay within the approved copy and verification scope. For standalone work omit the repository on both opening and dispatch. Default to Redi for new standalone work. An explicitly selected, authorized CLI instead starts in a fresh temporary directory without Redi tools or source grants. The directory is not a sandbox. Remove it after confirmed group exit and directory identity checks. Missing permissions and incompatible pins stop the request.

Use [private Worker threads](project-workspaces.md#redi-membership). Supply the assignment, goal, criteria, selected resources and applicable workspace rules. Exclude the coordinator transcript and SOUL. Limit model requests to twelve per attempt, disable provider retries and recursive delegation. Share admission, budget, cancellation, retained output and originating role notification with other Workers. End the coordinating turn after dispatch. Never poll with the model.

## Selection

The schema 15 execution policy stores a Project default and optional role overrides. A Project lock is absolute. An allowed explicit Worker takes precedence over load ranking. Without an explicit choice, resolve the authorized development adapters and installed CLI identities for this repository. For the stored `auto` policy choose the fewest active Worker runs across all Projects on this runtime. Exclude waiting tickets. Break ties in the stable order Codex, OpenCode, Pi, Claude Code, Antigravity CLI, Redi. The `prefer` policy breaks minimum-load ties in favor of one Worker. A fixed selection never switches. Check the independent offline verifier separately for reviewed deliveries. A failed verifier never disqualifies a direct Worker or model query.

An instruction contains 1–280 Unicode code points, with nonblank text and no NUL or Worker ID field. For new work the role's dynamic Floret context includes the effective policy, authorized IDs common to the conversation and the current role, task modes, explicit Worker model IDs and active counts in this Project. A PATH lookup alone cannot identify shell functions or aliases. Defer availability checks to dispatch. Building context starts no processes. Read-only chats, reviewed items and continuations receive no new routing choice. Another request in the same role conversation can make its own choice.

The role interprets the description within its ordinary turn and supplies one exact development ID as `worker_agent_id` to `worker_start`, `worker_continue` or `project_prepare_delivery`. A missing choice stops before dispatch or preview. Validate the selected Worker and retain its ID without substitution. For other policies the runtime selects when the ID is omitted.

Pin the chosen ID and version at proposal creation for instruction routing. Recheck the version and policy on review. Polling, approval and dispatch of reviewed work keep the pin. A follow-up retains the acknowledged attempt's Worker and rejects a conflicting ID. Recheck the policy revision at reservation for direct work.

## Model discovery and binding

An interactive owner with read, write and execute access requests `POST /_redeven_proxy/api/projects/{id}/workers/{worker}/models` with a matching Project header. Require a live unarchived Project and an enabled role with this Worker. For external Workers use a private working directory, the Worker environment and bounded output and time. Return visible model IDs, deduplicated and sorted. Discovery starts no repository sandbox and performs no CLI version or tool qualification.

- Redi uses the authenticated Environment model directory. An empty choice follows the role at first direct dispatch or review. Pin the resolved ID on the work item for continuation. Resolve an explicit selection through the normal Redi provider and credential path.
- Codex uses [App Server](https://developers.openai.com/codex/app-server/#list-models-modellist) over stdio. Initialize, follow `model/list` cursors and use visible model slugs. Pass the selected ID to `exec --model`.
- OpenCode lists qualified IDs via `models --standalone` and accepts the full ID with `run --model`. Reject unexpected output formats.
- Pi RPC `get_available_models` supplies provider and ID. Use RPC `set_model` and confirm the provider and ID before sending a prompt. The CLI flag can match partial names.
- [Antigravity CLI](https://antigravity.google/docs/cli/headless/#select-a-model-effort-or-agent) lists one slug and display label per row with `agy models`. Pass the exact slug via `--model`. The Environment shell resolves the command. Leave provider selection and authentication to the CLI. Never infer sign-in from failure, inspect private settings or retry a different entry point.
- [Claude Code](https://code.claude.com/docs/en/model-config) uses the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript#query-object) `supportedModels()` method. The Environment asset build bundles the pinned SDK for Node.js into the Runtime. Run it on Node.js from PATH with native settings sources, empty streaming input and no persisted session. Use the SDK spawnClaudeCodeProcess hook to start the configured claude command through the same shell as delegation. Close after reading `ModelInfo.value`. Send no user turn. Discovery failure leaves existing selections intact. Pass a selected identifier or explicit alias via `--model` to the native CLI. Aliases resolve at launch.

Store explicit choices in `worker_models`. Review the exact `worker_model` separately from Redi’s `model_id`. Schema 21 adds one optional model record per item, bound transactionally at approval or the first direct reservation. A missing record on previously admitted work preserves the CLI default. An unattended grant derives the selected Worker model from the same checked policy revision. A continuation or renewal keeps the original choice. Validate the identifier and dispatch it directly to the selected CLI. The catalog is for discovery only. Let the CLI determine availability. No local allowlist, automatic substitution or retry on rejection.

## Return and recovery

Freeze the coordinating model and reasoning selection at admission. Floret identifies the original turn for an automatic host-work continuation. Use that selection even if the user changes the conversation model or sends another message. Validate current access and provider availability. Never silently substitute the new model for a missing or revoked selection. A failed summary never invalidates a retained attempt. A result read before failure remains available, even after receipt.

For a failed Project return, offer to summarize saved results with the current model. Send the displayed turn and run IDs plus `worker_report` containing `model_id` and `settings_revision` to the existing retry operation. Recheck ownership, role, settings and the failed continuation under the admission lock. Give this retry only `worker_result`; never reopen, delegate or accept work. Keep uncertain effects on the inspection path. Runtime receipt on the final page never accepts work.

# Boundaries

A routing description guides selection only. It grants no permissions and triggers no separate model request.

Never expose credentials, provider metadata or raw CLI errors. Listing models makes no inference request and cannot prove entitlement, remaining quota or the actual model behind a default.

# Evidence

TestProjectWorkerReturnModel checks retained reasoning. TestHostWorkMissingSelection checks that a missing dispatch model blocks substitution without losing the retry receipt. TestProjectWorkerReportRecovery and TestInstalledPiReportRecovery cover unavailable models, restart, narrower permissions, stale consent and one-attempt recovery. TestInstalledSharedConversation covers switching providers and chatting during concurrent edits and cross-conversation follow-up after interruption.

TestRediWorkerDefaultUpgrade, TestRediWorkerAccess, TestRediWorkerRepository, TestProjectNativeWorkerWithoutRepository, TestProjectRoleExtensionsAtFlowerProvider and TestProjectManagerDispatchAtFlowerProvider cover routing, scoped inputs, cancellation and reporting.

TestProjectWorkerInstructions checks persistence, overrides, length and stale decisions. TestProjectRoleWorkerRoutingContext, TestProjectDelegationChoice and TestProjectPolicyRoutingInstruction check live inheritance, grant narrowing, explicit choices and continuity.

`TestWorkerAntigravityCatalog` and `TestWorkerModelProtocols` cover pagination, hidden models, exact IDs and invocation arguments. `TestInstalledWorkerModelCatalog` and `TestInstalledClaudeModelCatalog` check discovery against installed CLIs without inference. `TestInstalledAntigravityModelCatalog` compares IDs against the configured command with `REDEVEN_TEST_AGY_MODELS=1` and reports counts only. `TestWorkerCatalogTrustsOfficialVisibleModels` covers newly published IDs without compatibility probes. Installed role continuity tests check the requested model on every round. `TestProjectDeliveryScopeMigrationAndEvidence` and `TestProjectWorkItemConcurrentContinuation` check binding and retention across policy changes.
