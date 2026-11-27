---
type: Browser Integration Contract
title: Managed browsers and authorized Chrome tabs
tags: [ai, browser-use, chrome, profiles]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

ComputerUseRuntime owns connection, authorization and control for managed Chromium, explicit CDP and Chrome extension through one restricted executor. Explicit Browser and desktop connection/tab creation selects the conversation target. Approval Required binds current target/URL; temporary URL authority never becomes saved origin permission.

# Contract

Settings and observation add no tool or opening path.

## Managed profiles
Both carriers use /_redeven_proxy/api/browser/installation. Default profiles create page one on demand; later selected-page loss fails explicitly.

Published FloeBrowser launches one sandboxed Chromium group per profile; Node attaches to loopback CDP. Keep profile-local basic credential storage/mock keychain, never personal keychains. Inventory never launches Chrome. Explicit Start reuses owner without creating or selecting a page.

Stage before publishing; commit selection before observation. Only the owning helper generation may undo failed selection with its private operation and initial document. Keep changed documents, downloads, popups and uncertain handoffs. Report confirmed creation ID, failure stage and cleanup separately; `closed` requires complete native directory absence. No new close rights for legacy helpers, restored pages, extension or external CDP. Run completion releases control, not pages.

Atomic profile receipts hold invocation digest/nonce, generation, native ID and state, never URLs/titles. Keep ≤128 settled records; 32 unresolved block creation. Incomplete after restart means unknown, not close. Show available physical page/download counts. Explicit retention settles unresolved records without native input. Stop rechecks downloads/control. Page rollback cannot kill process groups.

Explicit Stop confirms page closure, retaining sign-ins/downloads. Reject Stop during action/task/private-control/viewer ownership. Retire authority before releasing gates; queued work cannot restart/replace pages. Runtime owns running/idle/stopped/failed state.

One worker probes each minute. Release after ten minutes without pages, unfinished downloads or target owners. Retained pages count. Passive reads do not reset idle time; failed probes prove nothing.

Shutdown stops maintenance then closes owned groups (bounded graceful/TERM/KILL, helper-independent). Report failures; retain receipts on shutdown/disable/recovery. Lock profiles for owner lifetime. Atomic cleanup-only receipts bind PID/birth, executable, profile and owner PID/birth. Reclaim verified obsolete owners on Start; never kill by name. Limits: spawn before receipt, uncatchable kill without restart. Helper launch is fixture-only.

## Input and observation

Check visible, enabled, stable geometry and actual hit including ancestor/embedding overlays. Fixed text point must lie in exact source quad and hit containing element across frames/Shadow DOM. No substitute point/control. Blocked input reports `action_executed:false`; preparation that changed viewport needs fresh observation. Waits sample rendered CSS; titles prove no identity.

Fence same-document capture before and after; allow ≤1s read-only settle within budget, else `capture/viewport_unstable` without pixels. Cancel, document change and privacy latch win. Frame replacement revokes subtree, root replacement/cancel/handback all refs. Image/snapshot revisions are page-wide; recheck ref document after DOM/AX reads.

Locator keys need focusable element; AX roots use `ui.key('PageDown')`. Confirmed focus rejection is `ELEMENT_NOT_ACTIONABLE`, `focus/not_focusable`, with no key dispatch or connection retirement. Unknown focus/ACK/release stays uncertain. Preserve safe stage/reason, completed prefix and observation demand. Convert scrolled viewport coordinates into owning CDP document and check each OOPIF embedding. If hit-test protocol unavailable report `TARGET_OBSERVATION_UNAVAILABLE` at `hit_test`, never guessed coverage. Capture includes non-overlay scrollbars and immutable actual-size transform. Verify scoped scroll center hit.

## Downloads
Capture browser.downloadCursor() before input; sequential waitForDownload({after:cursor}) or exact known ID follows. Bounded page-local memory excludes old files; multiple arrivals are ambiguous. No replay/latest-file inference/durable ledger. Published SourceDownload alone writes identity; raw CDP cannot duplicate it. Same names remain distinct; AMBIGUOUS_DOWNLOAD includes bounded exact candidates.

readDownload(id,{offset,limit}) returns bounded base64/continuation; sequential chunks share a short-lived stream retired on cancel/idle/disposal. saveDownload(id) copies <=256MiB into task scratch with run authorization/partial cleanup and per-chunk offset/count/identity/total validation. Guests cannot choose paths; terminal/file tools process the returned path and deliver finals.

## Chrome extension and CDP
MV3 uses Native Messaging/chrome.debugger for the exact tab. Bounded webNavigation creation facts identify popup source; tab-group opener metadata is not action provenance. Remote Linux uses remote managed browser/private desktop, never silent local Chrome.

# Boundaries

Internal cancellation drains the operation before clearing its ephemeral flag; it never sets user_control or changes private mode/permission/Stop barriers. Drained reads permit authorized same-target reads; uncertain writes remain terminal. Invalidated captures without bytes/attachments retain observation_invalidated/needs_observation; inconsistent target/safety/frame payloads fail.

Recovery uses ordinary profile preparation; private input cannot own another default profile and passive sampling launches nothing. [Design evidence](computer-use-design-evidence.md) records public/installed-code comparisons; no forced reload/CSP rewriting. Pre-identity failure cannot bind guessed downloads. Generic unavailable events neither latch globally nor infer names/times; waits may time out until identity-bearing upstream failure exists.

# Evidence

- redeven:internal/ai/computer_managed_browser.go; computer_browser_process_unix.go; computer_browser_management.go.
- Nov 2, macOS arm64/Chromium 153.0.8010.12: 100 cycles reaped all groups with keychain flags. Real checks: helper loss/hang, owner restart, idle release, retention, active-task denial, independent browser, sandbox and popups. Not Linux or uncatchable kill without restart. Git `282f5170020f` retains UI/locale counts. API tests fence authority, actions, fields and paths.
- redeven:internal/ai/computer_managed_browser_test.go; redeven:internal/ai/computer_extension.go.
- redeven:internal/ai/computer_managed_page_integration_test.go (100 failed selections with 23 retained target identities); redeven:internal/ai/computer_managed_page_sol_test.go (configured Sol, canonical creation and cleanup plus raw Chrome inventory, group/helper and port release). `REDEVEN_MANAGED_PAGE_REAL_IDLE=1` exercises the actual wall-clock maintenance interval.
