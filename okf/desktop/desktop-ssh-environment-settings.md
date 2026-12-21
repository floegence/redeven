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
In [creation](desktop-environment-library.md#adding-an-environment) pair destination/port and authentication/optional name. Suggest hosts on demand. Keep next input reachable on mismatch. Explain local password storage.

Order settings by name, connection, authentication, automatic status and advanced options. Align and stack by container width using Floe geometry/tabs. Show settings title only in dialog, Environment name on hosted resources.

# Boundaries

Use registration drafts to retain, replace or remove passwords. Runtime lifecycle owns deployment.

# Evidence

- `redeven:desktop/src/welcome/SSHEnvironmentSettingsForm.tsx` - Source.
- `redeven:desktop/src/welcome/SSHEnvironmentSettingsForm.client.test.tsx` - Tests.
