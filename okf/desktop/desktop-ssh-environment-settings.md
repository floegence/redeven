---
type: Desktop Contract
title: Desktop SSH environment settings
tags: [desktop, environments, ssh, settings, interaction]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

SSH creation and editing share connection controls, canonical normalizers and the registration API. Advanced options group delivery, directory, release source and timeout. Users can enter a destination manually when host lookup fails. Errors preserve drafts. Registration owns connections and secrets.

# Contract

## SSH fields and validation
The [creation dialog](desktop-environment-library.md#adding-an-environment) pairs destination with port, and authentication with an optional name. Open host suggestions on demand. Free text without matches leaves the next input accessible. Password mode reveals local storage guidance.

The settings editor presents name, connection and authentication, automatic status detection, then advanced configuration. Common fields share a leading control edge. The editor container determines the stacked layout. Floe owns control geometry and tab interaction. The enclosing dialog owns the settings title, while a hosted resource shows only the environment name.

# Boundaries

Password retention, replacement and removal continue through the existing secret draft and registration APIs. These fields do not add another Runtime deployment or persistence owner.

# Evidence

- `redeven:desktop/src/welcome/SSHEnvironmentSettingsForm.tsx` - Source.
- `redeven:desktop/src/welcome/SSHEnvironmentSettingsForm.client.test.tsx` - Tests.
