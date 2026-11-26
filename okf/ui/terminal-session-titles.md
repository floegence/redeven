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

Titles default on for new groups/agent launches; Pi also defaults to its editable first-message fallback. Saved choices survive reopen. Manual names win; clearing reveals native name, enabled preview, window title or terminal name in that order. Start one CLI; budget optional metadata setup at 150 ms.

A nonempty manual edit may rename the verified local Claude session with official `rename_session`, via `python3` or absolute `REDEVEN_CLAUDE_SDK_PYTHON` with `claude-agent-sdk` installed. No auto-install, PTY input, model call or second session. Timeout, stale identity/editor or missing SDK preserves the Runtime label. Other CLIs keep native names.

Only Claude groups offer quota-backed naming, initially selected on choosing Claude. v9 preserves Claude choices and clears legacy Shell naming without disabling native titles; omission by older clients is not consent. Title-enabled local macOS/Linux Claude and shell sessions use a session plugin. Group changes govern future `UserPromptSubmit` only, without relaunch or replay. A fresh grant for the verified foreground conversation permits asynchronous tool-disabled, nonpersistent `claude -p` with bounded excerpt and CLI account/quota. Cache by profile and conversation; refine an opening title until a concrete topic, then stop. Native/manual names win. No global config, PTY or history change; failure/timeout leaves the terminal usable.

Direct Pi uses its per-launch extension; a shell invocation opts in with `pi --extension "$REDEVEN_PI_EXTENSION" --session <id>`. Shell observation binds a private or verified Claude record to live foreground group and local context revision; no shell previews. Title-enabled OpenCode uses 2.x `./tui`, respecting `OPENCODE_TUI_CONFIG`, ordered plugins/options and config directory; never replace unreadable settings. Read current route's native name; leaving releases it. Codex requests `thread-name` only for a default-configured launch; preserve explicit (even empty) settings. Shell CLIs own formatting. Floeterm exposes OSC 0/2 independent of screen text; release on exit, context change or empty title.

# Boundaries

Window titles are display text, not conversation identity. No observer parses screen text, strips separators, writes global settings or guesses a thread by directory or recency. Existing PTYs retain their launch settings. [Terminal session groups](terminal-session-groups.md) owns membership, assignments and view projection.

# Evidence

- redeven:internal/terminal/group_catalog.go
