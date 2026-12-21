---
type: Release Contract
title: CI and release gates
tags: [release, ci, quality, okf]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Focused checks precede staged pre-commit and exact-tip main admission. Long-thread/browser/Electron/broad UI/Docker/native/stress remain explicit. Release requires authenticated artifacts and exact-main tags. Staged notices use index snapshot/installed metadata/cached exact Go with GOTOOLCHAIN=local, no network/index rewrite.

# Contract

Desktop changes require exact-main preload contracts. A reviewed macOS launcher can wrap child groups in an extra fingerprinted storage profile. Exempt only fixed preload so Electron initializes its sandbox. Preserve OS restrictions, command and exit checks.

## Checks
`quick_ci_policy` checks AGENTS workflow/100-line cap. Pre-commit covers staged locales, hygiene, notices and viewer bytes. Ordinary CI runs one bounded source job. Run `check_final_integration.sh` once per clean rebased base/tip. Require pushed main tip, fast-forward ancestry and no unpublished merges. Fingerprint tools/inputs except variable macOS MANPATH. Real hooks test identity. Report all format faults and require clean generation.

Select Center, Desktop and Env UI independently from all changed paths. Main checks full notices with `GOWORK=off`, dev startup skips. Match Floe notices to manifests/locks. Validate staged viewer source/locks without installation or generation. `buildHostApplicationAppearance.mjs` generates.

Only scheduled CodeQL skips unchanged main after successful scheduled scan. Scan on lookup failure or manual trigger. Review source/locks and document exact dismissal authority/inputs. Unavailable or failed scans preclude clean results. Actions pins and Node24 are independent.

## Build
`go.mod` pins Go, `.node-version` pins Node. Align gates, engines and README. On runners install `.corepack-version` and enable pnpm only. Run from the owning package. Keep Desktop release `npm ci`. Desktop allows Electron/esbuild lifecycle only; ignores electron-winstaller for internal NSIS. Dependency changes regenerate notices. README locales preserve structure/terms/hash; images have actual Runtime/shared provenance/localized alt. Hygiene permits exact root public URLs only, not variants/copied implementations. Commit three OKF artifacts.

Build UI before Go embeds. Env checkout lock covers cleanup/typecheck/Vite/budgets/compression; worktrees independent. build_assets cannot compress unlocked/missing output. Runtime Linux/Darwin amd64/arm64 uses published cgo/floeterm_native; untagged attachment rejects. Bash3.2 argument contracts tested; native execution remains explicit.

## Qualification/security
Local exact-main pre-push runs the [Redi gate](../../scripts/check_flower_history_local.sh) for [historical upgrade and single-thread isolation](../ai/flower-upgrade-compatibility.md) and [reply continuity](../ui/flower-message-appearance.md#completed-assistant-answers) in Chromium. Actions only checks fixture provenance. Use fresh canonical headless carriers per [dependency contract](../architecture/env-app-upstream-web-dependencies.md). Floe tests use real client/browser except declared boundaries. Preserve geometry and after-paint focus. PDF drag restores temporary scale.

[Desktop lifecycle](../desktop/desktop-test-lifecycle.md) owns isolated preload/session/work paths and exact process-group/Windows-tree cleanup. External SIGKILL fails. Pinned Electron AMFI/signal failures are environmental: never resign or change trust/deps. Internal Windows qualification uses exact origin/main, Linux Runtime/two owned WSL distros and install/Start/Bridge/external-stop/Retry/Update/exact Stop before unsigned NSIS; unregister only owned distros.

Read/hash/use manifests/logs/source/pins/keys/credentials through one no-follow descriptor with inode checks. Computer proxy allows fixed Responses POST only; terminal TLS exceptions require isolated CA. Bounded one-line diagnostics/synthetic data/quoted SSH grant no authority. Secret scan skips dependency caches, not native/product build files.

## Release
Use full history and one previous release for compatibility and notes including Sparkle. For missing v0.13.12, `scripts/release_baselines.json` pins [published run](https://github.com/floegence/redeven/actions/runs/36660970629) identity, reviewed tree, version and reachable ancestor for changes/compare links. Verify existing tags against publication. Never recreate tags or infer note ranges.

Failed builds consume tags. To skip one, pin run and tagged commit. Verify identity, ancestry, completed workflow failure and absent GitHub Release. Embedded UI/Desktop TypeScript and bundling allow 6 GiB Node old space.

Center shares tag only. Check/build UI from `desktop/` with frozen pnpm. Collect both static Linux amd64/arm64 archives only with exact identity, UI, licenses, templates and same-commit digest receipts. Checksum/read back both. [Deployment](../operations/web-center-deployment.md) owns operation and separate soak/device acceptance.

Apply [artifact](redevplugin-release-gates.md) and [integration](plugin-integration-gates.md) gates. Pin Cosign. Frozen Env deps stage Playwright/QuickJS without browser download. Updater/Electron rebuild share tar 8-compatible node-gyp. Locally install checksum-bound Electron header fixtures via loopback into cold cache. Bash 3.2/Linux traps retain staging and failure.

Protected `redeven-release` holds signing, notarization, Sparkle and Team secrets. Serve feed/key over credential-free HTTPS. Darwin Runtime and Desktop jobs each import Developer ID before Desktop Access staging. Sign helper and app with that job's configured identity. Verify App/framework/bridge/DMG target, Team, hardening and notarization plus App ticket/distribution. Require Accepted and stapled DMG before receipt/feed. Stable emits two signed non-delta appcasts with notes and deletes temporary keys. Reject prerelease feeds. Match Linux feed to target. Sign/read back installer, feeds and notes. [Installer](self-contained-installer.md) owns activation/promotion.

# Boundaries

CI certifies validated pushed tip only. No unreleased/sibling/internal-Floret/host-schema access, partial evidence or mutable config as provenance. Checked-in contracts own compatibility, not release-note conditionals. Regenerate owner contracts/locks/assets. Ignore screenshots/Vitest/.cache evidence; track source fixtures.

# Evidence

- `redeven:.githooks/pre-commit`, `redeven:.githooks/pre-push`
- `redeven:.github/workflows/codeql.yml`
