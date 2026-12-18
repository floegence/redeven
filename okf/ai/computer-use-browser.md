---
type: Browser Integration Contract
title: Managed browsers and authorized Chrome tabs
tags: [ai, browser-use, chrome, profiles]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

ComputerUseRuntime shares one restricted executor across managed Chromium, explicit CDP and the Chrome extension. Connecting or creating a tab selects the conversation target. Approval Required binds target and URL without persisting origin permission.

# Contract

## Managed profiles
Both hosts use `/_redeven_proxy/api/browser/installation`. FloeBrowser owns one sandboxed Chromium group per profile with loopback Node CDP, profile-local basic storage and mock keychain. Start reuses ownership without selecting or creating pages. Create the default page on demand. Settings and inventory never launch. Fail on lost selection.

Stage, publish, select and observe. Only the owning helper generation may undo failed selection with the private operation and initial document. Retain changed pages, downloads, popups and uncertain handoffs. Exclude legacy helpers, restored pages, extension and CDP from rollback. Report creation ID, failure stage and cleanup. Verify closure against complete native inventory. Never kill groups on rollback. Release only control at run end.

Persist atomic receipts across restart, disable and recovery with invocation digest/nonce, generation, native ID and state. Omit URL/title. Keep ≤128 settled and block at 32 unresolved. Incomplete means unknown. Show available physical page/download counts. Explicit retention settles without input.

Runtime owns running/idle/stopped/failed. Recheck downloads and control on Stop. Reject during tasks, actions, private control or viewing. Close pages, keep logins/downloads and revoke before unlock. Queued work cannot restart or replace pages.

Probe each minute. Release after ten minutes without pages (including retained), downloads or owners. Ignore failed probes and passive reads for idle. Shutdown stops maintenance then owned groups by bounded graceful/TERM/KILL independent of helpers. Report failures.

Hold profile locks for owner lifetime. Reclaim obsolete owners only via atomic receipts matching owner and process PID/birth, executable and profile. Never kill by name. Pre-receipt spawn and uncatchable kill without restart remain limits. Helper launch is fixture-only.

## Input and observation
[Hit checks](computer-script-read-contract.md) require exact text quad and owner through shadows, overlays and OOPIFs. Blocked input reports action_executed:false. Reobserve viewport changes after preparation. Wait on rendered CSS. Titles never prove identity.

Fence captures before and after. Return capture/viewport_unstable without pixels on mismatch. Cancellation, document change and privacy take priority. Revoke subtree refs on frame replacement, all on root replacement, cancel or handback. Page-wide revisions fence DOM/AX publication.

Focus locator keys or use ui.key('PageDown') at AX roots. ELEMENT_NOT_ACTIONABLE focus/not_focusable rejects without dispatch or disconnect. Keep uncertain focus/ACK/release, stage, reason, prefix and observation demand. Map scrolled points to owning CDP document. Missing hit protocol returns TARGET_OBSERVATION_UNAVAILABLE at hit_test. Include non-overlay scrollbars, immutable actual-size transforms and scoped scroll center checks.

## Downloads
Before input take `browser.downloadCursor()` then sequentially call `waitForDownload({after:cursor})`, or use a known ID. Only SourceDownload identifies files. Exclude old files from bounded page memory. `AMBIGUOUS_DOWNLOAD` lists bounded exact candidates. No latest guessing, replay, CDP duplication or ledger.

`readDownload(id,{offset,limit})` returns Base64 and continuation. Retire streams on idle, cancel or disposal. `saveDownload(id)` copies ≤256 MiB to authorized scratch. Verify chunk offset/count/identity/total and clean partials. Guests cannot set paths. Deliver via file/terminal tools.

## Chrome extension and CDP
MV3 uses Native Messaging/chrome.debugger for the exact tab. Bounded webNavigation creation facts identify popup source. Ignore tab-group opener metadata for action provenance. Remote Linux uses remote managed browser/private desktop.

Recovery requests system browser candidates only, including the plugin selection check. Ordinary discovery still lists all sources. Snapshot live profiles without installation probes. Filter through the captured privacy owner outside the desktop connection lock. Reject changed owners, generations and disconnected clients. Failed inventory does not prove disconnection. Recheck the exact page before continuing.

Chrome launches the signed standalone relay on macOS and the Runtime CLI on Linux. Both use the same origin, private socket and protocol. Keep registration I/O and handshake writes outside the profile lock. Reserve capacity for pending acknowledgements within the 16-profile limit. Publish only after a successful ready write within the five-second handshake deadline. Shutdown interrupts pending writes.

# Boundaries

Drain internal cancellation before clearing its flag. Preserve `user_control`, private mode, permission and Stop barriers. Allow authorized same-target reads after drain. Uncertain writes stay terminal. Empty invalidated captures retain `observation_invalidated`/`needs_observation`. Reject inconsistent target/safety/frame payloads.

Use ordinary profile recovery. Private input cannot own another default profile. Passive sampling never launches. No forced reload or CSP rewrite per [design evidence](computer-use-design-evidence.md). Failures lacking identity cannot bind downloads. Generic unavailable events imply no global latch, name or time. Waits may time out.

# Evidence

- redeven:internal/ai/computer_extension_load_test.go covers stalled peers, capacity, shutdown and privacy changes. With Desktop restart qualification, set `REDEVEN_COMPUTER_CONNECTION_LOAD_SECONDS` to 1–180 for repeated real connections and concurrent status and inventory reads. Keep all samples in `load.jsonl`.

- redeven:internal/ai/computer_managed_browser.go; computer_browser_process_unix.go; computer_browser_management.go.
- Nov 2, macOS arm64/Chromium 153.0.8010.12: 100 cycles reaped all groups with keychain flags. Real checks: helper loss/hang, owner restart, idle release, retention, active-task denial, independent browser, sandbox and popups. Not Linux or uncatchable kill without restart. Git `282f5170020f` retains UI/locale counts. API tests fence authority, actions, fields and paths.
- redeven:internal/ai/computer_managed_browser_test.go; redeven:internal/ai/computer_extension.go.
- redeven:internal/ai/computer_managed_page_integration_test.go (100 failed selections with 23 retained target identities); redeven:internal/ai/computer_managed_page_sol_test.go (configured Sol, canonical creation and cleanup plus raw Chrome inventory, group/helper and port release). `REDEVEN_MANAGED_PAGE_REAL_IDLE=1` exercises the actual wall-clock maintenance interval.
