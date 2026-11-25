---
type: UI Contract
title: Terminal session titles
tags: [ui, terminal, groups, activity, workbench]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

A terminal title follows the session across views and reconnects. A group chooses which title sources to enable for new launches; a user can override the displayed name without restarting the process. Native conversation names and quota-backed suggestions are scoped to a verified foreground conversation.

# Contract

New groups enable titles. Selecting an agent enables titles; Pi also selects its editable first-message fallback. Reopening a group preserves choices. Options apply to new sessions. Clearing a manual title restores automatic display without erasing a saved conversation name. Automatic labels prefer the native name, enabled preview, window title, then terminal name. The CLI starts once. Optional metadata setup has a 150 ms budget.

A nonempty manual edit also attempts to rename a verified local Claude conversation using the official Python Agent SDK's `rename_session`. The Runtime uses `python3` on its PATH, or `REDEVEN_CLAUDE_SDK_PYTHON` set to an absolute interpreter path with `claude-agent-sdk` installed in that environment. Nothing is installed automatically. A stale editor, changed foreground identity, missing SDK, or timeout leaves the Runtime label usable. No PTY input, model request or second Claude session is used. Other CLIs retain their own saved names.

Selecting Claude Code in the group editor preselects quota-backed naming for missing titles. Manage it under the group's existing More → Edit group menu; only Claude groups offer the checkbox. Saving an unchecked box keeps naming off; catalog v9 preserves existing Claude choices and clears legacy Shell naming without disabling native titles. Older clients that omit the permission do not enroll a group. On macOS and Linux, local Claude and shell terminals opened with title display enabled carry a session plugin. Changing naming in their current group takes effect without a relaunch: off skips the helper; on permits a future `UserPromptSubmit`, never replaying earlier messages. Even a one-word greeting can get a model-generated opening title. Later prompts may refine that title until the model identifies a concrete topic; a topic title needs no further naming calls. A fresh Runtime grant for the verified foreground conversation allows an async tool-disabled, nonpersistent `claude -p` call with a bounded prompt excerpt using the CLI's account and quota. The original PTY, Claude history and global configuration are unchanged. The Runtime caches the title and its opening/topic status by Claude profile and conversation ID; manual and native names win. Unsupported hooks, declined grants, quota errors and timeouts leave the terminal usable. No Flower configuration is involved.

Direct Pi uses its declared entrypoint and per-launch extension. In a title-enabled Redeven shell, `pi --extension "$REDEVEN_PI_EXTENSION" --session <id>` loads the same observer for that invocation. Plain `pi --session <id>` uses Pi's own configured extensions. Claude Code publishes verified interactive process records. OpenCode's TUI plugin reads the active session route and its native name, and clears the label on leaving the route. A preconfigured `OPENCODE_TUI_CONFIG` takes precedence. Shell observation binds a private record or verified Claude record to the live PTY foreground process group and local context revision. Shell previews are disabled.

Title-enabled OpenCode groups load the observer through the 2.x CLI-only `./tui` package interface, preserving the effective ordered plugin list, options and config directory. Unreadable settings are not replaced. A Codex group with default title settings requests `thread-name` for that launch only; explicit local title settings, including an empty list, are left alone. Shell-launched CLIs keep their own window formatting. Floeterm exposes OSC 0/2 independently of rendered text. A local shell title belongs to its current command and context; exit, context change or an empty title releases it.

# Boundaries

Window titles are display text, not conversation identity. No observer parses screen text, strips separators, writes global settings or guesses a thread by directory or recency. Existing PTYs retain their launch settings. [Terminal session groups](terminal-session-groups.md) owns membership, assignments and view projection.

# Evidence

- redeven:internal/terminal/group_catalog.go
