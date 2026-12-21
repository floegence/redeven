---
type: Interaction Contract
title: Computer use safety pauses and user control
tags: [ai, computer-use, safety, takeover]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Floret owns questions, answers and continuation; Redeven owns authorized computer effects and private media. Answers pass unchanged without granting authority or replay. Password controls establish secret_input, not login intent. Existing explicit login consumers remain supported.

# Contract

## Operation facts and independent questions
Return assistance facts for password/one-time-code controls, secure native fields, missing permissions and explicit takeover. Allow reads within budget. Explain persistent failures without invented inspection steps.

NativeWindow maps foreground/window changes to `target_focus_changed`, disabled monitoring to `input_monitor_unavailable` and private control to `user_control`. Reuse canonical paused assistance. A fresh recovery observation clears the local latch and rechecks privacy/grants under Runtime control. Describe the state check without attributing user intent. Keep tool outcomes and show waiting only on questions.

## One canonical provenance resolver
Use `resolveComputerInputEvidence` alone. Titles, wording, addresses and refs grant nothing. Keep scoped setup acknowledgements bound to history.

## Answer, observe, continue or stop
Preserve question IDs, choices and editor. Setup failure allows retry, close, answer, Stop or switching threads. Keep controls process-local.

## Recover a browser connection
A thread keeps its selected target ID across Runtime restarts. An extension may retry the confirmed transport five times with increasing delays before relying on its periodic alarm. Discovery matches the browser library and native page identity. A match without a live executor requires reselection. Recheck identity, permissions and ownership at selection and observe before further input. Never repeat an uncertain effect or substitute a similar tab.

Show a browser settings link on a model question only when it explicitly cites a published browser failure in that turn. A later successful selection supersedes the failure. Keep the settings shortcut on the failed tool itself. An independent question never inherits a browser failure from its turn. Direct tool assistance uses the originating call. Opening settings or reconnecting cannot answer a question, grant access or choose a tab.

Keep model questions and their answer values intact even when they cite a failure. Show the text editor for required writing and reveal optional writing when the user chooses Other. Preserve drafts across settings and choice changes. Installation choices require explicit answers.

Only an unresolved tool request matching its own computer call in the same turn and run can offer a continuation. Require a single non-secret select response for connection or control. Bind the action to its question ID and value. Check the current request, page identity and permissions again before continuing. Ignore stale results after a prompt or thread change.

Built-in Chromium admission verifies the exact target and context. Retry only transient read-only page probes. Release failed directory connections and retain the failure stage, completed actions and cleanup outcome. Keep debugger details private.

# Boundaries

Full access retains site, app and foreground rules. Never save private viewer pixels.

# Evidence

- `redeven:internal/ai/computer_takeover.go` - Source.
- `redeven:internal/ai/computer_input_evidence_test.go` - Tests.
