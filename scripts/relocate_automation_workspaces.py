#!/usr/bin/env python3
"""Explicit offline relocation of identity-bound automation run workspaces.

Only Redeven's workflow database is read or updated. Frozen publications, grants,
request identities, model history and external user files are never rewritten.
Preview is read-only; apply requires the Environment and automation owner locks.
"""
import argparse
import contextlib
import fcntl
import json
import os
import re
from pathlib import Path
import shutil
import sqlite3
import stat

from relocate_prerelease_storage import fingerprint, mkdir_durable, offline_lock, save, sync_dir

JOURNAL = 'workspace-relocation.json'
TERMINAL = {'completed', 'failed', 'partial', 'canceled', 'skipped'}
RUN_TREE = Path('apps/automation/runs')


def real_directory(path):
    if not path.is_absolute():
        raise ValueError('absolute directory required')
    # Resolve platform aliases in the selected Environment only. Every owned
    # source/target component below is inspected lexically before access.
    if path.is_symlink() or not path.is_dir():
        raise ValueError(f'existing real directory required: {path}')
    return path.resolve(strict=True)


def inspect_ancestors(path):
    for item in reversed((path, *path.parents)):
        if item.is_symlink():
            raise ValueError(f'linked storage path: {item}')
        if item.exists() and item != path and not item.is_dir():
            raise ValueError(f'non-directory ancestor: {item}')


def connect(state, write=False):
    path = state / 'apps/automation/workflows.sqlite'
    inspect_ancestors(path)
    if not path.is_file() or path.stat().st_nlink != 1:
        raise ValueError('unique regular workflow database required')
    db = sqlite3.connect(path.as_uri() + ('?mode=rw' if write else '?mode=ro'), uri=True, timeout=5)
    try:
        version = db.execute('PRAGMA user_version').fetchone()[0]
        if version not in (6, 7, 8, 9, 10):
            raise ValueError('unsupported automation schema')
        if db.execute('SELECT singleton,db_kind FROM __redeven_db_meta').fetchall() != [(1, 'redeven_automation')]:
            raise ValueError('unsupported automation database identity')
        expected = {'workflows', 'publications', 'grants', 'runs', 'work_threads', 'workflow_edits', '__redeven_db_meta'}
        if version == 10:
            expected.update({'run_records', 'timer_receipts', 'timer_plans', 'closed_requests'})
        actual = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
        if actual != expected:
            raise ValueError('unsupported automation tables')
        return db
    except BaseException:
        db.close()
        raise


def owned_fingerprint(path, run_id):
    inspect_ancestors(path)
    marker = path / '.run-identity'
    if marker.is_symlink() or not marker.is_file() or marker.read_text() != run_id:
        raise ValueError(f'workspace identity unavailable: {path}')
    # Hard links could silently couple a run to an unrelated external file.
    for directory, folders, files in os.walk(path, followlinks=False):
        for name in folders + files:
            item = Path(directory) / name
            info = item.lstat()
            if stat.S_ISREG(info.st_mode) and info.st_nlink != 1:
                raise ValueError(f'hard-linked workspace file: {item}')
    return fingerprint(path)


def source_inventory(root):
    entries = {}
    for directory, folders, files in os.walk(root, followlinks=False):
        for name in folders + files:
            path = Path(directory) / name
            info = path.lstat()
            if not (stat.S_ISREG(info.st_mode) or stat.S_ISDIR(info.st_mode)) or stat.S_ISREG(info.st_mode) and info.st_nlink != 1:
                raise ValueError(f'unsupported source entry: {path}')
            entries[str(path.relative_to(root))] = fingerprint(path) if stat.S_ISREG(info.st_mode) else 'directory'
    return entries


def remove_retained_source(root, inventory):
    # Deletion may have stopped after any entry. Verify all surviving entries
    # against the original inventory, then remove only those exact entries.
    inspect_ancestors(root)
    remaining = source_inventory(root)
    if any(inventory.get(name) != value for name, value in remaining.items()):
        raise ValueError('source changed during cleanup')
    for name in sorted(remaining, key=lambda name: len(Path(name).parts), reverse=True):
        path = root / name
        if remaining[name] == 'directory':
            path.rmdir()
        else:
            if fingerprint(path) != remaining[name]:
                raise ValueError('source file changed during cleanup')
            path.unlink()
    root.rmdir()
    sync_dir(root.parent)


def attempts(db, run):
    if db.execute('PRAGMA user_version').fetchone()[0] == 10:
        if run.get('attempts'):
            raise ValueError('conflicting attempt storage')
        rows = db.execute("SELECT position,json_extract(body,'$.state'),json_extract(body,'$.directory') "
                          "FROM run_records WHERE run_id=? AND kind='attempt' ORDER BY position", (run['id'],))
        for index, (pos, status, directory) in enumerate(rows):
            if index != pos:
                raise ValueError('invalid attempt order')
            yield {'state': status, 'directory': directory}
    else:
        yield from run.get('attempts') or []


def commit_paths(db, op):
    result = db.execute('UPDATE runs SET body=? WHERE id=? AND body=?', (op['after'], op['id'], op['before']))
    if result.rowcount == 1 and db.execute('PRAGMA user_version').fetchone()[0] == 10:
        run = json.loads(op['before'])
        for index, attempt in enumerate(attempts(db, run)):
            if attempt['state'] not in TERMINAL:
                raise ValueError('attempt no longer terminal')
            if not attempt['directory']:
                continue
            relative = Path(attempt['directory']).relative_to(Path(op['source']))
            if '..' in relative.parts:
                raise ValueError('attempt directory escapes workspace')
            # SQLite retains exact JSON number tokens in the immutable result.
            changed = db.execute("UPDATE run_records SET body=json_set(body,'$.directory',?) "
                                 "WHERE run_id=? AND kind='attempt' AND position=?",
                                 (str(Path(op['target']) / relative), op['id'], index))
            if changed.rowcount != 1:
                raise ValueError('attempt changed during relocation')
    return result


def update_run_paths(run, target):
    previous = Path(run['directory'])
    run['directory'] = str(target)
    # Only structured product-owned paths change. Results/instructions are
    # evidence, including literal old paths; file readers resolve the exact alias.
    for attempt in run.get('attempts') or []:
        path = attempt.get('directory')
        if path:
            relative = Path(path).relative_to(previous)
            if '..' in relative.parts:
                raise ValueError('attempt directory escapes workspace')
            attempt['directory'] = str(target / relative)
    run['revision'] += 1
    run['context_revision'] += 1


def planned_body(raw, target):
    run = json.loads(raw)
    if run.get('previous_directory'):
        raise ValueError('run has already been relocated')
    run['previous_directory'] = run['directory']
    update_run_paths(run, target)
    return json.dumps(run, separators=(',', ':'), ensure_ascii=False)


def plan(state):
    db = connect(state)
    operations = []
    root = state / RUN_TREE
    try:
        for run_id, raw in db.execute('SELECT id,body FROM runs ORDER BY id'):
            run = json.loads(raw)
            directory = run.get('directory')
            if not directory:
                continue
            source = Path(directory)
            if source.is_relative_to(root):
                continue
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}', run_id) or run.get('id') != run_id or not source.is_absolute() or '..' in source.parts:
                raise ValueError('invalid retained run directory')
            if run['status'] not in TERMINAL or any(a['state'] not in TERMINAL for a in attempts(db, run)):
                raise ValueError(f'run must settle before relocation: {run_id} ({run["status"]})')
            workflow = run['workflow_id']
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}', workflow):
                raise ValueError('invalid workflow identity')
            target = root / workflow / source.name
            inspect_ancestors(target)
            if target.exists():
                raise ValueError(f'target already exists: {target}')
            if source == state or source in state.parents or source.is_relative_to(state):
                raise ValueError('unexpected internal or overlapping workspace')
            before = owned_fingerprint(source, run_id)
            operations.append({'id': run_id, 'source': str(source), 'target': str(target),
                               'fingerprint': before, 'inventory': source_inventory(source), 'before': raw, 'after': planned_body(raw, target)})
        for a in operations:
            for b in operations:
                if a is not b and Path(a['source']).is_relative_to(Path(b['source'])):
                    raise ValueError('run workspaces overlap')
        return operations
    finally:
        db.close()


@contextlib.contextmanager
def owner_lock(state):
    with offline_lock(state):
        path = state / 'apps/automation/workflows.sqlite.lock'
        inspect_ancestors(path)
        fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode) or os.fstat(fd).st_nlink != 1:
                raise ValueError('unique automation owner lock required')
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            yield
        finally:
            os.close(fd)


def rebind_plan(db, state, previous_state):
    current_root, previous_root = state / RUN_TREE, previous_state / RUN_TREE
    operations = []
    targets = set()
    for run_id, raw in db.execute('SELECT id,body FROM runs ORDER BY id'):
        run = json.loads(raw)
        directory = run.get('directory')
        if not directory:
            continue
        source = Path(directory)
        root = current_root if source.is_relative_to(current_root) else previous_root
        if not source.is_relative_to(root) or '..' in source.parts:
            raise ValueError(f'run is outside both managed roots: {run_id}')
        relative = source.relative_to(root)
        workflow = run['workflow_id']
        if (len(relative.parts) != 2 or relative.parts[0] != workflow or run.get('id') != run_id
                or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}', run_id)
                or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}', workflow)):
            raise ValueError(f'invalid managed run path: {run_id}')
        target = current_root / relative
        if target in targets:
            raise ValueError(f'multiple runs claim a workspace: {target}')
        targets.add(target)
        if source == target:
            continue
        if run['status'] not in TERMINAL or any(attempt['state'] not in TERMINAL for attempt in attempts(db, run)):
            raise ValueError(f'run must settle before rebinding: {run_id} ({run["status"]})')
        digest = owned_fingerprint(target, run_id)
        aliases = run.get('previous_managed_directories', [])
        run['previous_managed_directories'] = list(dict.fromkeys([*aliases, str(source)]))
        update_run_paths(run, target)
        operations.append({'id': run_id, 'source': str(source), 'target': str(target), 'fingerprint': digest,
                           'before': raw, 'after': json.dumps(run, separators=(',', ':'), ensure_ascii=False)})
    return operations


def rebind(state, previous_state, apply=False):
    state = real_directory(state)
    if (not previous_state.is_absolute() or '..' in previous_state.parts
            or state.is_relative_to(previous_state) or previous_state.is_relative_to(state)):
        raise ValueError('previous and current Environment roots must be absolute and disjoint')
    journal = state / 'apps/automation' / JOURNAL
    lock = owner_lock(state) if apply else contextlib.nullcontext()
    with lock:
        inspect_ancestors(journal)
        if journal.exists():
            if not journal.is_file() or journal.stat().st_nlink != 1:
                raise ValueError('unique regular relocation journal required')
            record = json.loads(journal.read_text())
            if record.get('version') != 1 or record.get('status') != 'complete':
                raise ValueError('finish the existing workspace relocation before rebinding')
        with contextlib.closing(connect(state, write=apply)) as db, db:
            if apply:
                db.execute('BEGIN IMMEDIATE')
            operations = rebind_plan(db, state, previous_state)
            if apply:
                for op in operations:
                    result = commit_paths(db, op)
                    if result.rowcount != 1:
                        raise ValueError(f'run changed during workspace rebinding: {op["id"]}')
        return report({'status': 'complete' if apply else 'planned', 'state': str(state), 'operations': operations})


def validate_record(state, record):
    if record.get('version') != 1 or record.get('state') != str(state) or record.get('status') not in ('pending', 'complete'):
        raise ValueError('invalid relocation journal')
    seen = set()
    for op in record['operations']:
        before = json.loads(op['before'])
        source, target = Path(op['source']), Path(op['target'])
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}', op['id']) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}', before['workflow_id']) or before['id'] != op['id'] or before['directory'] != str(source) or op['id'] in seen:
            raise ValueError('journal run identity mismatch')
        if target != state / RUN_TREE / before['workflow_id'] / source.name:
            raise ValueError('journal target mismatch')
        if planned_body(op['before'], target) != op['after']:
            raise ValueError('journal metadata mismatch')
        inspect_ancestors(source)
        inspect_ancestors(target)
        seen.add(op['id'])


def relocate(state, apply=False):
    state = real_directory(state)
    journal = state / 'apps/automation' / JOURNAL
    inspect_ancestors(journal)
    if not apply:
        if journal.exists():
            record = json.loads(journal.read_text())
            validate_record(state, record)
            return report(record)
        return report({'version': 1, 'state': str(state), 'status': 'planned', 'operations': plan(state)})
    with owner_lock(state):
        if journal.exists():
            record = json.loads(journal.read_text())
            validate_record(state, record)
            if record['status'] == 'complete':
                return report(record)
        else:
            record = {'version': 1, 'state': str(state), 'status': 'pending', 'operations': plan(state)}
            save(journal, record)
        db = connect(state, write=True)
        try:
            for op in record['operations']:
                row = db.execute('SELECT body FROM runs WHERE id=?', (op['id'],)).fetchone()
                if row is None or row[0] not in (op['before'], op['after']):
                    raise ValueError('run changed after relocation planning')
                source, target = Path(op['source']), Path(op['target'])
                if not target.exists():
                    if owned_fingerprint(source, op['id']) != op['fingerprint']:
                        raise ValueError('source changed after planning')
                    mkdir_durable(target.parent)
                    stage = target.parent / ('.relocating-' + op['id'])
                    inspect_ancestors(stage)
                    if stage.exists():
                        # Interrupted copy is private and disposable only after
                        # verifying its marker; restart from the unchanged source.
                        if (stage / '.run-identity').is_symlink() or (stage / '.run-identity').read_text() != op['id']:
                            raise ValueError('interrupted stage identity unavailable')
                        fingerprint(stage)
                        shutil.rmtree(stage)
                    stage.mkdir(mode=0o700)
                    (stage / '.run-identity').write_text(op['id'])
                    shutil.copytree(source, stage, dirs_exist_ok=True, symlinks=True)
                    if owned_fingerprint(stage, op['id']) != op['fingerprint'] or owned_fingerprint(source, op['id']) != op['fingerprint']:
                        raise ValueError('workspace copy verification failed')
                    # Flush bytes before publishing the directory and metadata.
                    for directory, _, files in os.walk(stage):
                        for name in files:
                            fd = os.open(Path(directory) / name, os.O_RDONLY | os.O_NOFOLLOW)
                            try: os.fsync(fd)
                            finally: os.close(fd)
                        sync_dir(Path(directory))
                    os.rename(stage, target)
                    sync_dir(target.parent)
                if owned_fingerprint(target, op['id']) != op['fingerprint'] or source_inventory(target) != op['inventory']:
                    raise ValueError('target changed before relocation completion')
                with db:
                    result = commit_paths(db, op)
                    if result.rowcount == 0 and row[0] != op['after']:
                        raise ValueError('run changed during relocation')
                # Target and exact metadata have committed before source cleanup.
                # Do not remove unrelated siblings or parent directories.
                if source.exists():
                    remove_retained_source(source, op['inventory'])
            record['status'] = 'complete'
            save(journal, record)
        finally:
            db.close()
        return report(record)


def report(record):
    return {'status': record['status'], 'state': record['state'], 'operations': [
        {key: op[key] for key in ('id', 'source', 'target', 'fingerprint')} for op in record['operations']]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-dir', type=Path, required=True)
    parser.add_argument('--rebind-from-state-dir', type=Path, help='Previous absolute Environment directory after moving an entire profile. Verify and rebind existing managed files; do not move files.')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    try:
        result = (rebind(args.state_dir, args.rebind_from_state_dir, args.apply) if args.rebind_from_state_dir
                  else relocate(args.state_dir, args.apply))
        print(json.dumps(result, indent=2))
    except (ValueError, OSError, sqlite3.Error, KeyError) as error:
        parser.exit(1, f'Automation relocation stopped: {error}\n')
