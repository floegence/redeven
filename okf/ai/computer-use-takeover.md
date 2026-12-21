---
type: Interaction Contract
title: Computer use safety pauses and user control
tags: [ai, computer-use, safety, takeover]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Floret owns questions, answers and continuation. Redeven controls effects and private media. Forward answers unchanged. They confer no authority and never trigger replay. Keep questions independent of tool outcomes. Password fields signal secret_input. Preserve explicit login consumers.

# Contract

## Operation facts and independent questions
Report password, OTP, secure native fields, missing permissions and explicit takeover. Allow budgeted reads. Explain persistent failures without inventing checks.

NativeWindow maps foreground/window changes to `target_focus_changed`, disabled monitoring to `input_monitor_unavailable` and private control to `user_control`. Reuse canonical assistance. Fresh observation clears the latch and rechecks privacy/grants. Avoid intent inference. Show waiting only for questions.

## One canonical provenance resolver
Only `resolveComputerInputEvidence` resolves provenance. Titles, wording, addresses and refs grant nothing. Bind setup acknowledgements to history.

## Answer, observe, continue or stop
Keep controls process-local. Failed setup allows retry, close, answer, Stop or thread switch. Preserve questions, IDs, choices, values and drafts across settings or choice changes. Show required writing and optional writing on Other. Require explicit install answers.

## Recover a browser connection
Target IDs survive restart. Retry confirmed extension transport up to five times with backoff before periodic alarms. Match browser library and native page. Reselect on executor loss. Check identity, owner and grants, then observe before input. Never substitute tabs or replay uncertain effects.

Show a browser settings link on a model question only for an explicitly cited, published failure from that turn. A later successful selection supersedes it. Keep the failed tool's shortcut and bind direct assistance to its call. Settings and reconnection never answer a question, grant access or choose a tab.

Offer continuation only for unresolved requests matching their computer call, turn and run. Require one non-secret connection/control selection bound to question ID and value. Recheck request, page and grants. Ignore results after prompt or thread changes.

Built-in Chromium verifies exact target/context. Retry only transient read-only page probes. Release failed directory connections. Report stage, completed actions and cleanup without debugger details.

# Boundaries

Full access retains site, app and foreground rules. Never save private viewer pixels.

# Evidence

- `redeven:internal/ai/computer_takeover.go` - Source.
- `redeven:internal/ai/computer_input_evidence_test.go` - Tests.
