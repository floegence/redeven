#!/usr/bin/env python3
"""One-time offline move from family data roots to service instance data roots.

The stopped Runtime lease and a SQLite write transaction exclude product writers.
Only exact product bindings change; templates, workspaces and process receipts are
preserved. A durable journal fences service startup across rename/commit crashes.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3

from relocate_prerelease_storage import fingerprint, mkdir_durable, offline_lock, save, sync_dir
from relocate_automation_workspaces import inspect_ancestors, real_directory, source_inventory

JOURNAL = 'data-relocation.json'
IDENTITY = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}')


def digest(raw):
    return hashlib.sha256(raw.encode()).hexdigest()


def connect(state, write=False):
    path = state / 'apps/portforward/registry.sqlite'
    inspect_ancestors(path)
    if not path.is_file() or path.stat().st_nlink != 1:
        raise ValueError('unique service registry required')
    db = sqlite3.connect(path.as_uri() + ('?mode=rw' if write else '?mode=ro'), uri=True)
    try:
        if db.execute('PRAGMA user_version').fetchone()[0] != 9 or db.execute('SELECT singleton,db_kind FROM __redeven_db_meta').fetchall() != [(1, 'portforward_registry_v2')]:
            raise ValueError('unsupported service registry')
        return db
    except BaseException:
        db.close()
        raise


def binding_operation(state, service_id, raw, checksum):
    if not IDENTITY.fullmatch(service_id) or digest(raw) != checksum:
        raise ValueError('invalid service binding identity')
    binding = json.loads(raw)
    if binding.get('schema_version') != 2:
        raise ValueError('unsupported service binding')
    if binding.get('deployment') != 'host':
        return None
    family = binding['service_family_id']
    if not IDENTITY.fullmatch(family):
        raise ValueError('invalid service family')
    host = binding['host']
    expected = f'instances/{service_id}'
    if host.get('install_root') != expected + '/install' or host.get('log_path') != expected + '/logs/service.log':
        raise ValueError('invalid service instance binding')
    if host['data_root'] == expected + '/data':
        return None
    if host['data_root'] != f'families/{family}/data':
        raise ValueError('unknown data placement')
    base = state / 'apps/managed-web-services'
    source, target = base / host['data_root'], base / expected / 'data'
    host['data_root'] = expected + '/data'
    after = json.dumps(binding, separators=(',', ':'), ensure_ascii=False)
    return dict(id=service_id, source=str(source), target=str(target), before=raw, before_hash=checksum, after=after, after_hash=digest(after))


def require_stopped(service_id, desired, observed, runtime):
    if desired != 'stopped' or observed != 'stopped':
        raise ValueError(f'stop service before relocation: {service_id}')
    if not runtime:
        return
    parts = runtime.split(':')
    if len(parts) != 6 or parts[:2] not in (['host', 'v2'], ['host', 'v3']) or parts[2] != service_id or not parts[4].isdigit() or int(parts[4]) < 2:
        raise ValueError(f'stop service and resolve its process identity: {service_id}')
    try:
        os.kill(int(parts[4]), 0)
    except ProcessLookupError:
        return
    raise ValueError(f'stop service and settle its process identity before relocation: {service_id}')


def plan(state, db):
    operations = []
    for sid, raw, checksum, desired, observed, runtime in db.execute('SELECT service_id,runtime_binding_json,runtime_binding_sha256,desired_state,observed_state,runtime_identity FROM managed_web_services ORDER BY service_id'):
        op = binding_operation(state, sid, raw, checksum)
        if not op:
            continue
        require_stopped(sid, desired, observed, runtime)
        source, target = Path(op['source']), Path(op['target'])
        inspect_ancestors(source)
        inspect_ancestors(target)
        if not source.is_dir() or target.exists():
            raise ValueError('missing source or conflicting target')
        source_inventory(source)  # Reject links, special files and shared inodes.
        if db.execute("SELECT count(*) FROM managed_web_service_operations WHERE service_id=? AND state NOT IN ('succeeded','failed','canceled')", (sid,)).fetchone()[0]:
            raise ValueError('service operations must settle before relocation')
        op['fingerprint'] = fingerprint(source)
        operations.append(op)
    sources = [op['source'] for op in operations]
    if len(sources) != len(set(sources)):
        raise ValueError('shared family data has no unique instance owner')
    return operations


def validate(state, record):
    if record.get('version') != 1 or record.get('state') != str(state) or record.get('status') not in ('pending', 'complete'):
        raise ValueError('invalid service relocation journal')
    seen = set()
    for op in record['operations']:
        expected = binding_operation(state, op['id'], op['before'], op['before_hash'])
        if expected is None or any(op.get(k) != v for k, v in expected.items()) or op['id'] in seen or not re.fullmatch('[0-9a-f]{64}', op['fingerprint']):
            raise ValueError('service relocation journal identity mismatch')
        seen.add(op['id'])
        inspect_ancestors(Path(op['source']))
        inspect_ancestors(Path(op['target']))


def report(record):
    return {**{k: record[k] for k in ('status', 'state')}, 'operations': [{k: op[k] for k in ('id', 'source', 'target', 'fingerprint')} for op in record['operations']]}


def relocate(state, apply=False):
    state = real_directory(state)
    journal = state / 'apps/managed-web-services' / JOURNAL
    inspect_ancestors(journal)
    if not apply:
        if journal.exists():
            record = json.loads(journal.read_text())
            validate(state, record)
        else:
            with connect(state) as db:
                record = dict(version=1, state=str(state), status='planned', operations=plan(state, db))
        return report(record)
    with offline_lock(state), connect(state, True) as db:
        db.execute('BEGIN IMMEDIATE')
        if journal.exists():
            record = json.loads(journal.read_text())
            validate(state, record)
            if record['status'] == 'complete':
                return report(record)
        else:
            record = dict(version=1, state=str(state), status='pending', operations=plan(state, db))
            if not record['operations']:
                return report({**record, 'status': 'complete'})
            mkdir_durable(journal.parent)
            save(journal, record)
        for op in record['operations']:
            row = db.execute('SELECT runtime_binding_json,runtime_binding_sha256,desired_state,observed_state,runtime_identity FROM managed_web_services WHERE service_id=?', (op['id'],)).fetchone()
            if row is None or row[:2] not in ((op['before'], op['before_hash']), (op['after'], op['after_hash'])):
                raise ValueError('service changed during relocation')
            require_stopped(op['id'], *row[2:])
            if db.execute("SELECT count(*) FROM managed_web_service_operations WHERE service_id=? AND state NOT IN ('succeeded','failed','canceled')", (op['id'],)).fetchone()[0]:
                raise ValueError('service operations changed during relocation')
            source, target = Path(op['source']), Path(op['target'])
            if source.exists():
                source_inventory(source)
                if target.exists() or fingerprint(source) != op['fingerprint']:
                    raise ValueError('source changed or target conflicts')
                mkdir_durable(target.parent)
                # Both roots belong to this Environment. A mounted cross-device
                # placement fails unchanged; never fall back to copy-and-delete.
                os.rename(source, target)
                sync_dir(source.parent)
                sync_dir(target.parent)
            source_inventory(target)
            if fingerprint(target) != op['fingerprint']:
                raise ValueError('relocated data verification failed')
            db.execute('UPDATE managed_web_services SET runtime_binding_json=?, runtime_binding_sha256=? WHERE service_id=?', (op['after'], op['after_hash'], op['id']))
        db.commit()
        record['status'] = 'complete'
        save(journal, record)
        return report(record)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-dir', type=Path, required=True)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        print(json.dumps(relocate(args.state_dir, args.apply), indent=2))
    except (ValueError, OSError, sqlite3.Error, KeyError) as error:
        parser.exit(1, f'Service relocation stopped: {error}\n')
