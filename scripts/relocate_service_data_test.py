import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

import relocate_service_data as migration


class ServiceRelocationTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.state = Path(temp.name).resolve()
        self.source = self.state / 'apps/managed-web-services/families/family-one/data'
        self.source.mkdir(parents=True)
        (self.source / 'database.bin').write_bytes(b'opaque application data\x00')
        self.target = self.state / 'apps/managed-web-services/instances/mws_one/data'
        path = self.state / 'apps/portforward/registry.sqlite'
        path.parent.mkdir(parents=True)
        self.db = sqlite3.connect(path)
        self.addCleanup(self.db.close)
        self.db.executescript('''
            PRAGMA user_version=9;
            CREATE TABLE __redeven_db_meta(singleton,db_kind);
            INSERT INTO __redeven_db_meta VALUES(1,'portforward_registry_v2');
            CREATE TABLE managed_web_service_operations(service_id,state);
            CREATE TABLE managed_web_services(service_id PRIMARY KEY,runtime_binding_json,runtime_binding_sha256,desired_state,observed_state,runtime_identity,workspace_path,receipt);
        ''')
        self.before = json.dumps(dict(schema_version=2, service_family_id='family-one', deployment='host', host=dict(install_root='instances/mws_one/install', data_root='families/family-one/data', log_path='instances/mws_one/logs/service.log')))
        self.db.execute('INSERT INTO managed_web_services VALUES(?,?,?,?,?,?,?,?)', ('mws_one', self.before, migration.digest(self.before), 'stopped', 'stopped', '', '/explicit/user/project', 'immutable-receipt'))
        self.db.commit()

    def test_preview_apply_repeat(self):
        self.assertEqual(migration.relocate(self.state)['status'], 'planned')
        self.assertFalse(self.target.exists())
        self.assertEqual(migration.relocate(self.state, True)['status'], 'complete')
        self.assertFalse(self.source.exists())
        self.assertEqual((self.target / 'database.bin').read_bytes(), b'opaque application data\x00')
        raw, checksum, project, receipt = self.db.execute('SELECT runtime_binding_json,runtime_binding_sha256,workspace_path,receipt FROM managed_web_services').fetchone()
        self.assertEqual(json.loads(raw)['host']['data_root'], 'instances/mws_one/data')
        self.assertEqual(checksum, migration.digest(raw))
        self.assertEqual((project, receipt), ('/explicit/user/project', 'immutable-receipt'))
        self.assertEqual(migration.relocate(self.state, True)['status'], 'complete')

    def test_interrupted_rename_resumes_before_database_commit(self):
        rename = os.rename
        def interrupt(source, target):
            rename(source, target)
            raise OSError('injected post-rename interruption')
        with patch.object(migration.os, 'rename', interrupt):
            with self.assertRaises(OSError):
                migration.relocate(self.state, True)
        self.assertEqual(self.db.execute('SELECT runtime_binding_json FROM managed_web_services').fetchone()[0], self.before)
        self.assertTrue(self.target.exists())
        self.assertEqual(migration.relocate(self.state, True)['status'], 'complete')

    def test_active_or_unresolved_process_preserves_source(self):
        for field, value in [('desired_state', 'running'), ('observed_state', 'running'), ('runtime_identity', 'host-v3:unresolved')]:
            with self.subTest(field=field):
                self.db.execute(f'UPDATE managed_web_services SET {field}=?', (value,))
                self.db.commit()
                with self.assertRaisesRegex(ValueError, 'stop service'):
                    migration.relocate(self.state, True)
                self.assertTrue(self.source.exists())
                self.db.execute(f'UPDATE managed_web_services SET {field}=?', ('' if field == 'runtime_identity' else 'stopped',))
                self.db.commit()

    def test_retained_dead_process_identity_is_preserved(self):
        identity = 'host:v3:mws_one:nonce:123456:fingerprint'
        self.db.execute('UPDATE managed_web_services SET runtime_identity=?', (identity,))
        self.db.commit()
        with patch.object(migration.os, 'kill', side_effect=ProcessLookupError):
            migration.relocate(self.state, True)
        self.assertEqual(self.db.execute('SELECT runtime_identity FROM managed_web_services').fetchone()[0], identity)

    def test_live_process_and_unsettled_operation_block(self):
        self.db.execute("UPDATE managed_web_services SET runtime_identity='host:v3:mws_one:nonce:123456:fingerprint'")
        self.db.commit()
        with patch.object(migration.os, 'kill', return_value=None):
            with self.assertRaisesRegex(ValueError, 'process identity'):
                migration.relocate(self.state, True)
        self.db.execute("UPDATE managed_web_services SET runtime_identity=''")
        self.db.execute("INSERT INTO managed_web_service_operations VALUES('mws_one','interrupted')")
        self.db.commit()
        with self.assertRaisesRegex(ValueError, 'operations must settle'):
            migration.relocate(self.state, True)
        self.assertTrue(self.source.exists())

    def test_links_and_conflicting_targets_fail_unchanged(self):
        link = self.source / 'escape'
        link.symlink_to(self.state)
        with self.assertRaises(ValueError):
            migration.relocate(self.state, True)
        link.unlink()
        self.target.mkdir(parents=True)
        with self.assertRaisesRegex(ValueError, 'conflicting'):
            migration.relocate(self.state, True)
        self.assertEqual(self.db.execute('SELECT runtime_binding_json FROM managed_web_services').fetchone()[0], self.before)

    def test_future_registry_and_tampered_journal_fail(self):
        self.db.execute('PRAGMA user_version=10')
        with self.assertRaisesRegex(ValueError, 'unsupported'):
            migration.relocate(self.state)
        self.db.execute('PRAGMA user_version=9')
        with patch.object(migration.os, 'rename', side_effect=OSError('injected')):
            with self.assertRaises(OSError):
                migration.relocate(self.state, True)
        journal = self.state / 'apps/managed-web-services' / migration.JOURNAL
        record = json.loads(journal.read_text())
        record['operations'][0]['target'] = str(self.state / 'foreign')
        journal.write_text(json.dumps(record))
        with self.assertRaisesRegex(ValueError, 'identity'):
            migration.relocate(self.state, True)


if __name__ == '__main__':
    unittest.main()
