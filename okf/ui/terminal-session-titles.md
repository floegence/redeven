---
type: UI Contract
title: Terminal session titles
tags: [ui, terminal, groups, activity, workbench]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Terminal titles follow sessions across views and reconnects. Groups enable sources for future launches. Manual overrides need no restart. Native names and quota-backed suggestions require a verified foreground conversation. Existing PTYs retain launch settings.

# Contract

Enable titles for new groups/agents and editable first-message fallback for Pi. Restore saved choices. Prefer manual name, then native, enabled preview, window or terminal title after clearing. Start one CLI. Budget 150 ms for optional metadata.

Nonempty manual edits may rename verified local Claude sessions via official `rename_session` using `python3` or absolute `REDEVEN_CLAUDE_SDK_PYTHON` with `claude-agent-sdk`. Never auto-install, type, call models or start second sessions. On timeout, stale identity/editor or missing SDK retain Runtime label. Other CLIs retain native names.

Offer quota naming only for Claude, initially checked. v9 preserves Claude choices, clearing legacy Shell naming without disabling native titles. Omission grants nothing. Title-enabled local macOS/Linux Claude and shell sessions use a session plugin. Changes affect future `UserPromptSubmit` without relaunch/replay. Fresh foreground grant permits async tool-disabled nonpersistent `claude -p` with bounded excerpt and CLI account/quota. Cache per profile/conversation. Refine until concrete topic. Prefer native/manual names. Never change global config, PTY or history. Keep the terminal usable on failure/timeout.

Pi uses per-launch extension or explicit `pi --extension "$REDEVEN_PI_EXTENSION" --session <id>` in shell. Bind private/verified Claude shell record to foreground group and local context revision. No shell previews. Title-enabled OpenCode uses 2.x `./tui`, respecting `OPENCODE_TUI_CONFIG`, ordered plugins/options and config directory. Never overwrite unreadable settings. Use native route title until departure. Codex requests `thread-name` on default launch only. Preserve explicit empty settings. Shell CLIs own formatting. Floeterm exposes OSC 0/2 independently of screen text. Release on exit, context change or empty title.

# Boundaries

Window titles identify no conversation. Never parse screen text, strip separators, write global settings or infer thread from directory/recency. [Groups](terminal-session-groups.md) owns membership, assignment and projection.

# Evidence

- redeven:internal/terminal/group_catalog.go
