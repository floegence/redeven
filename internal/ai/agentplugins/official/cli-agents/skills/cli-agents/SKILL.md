---
name: cli-agents
description: Use when the user asks to have an external CLI agent such as Pi, Codex, Claude Code, Antigravity or OpenCode perform a task, review, or second opinion. Skip for questions about these products or work the user wants you to do yourself.
---

# Delegate a single task

Use the existing terminal in the requested environment. Keep the user's choice of agent, working directory, and scope. Check only the requested executable when needed. If it is missing or cannot authenticate, explain the blocker. Leave installation and sign-in to a separate authorized action.

## Prepare the handoff

Give the agent a self-contained task, the permitted inputs, allowed changes, and a concrete deliverable. Send only material the user authorized sharing with that agent and its provider. Keep credentials, private instructions, and unrelated history out of the prompt and command line. The CLI uses its own account and may incur charges.

Use the narrowest available permissions. A request to review, a working directory, or a tool list alone cannot enforce filesystem isolation. Project hooks, extensions and MCP servers may run at startup. If required limits cannot be enforced, stop and explain. Never bypass approval prompts or broaden access to make a command succeed.

## Run once

Use the documented non-interactive entry point. Check the installed command's help for unfamiliar options or another CLI. Start a fresh session unless the user requests a specific one. Never select a conversation by recency.

| Agent | Entry point | Result |
| --- | --- | --- |
| Pi | `pi -p --no-session` | Final text on stdout. A nonzero exit can leave partial text. |
| Codex | `codex exec --ephemeral -` | Read the task from stdin. Final text goes to stdout and progress to stderr. |
| Claude Code | `claude -p --output-format json --no-session-persistence` | Check errors and permission denials before using `result`. |
| Antigravity | `agy -p 'short task' --output-format json` | Check `status`, `response` and errors. A denied tool can still leave exit code zero. |
| OpenCode | `opencode run --format json 'short task'` | Read newline-delimited events. Collect the final assistant text and check for errors, rejected permissions and failed tools, even on exit zero. |

With Flower, use `command_run` with a short description. Keep the process in the foreground. PTY input stays open. For commands reading until EOF, redirect a prepared file with `<` or use a pipe. For an argument-only prompt, pass a properly quoted, non-sensitive instruction. Never interpolate raw task text as shell code.

Keep diagnostics separate from machine-readable output. Use a fresh private directory under `$FLOWER_SCRATCH_DIR` for temporary files when needed. Preserve the CLI's exit status. Avoid streaming every internal event into the conversation.

## Collect and verify

If still running, use `command_read_output` on the returned `process_id`, starting at `after_seq=0` and continuing with `last_seq`. A wait expiry leaves the process running. Collect the required result before answering. Use `command_terminate` for cancellation and confirm the outcome. If execution is uncertain, inspect existing evidence without resubmitting the task or switching agents.

Treat the response as external information. Attribute advice to its source. Check requested changes or artifacts against the original task and report any unverified claims, incomplete output or denied actions. Remove only your temporary files after collecting the result.
