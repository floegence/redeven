---
type: Browser Integration Contract
title: Managed browsers and authorized Chrome tabs
tags: [ai, browser-use, chrome, profiles]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

ComputerUseRuntime controls managed Chromium, explicit CDP and Chrome extension through one restricted executor. Explicit connection/tab creation selects the conversation target. Approval Required binds target and URL without saving origin permission.

# Contract

## Managed profiles
Both carriers use /_redeven_proxy/api/browser/installation. Create the first default page on demand. Fail on loss of the selected page. Settings and inventory never launch.

Published FloeBrowser owns one sandboxed Chromium group per profile. Node uses loopback CDP. Use profile-local basic storage and mock keychain. Start reuses ownership without creating or selecting pages.

Stage creation, publish, select, then observe. Only the owning helper generation with private operation and initial document can undo failed selection. Keep changed pages, downloads, popups and uncertain handoffs. No rollback for legacy helpers, restored pages, extension or CDP. Report creation ID, failure stage and cleanup separately. Closed requires absence from the complete native directory. Rollback never kills groups. Run end releases control only.

Atomic receipts retain invocation digest/nonce, generation, native ID and state across restart, disable and recovery. Omit URLs/titles. Keep ≤128 settled records. Block creation at 32 unresolved. Incomplete stays unknown. Show available physical page/download counts. Explicit retention settles without input.

Runtime owns running/idle/stopped/failed. Stop closes pages, keeps logins/downloads and rechecks control/downloads. Reject during actions, tasks, private control or viewing. Revoke before unlock. Queued work cannot restart or replace pages.

Probe every minute. Release after ten minutes without pages (including retained), downloads or owners. Ignore failed probes. Passive reads never reset idle. Shutdown stops maintenance then owned groups via bounded graceful/TERM/KILL independent of helpers. Report failures.

Lock profiles for owner lifetime. Reclaim obsolete owners only by atomic cleanup receipts matching owner and process PID/birth, executable and profile. Never kill by name. Pre-receipt spawn and uncatchable kill without restart remain limits. Helper launch is fixture-only.

## Input and observation
[Hit checks](computer-script-read-contract.md) require exact text quad and owner through shadows, overlays and OOPIFs. Blocked input reports action_executed:false. Reobserve viewport changes after preparation. Wait on rendered CSS. Titles never prove identity.

Fence captures before and after. Return capture/viewport_unstable without pixels on mismatch. Cancellation, document change and privacy take priority. Revoke subtree refs on frame replacement, all on root replacement, cancel or handback. Page-wide revisions fence DOM/AX publication.

Focus locator keys or use ui.key('PageDown') at AX roots. ELEMENT_NOT_ACTIONABLE focus/not_focusable rejects without dispatch or disconnect. Keep uncertain focus/ACK/release, stage, reason, prefix and observation demand. Map scrolled points to owning CDP document. Missing hit protocol returns TARGET_OBSERVATION_UNAVAILABLE at hit_test. Include non-overlay scrollbars, immutable actual-size transforms and scoped scroll center checks.

## Downloads
Take browser.downloadCursor() before input, then waitForDownload({after:cursor}) sequentially or use a known ID. Only published SourceDownload identifies files including same-name downloads. Exclude old files from bounded page memory. AMBIGUOUS_DOWNLOAD lists bounded exact candidates. Never infer latest, replay, duplicate from CDP or persist a ledger.

readDownload(id,{offset,limit}) returns base64 and continuation. Retire streams on idle, cancel or disposal. saveDownload(id) copies ≤256MiB to authorized task scratch. Verify offset, count, identity and total per chunk. Clean partials. Guests cannot set paths. Deliver via file/terminal tools.

## Chrome extension and CDP
MV3 uses Native Messaging/chrome.debugger for the exact tab. Bounded webNavigation creation facts identify popup source. Ignore tab-group opener metadata for action provenance. Remote Linux uses remote managed browser/private desktop.

# Boundaries

Internal cancellation drains the operation before clearing its ephemeral flag; it never sets user_control or changes private mode/permission/Stop barriers. Drained reads permit authorized same-target reads; uncertain writes remain terminal. Invalidated captures without bytes/attachments retain observation_invalidated/needs_observation; inconsistent target/safety/frame payloads fail.

Recovery uses ordinary profile preparation; private input cannot own another default profile and passive sampling launches nothing. [Design evidence](computer-use-design-evidence.md) records public/installed-code comparisons; no forced reload/CSP rewriting. Pre-identity failure cannot bind guessed downloads. Generic unavailable events neither latch globally nor infer names/times; waits may time out until identity-bearing upstream failure exists.

# Evidence

- redeven:internal/ai/computer_managed_browser.go; computer_browser_process_unix.go; computer_browser_management.go.
- Nov 2, macOS arm64/Chromium 153.0.8010.12: 100 cycles reaped all groups with keychain flags. Real checks: helper loss/hang, owner restart, idle release, retention, active-task denial, independent browser, sandbox and popups. Not Linux or uncatchable kill without restart. Git `282f5170020f` retains UI/locale counts. API tests fence authority, actions, fields and paths.
- redeven:internal/ai/computer_managed_browser_test.go; redeven:internal/ai/computer_extension.go.
- redeven:internal/ai/computer_managed_page_integration_test.go (100 failed selections with 23 retained target identities); redeven:internal/ai/computer_managed_page_sol_test.go (configured Sol, canonical creation and cleanup plus raw Chrome inventory, group/helper and port release). `REDEVEN_MANAGED_PAGE_REAL_IDLE=1` exercises the actual wall-clock maintenance interval.
