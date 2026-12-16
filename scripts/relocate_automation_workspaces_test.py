from contextlib import closing
import fcntl
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import relocate_automation_workspaces as migration
import relocate_environment_storage as environment_migration


class AutomationRelocationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.state = self.root / 'environment'
        self.app = self.state / 'apps/automation'
        self.app.mkdir(parents=True)
        self.source = self.root / 'user-selected/flow-one/time_run-one'
        self.source.mkdir(parents=True)
        (self.source / '.run-identity').write_text('run-one')
        (self.source / 'outputs').mkdir()
        (self.source / 'outputs/report.html').write_text('<h1>Retained report</h1>')
        (self.source / 'steps/task/attempt-1').mkdir(parents=True)
        (self.source / 'steps/task/attempt-1/evidence.txt').write_text('original evidence')
        self.path = self.app / 'workflows.sqlite'
        self.db = sqlite3.connect(self.path)
        self.addCleanup(self.db.close)
        self.db.executescript('''
            PRAGMA user_version=6;
            CREATE TABLE __redeven_db_meta(singleton,db_kind);
            INSERT INTO __redeven_db_meta VALUES(1,'redeven_automation');
            CREATE TABLE runs(id,body);
            CREATE TABLE workflows(id,body);
            CREATE TABLE publications(body);
            CREATE TABLE grants(body);
            CREATE TABLE work_threads(thread_id);
            CREATE TABLE workflow_edits(body);
        ''')
        self.run = {'id': 'run-one', 'workflow_id': 'flow-one', 'status': 'failed', 'directory': str(self.source),
                    'workspace_ready': True, 'revision': 9, 'context_revision': 7,
                    'definition': {'output_directory': str(self.source.parent.parent)},
                    'attempts': [{'state': 'failed', 'directory': str(self.source / 'steps/task/attempt-1'),
                                  'result': {'file': str(self.source / 'outputs/report.html')}}]}
        self.before = json.dumps(self.run)
        self.db.execute('INSERT INTO runs VALUES(?,?)', ('run-one', self.before))
        self.db.execute('INSERT INTO publications VALUES(?)', ('immutable publication',))
        self.db.commit()
        self.target = self.app / 'runs/flow-one/time_run-one'

    def test_split_attempt_relocation_preserves_business_result(self):
        self.db.executescript("""
            PRAGMA user_version=10;
            CREATE TABLE run_records(run_id,kind,position,body);
            CREATE TABLE timer_plans(id);
            CREATE TABLE timer_receipts(id);
            CREATE TABLE closed_requests(id);
        """)
        attempt = self.run.pop('attempts')[0]
        attempt['result']['n'] = 9007199254740993
        self.run['attempts'] = None
        self.db.execute('UPDATE runs SET body=?', (json.dumps(self.run),))
        self.db.execute("INSERT INTO run_records VALUES('run-one','attempt',0,?)", (json.dumps(attempt),))
        self.db.commit()
        for _ in range(2):
            self.assertEqual(migration.relocate(self.state, True)['status'], 'complete')
            saved = json.loads(self.db.execute('SELECT body FROM run_records').fetchone()[0])
            self.assertEqual(saved['directory'], str(self.target / 'steps/task/attempt-1'))
            self.assertEqual(saved['result'], attempt['result'])

    def test_preview_apply_and_idempotence(self):
        report = migration.relocate(self.state)
        self.assertEqual(report['status'], 'planned')
        self.assertFalse((self.app / migration.JOURNAL).exists())
        self.assertEqual(migration.relocate(self.state, True)['status'], 'complete')
        self.assertFalse(self.source.exists())
        self.assertEqual((self.target / 'outputs/report.html').read_text(), '<h1>Retained report</h1>')
        run = json.loads(self.db.execute('SELECT body FROM runs').fetchone()[0])
        self.assertEqual(run['previous_directory'], str(self.source))
        self.assertEqual(run['directory'], str(self.target))
        self.assertEqual(run['attempts'][0]['directory'], str(self.target / 'steps/task/attempt-1'))
        self.assertEqual(run['attempts'][0]['result'], self.run['attempts'][0]['result'])
        self.assertEqual(run['definition'], self.run['definition'])
        self.assertEqual(self.db.execute('SELECT body FROM publications').fetchone()[0], 'immutable publication')
        self.assertEqual(migration.relocate(self.state, True)['status'], 'complete')

    def test_environment_relocation_after_runtime_upgrades_to_v8(self):
        self.db.execute('PRAGMA user_version=8')
        self.db.commit()

        preview = environment_migration.relocate(self.state)['automation']
        self.assertEqual(preview['status'], 'planned')
        self.assertEqual(preview['operations'][0]['target'], str(self.target))
        self.assertTrue(self.source.exists())
        self.assertFalse((self.app / migration.JOURNAL).exists())

        result = environment_migration.relocate(self.state, apply=True)['automation']
        self.assertEqual(result['status'], 'complete')
        self.assertEqual((self.target / 'outputs/report.html').read_text(), '<h1>Retained report</h1>')
        run = json.loads(self.db.execute('SELECT body FROM runs').fetchone()[0])
        self.assertEqual(run['directory'], str(self.target))
        self.assertEqual(run['previous_directory'], str(self.source))
        self.assertFalse(self.source.exists())
        self.assertEqual(self.db.execute('PRAGMA user_version').fetchone()[0], 8)

    def test_relocation_preserves_active_run_index(self):
        self.db.executescript("""PRAGMA user_version=9;
            CREATE INDEX runs_active ON runs((json_extract(body,'$.status') NOT IN ('completed','partial','failed','canceled','skipped'))) WHERE (json_extract(body,'$.status') NOT IN ('completed','partial','failed','canceled','skipped'))=1;""")
        self.assertEqual(environment_migration.relocate(self.state, apply=True)['automation']['status'], 'complete')
        self.assertEqual(self.db.execute('PRAGMA user_version').fetchone(), (9,))
        self.assertEqual(self.db.execute("SELECT name FROM sqlite_schema WHERE name='runs_active'").fetchone(), ('runs_active',))
        self.assertEqual(self.db.execute('PRAGMA integrity_check').fetchone(), ('ok',))

    def test_rebind_moved_environment_preserves_files_history_and_journal(self):
        migration.relocate(self.state, True)
        journal_before = (self.app / migration.JOURNAL).read_bytes()
        run_before = json.loads(self.db.execute('SELECT body FROM runs').fetchone()[0])
        moved = self.root / 'moved-environment'
        shutil.copytree(self.state, moved)
        moved_db = sqlite3.connect(moved / 'apps/automation/workflows.sqlite')
        self.addCleanup(moved_db.close)
        new_target = moved / self.target.relative_to(self.state)
        command = [sys.executable, migration.__file__, '--state-dir', str(moved),
                   '--rebind-from-state-dir', str(self.state)]

        preview = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(preview.returncode, 0, preview.stderr)
        self.assertEqual(json.loads(preview.stdout)['operations'][0]['target'], str(new_target))
        self.assertEqual(json.loads(moved_db.execute('SELECT body FROM runs').fetchone()[0]), run_before)

        applied = subprocess.run([*command, '--apply'], capture_output=True, text=True)
        self.assertEqual(applied.returncode, 0, applied.stderr)
        run = json.loads(moved_db.execute('SELECT body FROM runs').fetchone()[0])
        self.assertEqual(run['directory'], str(new_target))
        self.assertEqual(run['previous_directory'], str(self.source))
        self.assertEqual(run['previous_managed_directories'], [str(self.target)])
        self.assertEqual(run['attempts'][0]['directory'], str(new_target / 'steps/task/attempt-1'))
        self.assertEqual(run['attempts'][0]['result'], run_before['attempts'][0]['result'])
        self.assertEqual(run['revision'], run_before['revision'] + 1)
        self.assertEqual(run['context_revision'], run_before['context_revision'] + 1)
        self.assertEqual((moved / 'apps/automation' / migration.JOURNAL).read_bytes(), journal_before)
        self.assertTrue(self.target.is_dir())
        self.assertEqual((new_target / 'outputs/report.html').read_text(), '<h1>Retained report</h1>')

        repeated = subprocess.run([*command, '--apply'], capture_output=True, text=True)
        self.assertEqual(repeated.returncode, 0, repeated.stderr)
        self.assertEqual(json.loads(repeated.stdout)['operations'], [])

    def test_rebind_rolls_back_all_runs_on_write_failure(self):
        migration.relocate(self.state, True)
        second = json.loads(self.db.execute('SELECT body FROM runs').fetchone()[0])
        second.update(id='run-two', directory=str(self.target.with_name('time_run-two')), attempts=[])
        second_target = Path(second['directory'])
        second_target.mkdir()
        (second_target / '.run-identity').write_text('run-two')
        self.db.execute('INSERT INTO runs VALUES(?,?)', ('run-two', json.dumps(second)))
        self.db.executescript('''
            CREATE TRIGGER fail_second_rebind BEFORE UPDATE ON runs
            WHEN new.id='run-two' BEGIN SELECT RAISE(ABORT,'interrupted rebind'); END;
        ''')
        expected = self.db.execute('SELECT id,body FROM runs ORDER BY id').fetchall()
        moved = self.root / 'moved-environment'
        shutil.copytree(self.state, moved)

        with self.assertRaisesRegex(sqlite3.IntegrityError, 'interrupted rebind'):
            migration.rebind(moved, self.state, apply=True)
        with closing(migration.connect(moved)) as moved_db:
            self.assertEqual(moved_db.execute('SELECT id,body FROM runs ORDER BY id').fetchall(), expected)

    def test_rebind_rejects_wrong_workspace_identity_and_live_runtime(self):
        migration.relocate(self.state, True)
        moved = self.root / 'moved-environment'
        shutil.copytree(self.state, moved)
        marker = moved / self.target.relative_to(self.state) / '.run-identity'
        marker.write_text('foreign')
        with self.assertRaisesRegex(ValueError, 'identity'):
            migration.rebind(moved, self.state, apply=True)
        marker.write_text('run-one')
        with (moved / 'agent.lock').open('w') as lock:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaises(BlockingIOError):
                migration.rebind(moved, self.state, apply=True)
        self.assertEqual(migration.rebind(moved, self.state)['operations'][0]['source'], str(self.target))

    def test_live_run_blocks_unchanged(self):
        self.run['status'] = 'running'
        self.db.execute('UPDATE runs SET body=?', (json.dumps(self.run),))
        self.db.commit()
        with self.assertRaisesRegex(ValueError, 'settle'):
            migration.relocate(self.state, True)
        self.assertTrue(self.source.exists())
        self.assertFalse((self.app / migration.JOURNAL).exists())

    def test_reject_foreign_marker_and_links(self):
        (self.source / '.run-identity').write_text('foreign')
        with self.assertRaisesRegex(ValueError, 'identity'):
            migration.relocate(self.state)
        (self.source / '.run-identity').write_text('run-one')
        os.symlink(self.root, self.source / 'escape')
        with self.assertRaises(ValueError):
            migration.relocate(self.state)
        self.assertFalse(self.target.exists())

    def test_reject_hard_links_and_conflicts(self):
        os.link(self.source / 'outputs/report.html', self.source / 'duplicate')
        with self.assertRaisesRegex(ValueError, 'hard-linked'):
            migration.relocate(self.state)
        (self.source / 'duplicate').unlink()
        self.target.mkdir(parents=True)
        with self.assertRaisesRegex(ValueError, 'target already exists'):
            migration.relocate(self.state)

    def test_interrupt_after_copy_resumes_before_metadata(self):
        original = migration.owned_fingerprint
        failed = False
        def inspect(path, run_id):
            nonlocal failed
            if path == self.target and not failed:
                failed = True
                raise OSError('injected interruption')
            return original(path, run_id)
        with patch.object(migration, 'owned_fingerprint', inspect):
            with self.assertRaises(OSError):
                migration.relocate(self.state, True)
        self.assertEqual(self.db.execute('SELECT body FROM runs').fetchone()[0], self.before)
        self.assertEqual(migration.relocate(self.state, True)['status'], 'complete')

    def test_partial_source_cleanup_resumes_without_touching_siblings(self):
        sibling = self.source.parent / 'keep-user-file.txt'
        sibling.write_text('user file')
        def interrupt(root, inventory):
            (root / '.run-identity').unlink()
            raise OSError('injected interruption')
        with patch.object(migration, 'remove_retained_source', interrupt):
            with self.assertRaises(OSError):
                migration.relocate(self.state, True)
        self.assertEqual(migration.relocate(self.state, True)['status'], 'complete')
        self.assertEqual(sibling.read_text(), 'user file')

    def test_changed_source_after_copy_blocks_cleanup(self):
        def interrupt(root, inventory):
            (root / 'new-user-file').write_text('keep')
            raise OSError('injected interruption')
        with patch.object(migration, 'remove_retained_source', interrupt):
            with self.assertRaises(OSError):
                migration.relocate(self.state, True)
        with self.assertRaisesRegex(ValueError, 'source changed'):
            migration.relocate(self.state, True)
        self.assertEqual((self.source / 'new-user-file').read_text(), 'keep')

    def test_runtime_lock_blocks_apply_without_a_journal(self):
        with (self.state / 'agent.lock').open('w') as lock:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaises(BlockingIOError):
                migration.relocate(self.state, True)
        self.assertFalse((self.app / migration.JOURNAL).exists())
        self.assertTrue(self.source.exists())

    def test_unknown_database_unchanged(self):
        self.db.execute('PRAGMA user_version=99'); self.db.commit()
        with self.assertRaisesRegex(ValueError, 'unsupported'):
            migration.relocate(self.state, True)
        self.assertEqual(self.db.execute('SELECT body FROM runs').fetchone()[0], self.before)


if __name__ == '__main__':
    unittest.main()
