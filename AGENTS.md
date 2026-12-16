# Redeven Repository Guide

Canonical repository rules. Keep this file within 100 lines, including headings and blank lines.

## Working Agreement

- Define the task scope, acceptance criteria, and non-goals before editing; diagnose from source contracts and reproducible evidence.
- The primary agent owns delivery. Subagents require explicit user instruction for the current task, except the mandatory documentation-cap cleanup below.
- Design for a polished professional SaaS experience: clear actions, accessible controls, responsive layouts, and stable interaction state.
- Never mark a selected item with a short vertical bar on its left edge, including a border, inset shadow, or pseudo-element. Use a subtle full-row fill and stronger label weight, with a distinct keyboard focus outline.
- Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.
- Shape AI behavior through prompts and structured contracts. Prefer one authoritative state, one owner, and one clear path; remove duplication instead of adding speculative abstractions, heuristics, or silent fallbacks.
- Preserve existing functionality and user data. Changing or bypassing an `IMPORTANT:` invariant requires explicit user confirmation; never hide a workaround.
- Communicate decisions, acceptance evidence, and remaining limitations concisely and plainly.

## Tool Design

- Tools stay general-purpose; results are clear and factual — observed facts, confirmed effects, explicit uncertainty.
- The LLM decides task-specific handling inside runtime-enforced permissions and safety limits. No hardcoded task decisions, no accumulating special-case rules.
- Recovery must not blindly replay uncertain effects, silently substitute targets, or widen the requested scope without authorization. Never infer retry safety from error wording alone.
- Human interaction only at a real authorization boundary, for user-only input, or on explicit instruction.
- Verify at the final model-visible and user-visible boundary.

## Git Workflow

- Develop in one task-owned worktree and named feature branch. Never develop on `main`; keep its worktree clean and use it only for fast-forward synchronization and final integration.
- Never modify another task's worktrees, branches, stashes, or runtimes. Do not create `backup/*` branches without explicit user instruction.
- Keep feature branches private; do not push them or create pull requests unless the user explicitly requests that collaboration path.
- From a clean feature worktree, fetch and `git rebase origin/main`; never merge main into features or features into each other.
- Resolve conflicts only in the feature worktree. Review both sides' substantive changes, preserve their intent, regenerate generated files, and never blindly use `--ours` or `--theirs`; abort if uncertain.
- Use English Conventional Commits: `<type>(<scope>): <summary>`, with lowercase type/scope and an imperative lowercase summary. Preserve meaningful commits; organize history inside the feature branch, never squash it during integration.
- Commit and PR text carries no AI attribution: no `Co-Authored-By: Claude`, no "Generated with Claude Code" footer. The human committer is the only author recorded.
- Before integration, fetch, rebase, inspect `git diff origin/main...HEAD`, and run affected checks; then update main with `pull --ff-only` and integrate with `git merge --ff-only <branch>`.
- Push the complete latest local `main` tip through its exact-tip pre-push gate; never partial-push main, update remote main through another branch, bypass checks, or forge validation results.
- Verify `main == origin/main` and the corresponding Actions result, then remove this task's worktree and branch. Resolve temporary stashes; never leave detached HEAD worktrees as a substitute for cleanup.

## Validation And Delivery

- Reproduce behavior bugs before changing production code; use a deterministic failing test or document the external blocker.
- During development and after conflict resolution, run focused checks for affected behavior and contracts; fix failures with the smallest corresponding check first.
- Pre-commit stays fast and staged-source-only. Main pre-push runs `scripts/check_final_integration.sh` once for the exact base and tip; earlier or pre-rebase evidence does not certify a changed tip.
- Ordinary CI stays bounded. Flower correctness and responsiveness, including the fixed ultra-long-thread opening/switching gate, remain product requirements; [long-thread qualification](okf/operations/flower-long-thread-gate.md) runs explicitly for acceptance, outside unified commit, integration and CI gates. Broad UI, Desktop, Docker, stress, packaging and native qualification also remain explicit.
- Use isolated task-owned ports, state, and processes for local debugging; identify the actual product target and verify cleanup. Follow [Desktop qualification](okf/desktop/desktop-test-lifecycle.md#choosing-a-launch-path) before declaring a Desktop test blocked or passed.
- `.node-version` is the single source of truth for the first-party Node.js toolchain; `go.mod` owns the Go toolchain. Do not add older-version fallbacks.

## Storage Paths

- Use the shared [storage layout](okf/architecture/storage-ownership.md). Resolve `StateRoot` from an explicit setting, then `REDEVEN_STATE_ROOT`, then `~/.redeven`. Never derive runtime paths from the source tree or launch directory.
- Keep device data under `StateRoot` and local Environment data under `StateDir` (`StateRoot/local-environment`). Separate persistent data, caches, logs and working files by owner and lifecycle.
- Scope managed workspaces by ID: each service instance and automation run owns its files; every Flower thread gets its own `StateDir/task-files/<ThreadID>/scratch`.
- Leave Desktop `userData`, OS/browser registrations and explicitly bound projects with their owners, outside Environment backup and cleanup. Migrate retired layouts once; never use them as runtime fallbacks.

## Ownership And Localization

- Consume published upstream artifacts; use the [ReDevPlugin host boundary](okf/architecture/redevplugin-boundary.md) for plugin integration. ReDevPlugin owns slug-only identity, author references, capability inspection and atomic installation grants; Redeven owns author-tool wiring, consent UI and exact-instance navigation. Shared UI, terminal, template-format and Floret mechanics belong to their owning repositories; Redeven implements thin product adapters.
- Never add sibling source imports, Go `replace`, local package links, or copied upstream implementations. Temporary debugging workspaces/overlays must be untracked, task-owned, and removed before committing or formal validation against published releases with `GOWORK=off`.
- Ship Flower-specific author recipes in Redeven's version-bound author tool. Reference the published method contract for declarations and grants. Keep the creation skill task-neutral and verify author workflows without a host source checkout.
- Redeven migrates only its own databases, automatically before service readiness, through contiguous atomic verified migrations. Preserve released lineages and user records; reject unsupported inputs unchanged and keep upstream stores opaque.
- Maintain repository content and commits in English; non-English belongs only to scoped localization resources, declared README translations, and language-sensitive fixtures.
- All product UI copy uses i18n keys. Every shipped locale has an explicit complete catalog with matching placeholders/plurals and fluent terminology; never silently inherit English or Simplified Chinese into Traditional Chinese.
- Preserve `Activity`, `Workbench`, and `Redeven Cloud`; localize generic AI model providers (`模型提供商` in `zh-CN`). Keep `Provider` technical, never the user-facing control-plane brand.
- README translations must mirror canonical `README.md` and `assets/readme/locales.json`; run the localization checker and its tests, preserving structure, literals, terminology, and synchronization hashes.

## Knowledge Maintenance

- `okf/` is the only maintained knowledge corpus. Consult [the OKF index](okf/index.md) and relevant concepts when additional context is needed.
- Update affected OKF contracts with architecture, protocol, permission, interaction, runtime, CI, or release changes; derive claims from current code, tests, and active contracts.
- Each concept answers one coherent question, begins with `# Summary`, separates contracts from evidence, and avoids duplicated ownership or stale implementation inventories. Target 8,000 body characters; split above 12,000 unless justified.
- Keep all authored OKF Markdown, including `index.md` and `log.md` but excluding generated `dist/`, below a 1,000,000 Unicode-character hard limit; target at most 900,000. Strict quality checks enforce the cap.
- Whenever the documentation cap is reached or exceeded, run a separate subagent review to remove obsolete content, correct inaccuracies and condense nonessential detail. Preserve active contracts and reduce authored OKF Markdown to at most 90% of the cap (900,000 characters) before integration.
- Every concept declares `lifecycle` and `reviewed_at`: `contract` is reviewed every 180 days, `active_evidence` every 90 days, and `retained_history` every 365 days with a concise `retention_reason`. Expired content must be revalidated, consolidated, or removed; do not add an OKF archive.
- After OKF edits, regenerate and commit all three `okf/dist/` bundle artifacts; run `scripts/okf/check_source_integrity.sh` and `scripts/build_okf_bundle.sh --verify-only`.
- Add domain rules to their owning OKF concept, not this file. Do not restore retired documentation trees or add a committed `.develop.md` or parallel rulebook.
