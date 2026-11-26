---
type: Interaction Contract
title: Host application viewing, display and resource lifetime
tags: [applications, ui, desktop, runtime]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Runtime/native events own application facts; bootstrap and published SDK own viewing, geometry and immutable resources. Modes Automatic/Clarity first/Motion first/Save data persist through reload; same selection,locale/theme never reconnect. [Performance](../operations/host-application-performance.md) owns budgets.

# Contract

## Viewer state

Use [Flowersec transport](graphical-window-transport.md) for graphical state/picture/input. Reserve browser tab on initiating click and bind exact app through admission. Host deduplicates launch retry; closing pending tab cannot kill uncertain launch. No browser dependency on Desktop chrome/Node. Exit before first window fails; live slow process has no window timeout. Runtime restart loses bounded terminal records; reopen expired route from library. Only confirmed closure dismisses an established viewer.

## Picture settings ownership

Settings → Applications & Desktop is sole writer of user-scoped `config.json` `host_application_picture`. Viewers use one serialized no-store read, abort on pagehide and retain last confirmed mode/resolution/frame rate on failure. No local writer/import. Browser opener requires registered source, exact origin and viewer path. Desktop IPC requires exact window/frame/bootstrap and existing Env window. Opening settings cannot start Runtime.

## Display and native streams
Published compositor owns Wayland/Xwayland geometry,resize and bounded family/popups; Xpra uses selected v20/v21 client. Native chrome moves/maximizes/minimizes primary window. Missing paint/close request/transport proves no closure. Request source density for Clarity; quality/HTTPS cannot recover absent detail. [Certificates](../security/local-ui-network-exposure.md#certificates) owns trust: viewer never creates/trusts certs,changes protocol,restarts Runtime or downgrades TLS.

Published native library owns capture/regions/encoding/composition/cursor normalization. Retain complete cursor PNG/alpha/bounds/hotspot: longest<=24CSSpx,never enlarge small images. New shares use current resources without changing app identity; macOS keeps client system cursor. Only composed current pixels authorize input/ACK.

## Resources and compatibility

Pin Floe's immutable document/assets/digests/capabilities to authorized Xpra share. Combined Linux uses native canvas/frame/input/cursor. Xpra pre-client requires inherited Flowersec constructor. Retiring share revokes only its lookup. Compatible viewers reconnect; missing/corrupt/unsupported resources require preparation/Retry. Protocol <2 retains logical density with explanation. Reject unsupported controls without hiding pictures. Incompatible loaded modules require save/quit/reopen, never hot swap. Picture settings change only current attachment, not codec, executable or install. Native component/decoder share published SDK.

# Boundaries

App minimums,reserved OS shortcuts,inaccessible windows and browser dismissal limits remain authoritative. Digests cover real names/bytes,adapters/transformed worker URLs. Resource origins must name active authorized share,never CodeSpace/unrelated/expired/unknown origins; no old application-HTTP-tree fallback. [Application authority](host-applications.md) owns admission/termination and [input](host-application-input.md) owns delivery. Geometry/resource notices grant no exit or first-pixel evidence.

# Evidence

- `internal/codeapp/appserver/host_application_viewer/`: connection reconciliation, first-frame, terminal and geometry adapters.
- `internal/envapp/ui_src/src/ui/services/hostApplicationViewer.test.ts` and `macHostApplicationViewer.test.ts`: backend events, stale callbacks, first-pixel, pointer gestures and reconnect acceptance.
- `internal/codeapp/appserver/host_applications_test.go`: complete localized launch requests, owner-authorized terminal snapshots and retained state routes.

## Display

## Native streams

## Resources
