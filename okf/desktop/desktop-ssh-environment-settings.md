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
Pair destination/port and authentication/optional name in [creation](desktop-environment-library.md#adding-an-environment). Suggest hosts on demand. Keep the next input reachable with unmatched text. Explain local password storage in password mode.

Order settings by name, connection, authentication, automatic status detection and advanced options. Align leading edges and stack by container width. Floe owns geometry/tabs. Keep settings title in the dialog and only Environment name on hosted resources.

# Boundaries

Use secret drafts and registration APIs to retain, replace or remove passwords. Deployment stays with Runtime lifecycle.

# Evidence

- `redeven:desktop/src/welcome/SSHEnvironmentSettingsForm.tsx` - Source.
- `redeven:desktop/src/welcome/SSHEnvironmentSettingsForm.client.test.tsx` - Tests.
