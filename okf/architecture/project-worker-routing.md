---
type: Product Architecture
title: Project task Worker routing and models
tags: [projects, flower, workers]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

The delegating role determines which authorized Worker handles new work. The Project can select a model per CLI independently of the role’s Redi model. [Development](project-worker-development.md) uses the CLI’s native tools in one authorized working tree. The role chooses an independent check for an approved copy.

# Contract

## Work without a checkout

Omit the repository at both item creation and delegation to use the built-in Redi Worker. Require ordinary full-access delegation authority. Never substitute for a fixed CLI, a scoped delivery or an unattended development grant. This is not an extra CLI or a synthetic process. Use the same admission, budget, cancellation, retained output and original-thread completion path. Show no PID. End the coordinating turn after dispatch; do not ask the model to poll.

Use a separate temporary Floret session with the role's model and context limits. Supply only the assignment, goal, criteria and explicitly selected [sources](project-sources.md); no transcript, SOUL, checkout or shell. Only explicit requests enable configured web tools or selected skills, MCP and plugin capabilities. Recheck live authority, thread binding and relevant extension selections at model and effect boundaries. Bound model requests to twelve, disable provider retries and never delegate recursively. On interruption report the outcome, not success.

## Selection

The schema 15 execution policy stores a Project default and optional role overrides. A Project lock is absolute. An allowed explicit Worker takes precedence over load ranking. Without an explicit choice, resolve the authorized development adapters and installed CLI identities for this repository. For the stored `auto` policy choose the fewest active Worker processes across all Projects on this runtime. Exclude waiting tickets. Break ties in the stable order Codex, OpenCode, Pi, Claude Code, Antigravity CLI. New managers start with these five Workers. Existing roles retain their saved authorizations. The `prefer` policy breaks minimum-load ties in favor of one Worker. A fixed selection never switches. Check the independent offline verifier separately for reviewed deliveries. A failed verifier never disqualifies a direct Worker or model query.

An instruction contains 1–280 Unicode code points, with nonblank text and no NUL or Worker ID field. For new work the role's dynamic Floret context includes the effective policy, authorized IDs common to the conversation and the current role, task modes, explicit Worker model IDs and active counts in this Project. Full access adds PATH presence using each CLI executable name, including `claude` and `agy`. Building context starts no processes. Read-only chats, reviewed items and continuations receive no new routing choice.

The role interprets the description within its ordinary turn and supplies one exact development ID as `worker_agent_id` to `worker_agent_delegate` or `project_prepare_delivery`. A missing choice stops before dispatch or preview. Validate the selected Worker and retain its ID without substitution. For other policies the runtime selects when the ID is omitted.

Pin the chosen ID and version at proposal creation for instruction routing. Recheck the version and policy on review. Polling, approval and dispatch of reviewed work keep the pin. A follow-up retains the acknowledged attempt's Worker and rejects a conflicting ID. Recheck the policy revision at reservation for direct work.

## Model discovery and binding

An interactive owner with read, write and execute access requests `POST /_redeven_proxy/api/projects/{id}/workers/{worker}/models` with a matching Project header. Require a live unarchived Project and an enabled role with this Worker. Use a private working directory, the Worker environment and bounded output and time. Return visible model IDs, deduplicated and sorted. Discovery starts no repository sandbox and performs no CLI version or tool qualification.

- Codex uses [App Server](https://developers.openai.com/codex/app-server/#list-models-modellist) over stdio. Initialize, follow `model/list` cursors and use visible model slugs. Pass the selected ID to `exec --model`.
- OpenCode lists qualified IDs via `models --standalone` and accepts the full ID with `run --model`. Reject unexpected output formats.
- Pi RPC `get_available_models` supplies provider and ID. Use RPC `set_model` and confirm the provider and ID before sending a prompt. The CLI flag can match partial names.
- [Antigravity CLI](https://antigravity.google/docs/cli/headless/#select-a-model-effort-or-agent) lists one slug and display label per row with `agy models`. Pass the exact slug via `--model`. By default launch standalone agy. Projects may set `antigravity_launcher` to `magpie` for [Magpie](https://github.com/yetone/magpie)'s public `magpie agy run` entry point. Only this Worker accepts a draft query override of `launcher=native` or `launcher=magpie`. Let the selected launcher manage providers and authentication. Never infer sign-in from failure, inspect private settings or retry through the other entry point.
- [Claude Code](https://code.claude.com/docs/en/model-config) uses the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript#query-object) `supportedModels()` method. The Environment asset build bundles the pinned SDK for Node.js into the Runtime. Run it on Node.js from PATH with the resolved local Claude executable, native settings sources, empty streaming input and no persisted session. Close after reading `ModelInfo.value`. Send no user turn. Discovery failure leaves existing selections intact. Pass a selected identifier or explicit alias via `--model` to the native CLI. Aliases resolve at launch.

Store explicit choices in `worker_models`. Review the exact `worker_model` separately from Redi’s `model_id`. Schema 21 adds one optional model record per item, bound transactionally at approval or the first direct reservation. A missing record on previously admitted work preserves the CLI default. An unattended grant derives the selected Worker model from the same checked policy revision. A continuation or renewal keeps the original choice. Validate the identifier and dispatch it directly to the selected CLI. The catalog is for discovery only. Let the CLI determine availability. No local allowlist, automatic substitution or retry on rejection.

# Boundaries

A routing description guides selection only. It grants no permissions and triggers no separate model request.

Never expose credentials, provider metadata or raw CLI errors. Listing models makes no inference request and cannot prove entitlement, remaining quota or the actual model behind a default.

# Evidence

TestProjectNativeWorkerWithoutRepository, TestProjectRoleExtensionsAtFlowerProvider and TestProjectManagerDispatchAtFlowerProvider cover routing, scoped inputs, cancellation and reporting.

TestProjectWorkerInstructions checks persistence, overrides, length and stale decisions. TestProjectRoleWorkerRoutingContext, TestProjectDelegationChoice and TestProjectPolicyRoutingInstruction check live inheritance, grant narrowing, explicit choices and continuity.

`TestWorkerAntigravityCatalog` and `TestWorkerModelProtocols` cover pagination, hidden models, exact IDs and invocation arguments. `TestInstalledWorkerModelCatalog` and `TestInstalledClaudeModelCatalog` check discovery against installed CLIs without inference. `TestInstalledAntigravityModelCatalog` compares IDs against the configured command with `REDEVEN_TEST_AGY_MODELS=native` or `magpie` and reports counts only. `TestWorkerCatalogTrustsOfficialVisibleModels` covers newly published IDs without compatibility probes. Installed role continuity tests check the requested model on every round. `TestProjectDeliveryScopeMigrationAndEvidence` and `TestProjectWorkItemConcurrentContinuation` check binding and retention across policy changes.
