#!/usr/bin/env python3
"""Preview or apply one offline Environment directory cleanup.

Each owner retains its verified resumable journal. No normal Runtime path reads
retired directories. Run while the selected Environment and services are stopped.
"""
import argparse
import json
from pathlib import Path
import sqlite3

import relocate_prerelease_storage as platform
import relocate_automation_workspaces as automation
import relocate_service_data as services


def relocate(state, apply=False, skills_source=None):
    operations = [('platform', lambda write: platform.relocate(state, skills_source, write))]
    for name, relative, owner in [('automation', 'apps/automation/workflows.sqlite', automation), ('services', 'apps/portforward/registry.sqlite', services)]:
        if (state / relative).exists():
            operations.append((name, lambda write, owner=owner: owner.relocate(state, write)))
    # Complete read-only validation before the first owner mutates anything.
    previews = {name: action(False) for name, action in operations}
    if not apply:
        return previews
    return {name: action(True) for name, action in operations}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-dir', type=Path, required=True)
    parser.add_argument('--skills-source', type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        print(json.dumps(relocate(args.state_dir, args.apply, args.skills_source), indent=2))
    except (ValueError, OSError, sqlite3.Error, KeyError) as error:
        parser.exit(1, f'Environment relocation stopped: {error}\n')
