---
type: Product Architecture
title: Project task Worker routing and models
tags: [projects, flower, workers]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

The delegating role determines which authorized Worker handles new work. The Project can select a model per Worker independently of the role’s Redi model. [Development](project-worker-development.md) retains its existing command authority and sandbox.

# Contract

## Selection

The schema 15 execution policy stores a Project default and optional role overrides. A Project lock is absolute. An allowed explicit Worker takes precedence over load ranking. Without an explicit choice, resolve authorized development adapters for this repository, supported versions and sandbox readiness. For the stored `auto` policy choose the fewest active Worker processes across all Projects on this runtime. Exclude waiting tickets. Break ties in ascending ID order (Codex, OpenCode, Pi). The `prefer` policy breaks minimum-load ties in favor of one Worker. A fixed selection never switches. If no candidate remains, distinguish a failed sandbox probe from an unavailable adapter.

An instruction contains 1–280 Unicode code points, with nonblank text and no NUL or Worker ID field. For new work the role's dynamic Floret context includes the effective policy, authorized IDs common to the conversation and the current role, task modes, explicit Worker model IDs and active counts in this Project. Full access adds PATH presence for development CLIs. Building context starts no processes. Read-only chats, reviewed items and continuations receive no new routing choice.

The role interprets the description within its ordinary turn and supplies one exact development ID as `worker_agent_id` to `worker_agent_delegate` or `project_prepare_delivery`. A description guides selection only. It grants no permissions and triggers no separate model request. A missing choice stops before dispatch or preview. Validate the selected Worker and retain its ID without substitution. For other policies the runtime selects when the ID is omitted. Explicit requests for distinct non-development capabilities still require authorization.

Pin the chosen ID and version at proposal creation for instruction routing. Recheck the version and policy on review. Polling, approval and dispatch of reviewed work keep the pin. A follow-up retains the acknowledged attempt's Worker and rejects a conflicting ID. Recheck the policy revision at reservation for direct work.

## Model discovery and binding

An interactive owner with read, write and execute access requests `POST /_redeven_proxy/api/projects/{id}/workers/{worker}/models` with a matching Project header. Require a live unarchived Project and an enabled role with this Worker. Use a private working directory, the Worker environment and bounded output and time. Return exact compatible identifiers only. Never expose credentials, provider metadata or raw CLI errors. Directory access makes no inference request and cannot prove entitlement, remaining quota or the actual model behind a default.

- Codex uses [App Server](https://developers.openai.com/codex/app-server/#list-models-modellist) over stdio. Initialize, follow `model/list` cursors and use visible model slugs. Intersect with CLI/model pairs verified to send no native tools. The catalog omits that capability. GPT-5.5 advertises a patch tool on both qualified CLI versions. Run `exec --model` with the existing restrictions.
- OpenCode lists qualified IDs via `models --standalone` and accepts the full ID with `run --model`. Reject unexpected output formats.
- Pi RPC `get_available_models` supplies provider and ID. Pass both explicitly via `--provider` and `--model`. Keep session, extension and tool restrictions during discovery.

Store explicit choices in `worker_models`. Review the exact `worker_model` separately from Redi’s `model_id`. Schema 21 adds one optional model record per item, bound transactionally at approval or the first direct reservation. A missing record on previously admitted work preserves the CLI default. An unattended grant derives the selected Worker model from the same checked policy revision. A continuation or renewal keeps the original choice. Check explicit catalog membership before each start and stop on a missing or incompatible model. Never substitute a model or a Worker on that failure.

# Evidence

TestProjectWorkerInstructions checks persistence, overrides, length and stale decisions. TestProjectRoleWorkerRoutingContext, TestProjectDelegationChoice and TestProjectPolicyRoutingInstruction check live inheritance, grant narrowing, explicit choices and continuity.

`TestWorkerModelProtocols` covers pagination, hidden models, exact IDs and invocation arguments. `TestInstalledWorkerModelCatalog` checks discovery against isolated CLI fixtures. `TestInstalledCodexModelTools` checks the actual request for each offered model against a loopback provider. Installed role continuity tests check the requested model on every round. `TestProjectDeliveryScopeMigrationAndEvidence` and `TestProjectWorkItemConcurrentContinuation` check binding and retention across policy changes.
