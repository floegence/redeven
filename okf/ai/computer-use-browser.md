---
type: Browser Integration Contract
title: Managed browsers and authorized Chrome tabs
tags: [ai, browser-use, chrome, profiles]
lifecycle: contract
reviewed_at: "2026-12-17"
---
# Summary

ComputerUseRuntime restricts managed Chromium, explicit CDP and Chrome extensions through one executor. Connecting or creating a tab selects it. Approval Required binds target and URL without saving origin permission. Settings and inventory never launch browsers.

# Contract

## Managed profiles
Both hosts use `/_redeven_proxy/api/browser/installation`. FloeBrowser runs one sandboxed group per profile with loopback Node CDP, local basic storage and mock keychain. Start reuses ownership without selecting or creating pages. Create defaults on demand. Lost selection fails.

Stage, publish, select and observe. Rollback requires owning helper generation, private operation and unchanged initial document. Exclude downloads, popups, uncertain handoffs, legacy helpers, restored pages, extension and CDP. Report creation ID, stage and cleanup. Verify closure via complete native inventory. Never kill groups on rollback. Release only control at run end.

Atomic receipts survive restart, disable and recovery. Keep invocation digest/nonce, generation, native ID and state without URL/title. Cap settled at 128 and block at 32 unresolved. Incomplete means unknown. Show known page/download counts. Explicit retention settles without input.

Runtime tracks running/idle/stopped/failed. Stop rechecks downloads/control, rejects tasks, actions, private control or viewing, closes pages, preserves logins/downloads and revokes before unlock. Queued work cannot restart or replace pages.

Probe each minute. Release after ten minutes without pages (including retained), downloads or owners. Failed probes and passive reads never reset idle. Shutdown stops maintenance then owned groups independently of helpers via bounded graceful/TERM/KILL. Report failures.

Lock profiles for owner lifetime. Reclaim only via atomic receipts matching owner and process PID/birth, executable and profile. Never kill by name. Pre-receipt spawn and uncatchable kill without restart remain limits. Helper launch is fixture-only.

## Input and observation
[Hit checks](computer-script-read-contract.md) require exact text quad and owner across shadows, overlays and OOPIFs. Blocked input reports action_executed:false. Reobserve viewport changes after preparation. Wait on rendered CSS. Titles cannot establish identity.

Fence captures on both sides. Mismatch returns capture/viewport_unstable without pixels. Cancellation, document change and privacy take priority. Revoke subtree refs on frame replacement and all refs on root replacement, cancel or handback. Page revisions fence DOM/AX publication.

Focus locator keys or use ui.key('PageDown') at AX roots. ELEMENT_NOT_ACTIONABLE focus/not_focusable prevents dispatch without disconnect. Keep focus/ACK/release uncertainty, stage, reason, prefix and observation demand. Map scrolled points to owning CDP document with non-overlay scrollbars, immutable actual-size transforms and scoped scroll centers. Missing hit protocol yields TARGET_OBSERVATION_UNAVAILABLE at hit_test.

## Downloads
Take `browser.downloadCursor()` before input then call `waitForDownload({after:cursor})` sequentially, or use a known ID. Only SourceDownload identifies files. Exclude old files from bounded page memory. `AMBIGUOUS_DOWNLOAD` lists bounded exact candidates. Never guess latest, replay, duplicate CDP or add a ledger.

`readDownload(id,{offset,limit})` returns Base64 and continuation. Retire idle, canceled or disposed streams. `saveDownload(id)` copies ≤256 MiB to authorized scratch. Verify chunk offset/count/identity/total and remove partials. Guests cannot set paths. Deliver via file/terminal tools.

## Chrome extension and CDP
MV3 uses Native Messaging/chrome.debugger for the exact tab. Trust bounded webNavigation creation facts for popup provenance. Ignore tab-group opener metadata. Remote Linux uses remote managed browser/private desktop.

Discovery lists all sources. Limit recovery and plugin selection to system browsers. Snapshot live profiles without probing installations. Filter via captured privacy owner outside desktop connection lock. Reject changed owners/generations and disconnected clients. Inventory failure cannot prove disconnect. Recheck page before continuation.

Chrome runs the signed macOS relay or Linux Runtime CLI with identical origin, private socket and protocol. Keep registration I/O and handshake writes outside profile lock. Pending ACKs count toward 16 profiles. Publish after successful ready write within five seconds. Shutdown interrupts pending writes.

# Boundaries

Drain internal cancellation before clearing its flag or allowing authorized same-target reads. Preserve `user_control`, privacy, permission and Stop barriers. Uncertain writes remain terminal. Empty invalidated captures retain `observation_invalidated`/`needs_observation`. Reject inconsistent target, safety or frame payloads.

Use ordinary profile recovery. Private input cannot own another default profile. Passive sampling never launches. [Design evidence](computer-use-design-evidence.md) excludes forced reloads and CSP rewrites. Unidentified failures cannot bind downloads. Generic unavailable events imply no global latch, name or time. Waits may expire.

# Evidence

- redeven:internal/ai/computer_extension_load_test.go covers peers, capacity, shutdown and privacy. For Desktop restart set `REDEVEN_COMPUTER_CONNECTION_LOAD_SECONDS` to 1–180 for repeated connections and concurrent status/inventory. Log all samples to `load.jsonl`.
- redeven:internal/ai/computer_managed_browser_test.go. Nov 2 macOS arm64/Chromium 153.0.8010.12 reaped groups in 100 cycles with keychain flags. Excludes Linux. Git `282f5170020f` and `072007763` retain UI/locale counts, source and cases.
- redeven:internal/ai/computer_managed_page_integration_test.go retained 23 identities across 100 failed selections. computer_managed_page_sol_test.go checks configured Sol creation/cleanup, Chrome inventory, group/helper and port release. `REDEVEN_MANAGED_PAGE_REAL_IDLE=1` exercises real idle time.
