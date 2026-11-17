---
name: redeven-environment
description: Use when a task requires inspecting or operating a configured Redeven environment, including status, lifecycle operations, and OS-level diagnostics.
---

# Redeven Environment

Use this skill for configured Redeven environments. Ordinary local file and shell
tasks use the current working environment.
Computer Use and Browser Use setup, connection, permission, and takeover states
belong to the Computer Use Runtime. Those states must not activate this skill
or invoke the CLI to create or repair a browser or desktop executor.

## Core Rules

- The Desktop/Runtime host provides `REDEVEN_CLI_PATH`, an absolute path to the
  bundled CLI that matches the running Runtime. Invoke that path directly; do
  not call a bare `redeven` command or search the system PATH. If the variable
  is missing or unusable, report `CLI_UNAVAILABLE` and stop the diagnostic.
- Use `"$REDEVEN_CLI_PATH" env ... --json` for environment status and lifecycle requests: list, resolve, status, diagnose, start, stop, restart, and update.
- Use `"$REDEVEN_CLI_PATH" targets exec ... --json` for arbitrary OS-level diagnostics on a Redeven target. Choose the OS command from the target facts and command output; do not expect Redeven to provide a dedicated subcommand for every diagnostic.
- If a Redeven command returns unsupported, unavailable, or blocked, explain the structured result and next product action. Do not invent lower-level Docker, SSH, systemd, launchctl, or process-manager workarounds.
- Use the request's selected `target_id` (or `selected_target_id`). Use `env list` and `env resolve` to discover configured targets when needed. A new selection replaces the previous target; follow-ups retain the established target.
- Use `current` for local environment management when no other target applies. If a target cannot be resolved or operated, report the failure and next action; never substitute a local diagnostic.
- Attribute results to the target confirmed by the command's `target_id` and `execution_location`. Explain the outcome using the environment's name; include technical identifiers only when needed to resolve ambiguity or diagnose a failure.

## Status and Lifecycle

Prefer these commands:

```sh
"$REDEVEN_CLI_PATH" env status --target <target> --json
"$REDEVEN_CLI_PATH" env diagnose --target <target> --json
"$REDEVEN_CLI_PATH" env start --target <target> --json
"$REDEVEN_CLI_PATH" env stop --target <target> --json
"$REDEVEN_CLI_PATH" env restart --target <target> --json
"$REDEVEN_CLI_PATH" env update --target <target> --json
```

Use `supported`, `reason_code`, operation `availability`, `performed`, and `next_actions` to distinguish available actions, confirmed effects, and failures.

## Target Diagnostics

For target OS facts such as current time, uptime, kernel, disk, process, package manager, or service status, use:

```sh
"$REDEVEN_CLI_PATH" targets exec --target <target> --command '<agent-selected command>' --json
```

The result must confirm the expected target before its output can establish that
environment's OS facts. An unavailable command or uncertain result does not
establish those facts.
