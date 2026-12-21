---
type: Verification Evidence
title: Media contention and native read qualification
tags: [ai, computer-use, testing, media, accessibility]
lifecycle: active_evidence
reviewed_at: "2026-11-01"
---
# Summary

Oct 28 on published Floret 7.88.0 covered media contention and native subtree loss. Configured Flash1017 cannot verify remote weights. Browser AX, native AX and AT-SPI share omission rules. Linux coverage used deterministic fixtures. Production model runs covered Chromium and AppKit.

# Contract

[Media retention](image-read-and-retention.md) holds writes until canceled scans settle. Incomplete scans forbid deletion. [Semantic reads](computer-use-semantics.md) report omissions and errors explicitly. Keep tools and base prompt unchanged. No site rules, replay or alternate signatures.

# Evidence

Fixtures reproduced write stalls, cancellation and missing truncation. Git `072007763` retains suite results, unrelated history timeout and prerequisite failures.

Production Service passed 31/36 strict tasks (248 requests, 217 activities, 35 errors including negatives). Contention 3/3 canceled scans and saved once. Failures included two missed transitions, wrong waits/value(), native JSON and browser parsing.

Allow only complete labeled objects/arrays without output repair. Parser-only supplements passed 4/6 with browser errors and native canonical_role/incomplete leaf. All disclosed subtree loss. Browser rows and native text/click/screenshots each passed 3/3.

# Boundaries

Production source/config/credential hashes held. No user thread resumed. Retain failures privately/in Git. Exclude general model/app/native, push, gate and remote CI claims.
