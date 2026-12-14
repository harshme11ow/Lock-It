import http.client
import itertools
import json
import re
import socket
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from uuid import uuid4

import server


def task():
    return dict(id=str(uuid4()), title='Study circuits', description='', criteria='', category='Academics',
                priority='Normal', day='2026-12-07', start=None, due='14:00', estimate=30, scored=True,
                checkpoint=None, deadlineCheck=False, subtasks=[], recurrence='none', status='Planned',
                completedAt=None, deletedAt=None, order=1, seriesId=None)


class SyncHTTPTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.db = Path(temp.name) / 'sync.sqlite3'
        self.a = self.cli('enroll', 'Workstation')
        self.b = self.cli('enroll', 'Laptop')
        self.start()
        self.addCleanup(self.stop)

    def cli(self, *args):
        result = subprocess.check_output([sys.executable, '-IB', server.__file__, '--db', str(self.db), *args],
                                         text=True)
        return json.loads(result) if result.strip() else None

    def start(self):
        self.app = server.Server(0, self.db)
        self.thread = threading.Thread(target=lambda: self.app.serve_forever(.03), daemon=True)
        self.thread.start()

    def stop(self):
        self.app.shutdown()
        self.app.server_close()
        self.thread.join()

    def call(self, method, path, device=None, body=None, headers=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.app.server_port, timeout=3)
        supplied = {'Content-Type': 'application/json', **(headers or {})}
        if device:
            supplied['Authorization'] = 'Bearer ' + device['token']
        try:
            connection.request(method, path, None if body is None else server.encoded(body), supplied)
            reply = connection.getresponse()
            return reply.status, json.loads(reply.read())
        finally:
            connection.close()

    def op(self, device, payload, base=0, kind='tasks', entity=None, resolution=False, scope='core'):
        return dict(opId=str(uuid4()), deviceId=device['deviceId'], kind=kind, entity=entity or payload['id'],
                    baseRevision=base, operation='put' if payload is not None else 'delete', schema=1,
                    timestamp='2026-12-07T18:00:00.000Z', resolution=resolution, payload=payload, scope=scope)

    def exchange(self, device, *operations, cursor=0, scope='core', schema=1, status=200):
        result, body = self.call('POST', '/lock-it/api/v1/exchange', device, {
            'schema': schema, 'policy': 1, 'scope': scope, 'cursor': cursor, 'operations': operations,
        })
        self.assertEqual(result, status, body)
        return body

    def test_intention_scope_requires_opt_in_and_preserves_recorded_outcomes(self):
        status, identity = self.call('GET', '/api/v1/device', self.a)
        self.assertEqual(status, 200)
        self.assertTrue(identity['intentions'])
        row = dict(id=str(uuid4()), intentionId=str(uuid4()), review=None, day='2026-12-07', source='startup',
                   dueAt='2026-12-07T07:00:00.000Z', expiresAt='2026-12-07T07:30:00.000Z', status='reported',
                   snoozeUntil=None, acknowledgedAt=None, dismissedAt=None, startedAt=None,
                   reportedAt='2026-12-07T07:03:00.000Z', eligible=True, awareness='timely', execution='completed',
                   failure=None, notes='', cueHelpful=True, initiationMinutes=3)
        payload = dict(collection='opportunities', value=row)
        entity = 'opportunities:' + row['id']
        original = self.op(self.a, payload, kind='reinforcement', entity=entity, scope='intentions')
        uploaded = self.exchange(self.a, original, scope='intentions')
        self.assertEqual(uploaded['receipts'][0]['status'], 'accepted')
        self.assertEqual(self.exchange(self.b)['changes'], [])
        self.assertEqual(self.exchange(self.b, scope='intentions')['changes'][0]['payload'], payload)
        scheduled = dict(payload, value=dict(row, status='scheduled', awareness='unknown', execution='unknown', reportedAt=None))
        duplicate = self.op(self.b, scheduled, kind='reinforcement', entity=entity, scope='intentions')
        reply = self.exchange(self.b, duplicate, scope='intentions')['receipts'][0]
        self.assertEqual(reply['status'], 'accepted')
        self.assertEqual(reply['record']['payload'], payload)
        edited = dict(payload, value=dict(row, notes='Second observation'))
        stale = self.op(self.b, edited, kind='reinforcement', entity=entity, scope='intentions')
        self.assertEqual(self.exchange(self.b, stale, scope='intentions')['receipts'][0]['status'], 'conflict')
        invalid = dict(payload, value=dict(row, foregroundExecutable='private.exe'))
        bad = self.op(self.b, invalid, kind='reinforcement', entity=entity, scope='intentions')
        self.exchange(self.b, bad, scope='intentions', status=400)

    def test_enrollment_replay_incremental_and_restart(self):
        status, identity = self.call('GET', '/api/v1/device', self.a)
        self.assertEqual(status, 200)
        self.assertEqual(identity['deviceId'], self.a['deviceId'])
        original = self.op(self.a, task())
        sent = self.exchange(self.a, original)
        receipt = sent['receipts'][0]
        self.assertEqual(receipt['status'], 'accepted')
        self.stop()
        self.start()
        replayed = self.exchange(self.a, original)
        self.assertEqual(replayed['receipts'][0], receipt)
        self.assertEqual(len(replayed['changes']), 1)
        pulled = self.exchange(self.b)
        self.assertEqual(pulled['changes'], sent['changes'])
        self.assertEqual(self.exchange(self.b, cursor=pulled['cursor'])['changes'], [])
        changed = dict(original, timestamp='2026-12-07T18:01:00.000Z')
        self.assertEqual(self.exchange(self.a, changed, status=409)['error'], 'operation_reused')

    def test_health_reports_only_service_provenance_and_capabilities(self):
        status, health = self.call('GET', '/api/v1/health')
        self.assertEqual(status, 200)
        self.assertEqual(health, dict(status='ok', schema=1, policy=1, version='0.5.0',
                                      build=server.BUILD_ID, capabilities={'intentions': True}))
        self.assertTrue(re.fullmatch('[0-9a-f]{64}', health['build']))
        self.assertEqual(self.call('GET', '/api/v1/device')[0], 401)
        self.assertEqual(self.call('GET', '/api/v1/device', self.b)[1]['intentions'],
                         health['capabilities']['intentions'])

    def test_interrupted_upload_and_lost_receipt(self):
        original = self.op(self.a, task())
        body = server.encoded(dict(schema=1, policy=1, scope='core', cursor=0,
                                   operations=[original])).encode()
        with socket.create_connection(('127.0.0.1', self.app.server_port), timeout=3) as client:
            headers = ('POST /api/v1/exchange HTTP/1.0\r\nContent-Type: application/json\r\n'
                       f'Authorization: Bearer {self.a["token"]}\r\nContent-Length: {len(body)}\r\n\r\n')
            client.sendall(headers.encode() + body[:len(body) // 2])
            client.shutdown(socket.SHUT_WR)
            with http.client.HTTPResponse(client) as reply:
                reply.begin()
                self.assertEqual(reply.status, 400)
                self.assertEqual(json.loads(reply.read()), {'error': 'invalid_length'})
        self.assertEqual(self.exchange(self.b)['changes'], [])

        # Consume the response headers, then simulate a client that cannot use the body.
        connection = http.client.HTTPConnection('127.0.0.1', self.app.server_port, timeout=3)
        try:
            connection.request('POST', '/api/v1/exchange', body,
                               {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + self.a['token']})
            with connection.getresponse() as reply:
                self.assertEqual(reply.status, 200)
        finally:
            connection.close()
        accepted = self.exchange(self.b)['changes']
        self.assertEqual(len(accepted), 1)
        retry = self.exchange(self.a, original, original)
        self.assertEqual(retry['changes'], accepted)
        self.assertEqual(retry['receipts'], [dict(opId=original['opId'], status='accepted', record=accepted[0])] * 2)

    def test_owner_enrollment_is_isolated_idempotent_and_revocable(self):
        owner = 'workspace-owner@example.test'
        header = {'Tailscale-User-Login': owner, 'Content-Type': 'application/json'}
        body = {'deviceName': 'New Windows device', 'token': 'li_' + 'A' * 43}
        self.assertEqual(self.call('POST', '/api/v1/enroll', body=body, headers=header)[0], 404)
        path = self.db.parent / 'enroll.sock'

        class UnixConnection(http.client.HTTPConnection):
            def connect(self):
                self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                self.sock.settimeout(3)
                self.sock.connect(str(path))

        class TestEnrollmentOverLoopback(server.EnrollmentServer):
            """Exercise the private listener's handler on Windows without AF_UNIX."""
            def __init__(self, database):
                self.owner_login = owner
                self.bound_socket = None
                server.BoundedRequests.__init__(self, ('127.0.0.1', 0), database)

        unix = hasattr(socket, 'AF_UNIX')
        listener = server.EnrollmentServer(path, self.db, owner) if unix else TestEnrollmentOverLoopback(self.db)

        def enroll(headers, route='/lock-it/api/v1/enroll'):
            connection = UnixConnection('localhost') if unix else http.client.HTTPConnection(
                '127.0.0.1', listener.server_address[1], timeout=3)
            try:
                connection.connect()
                payload = json.dumps(body).encode()
                request = '\r\n'.join([f'POST {route} HTTP/1.0', 'Host: localhost',
                                       f'Content-Length: {len(payload)}',
                                       *(f'{key}: {value}' for key, value in headers.items()), '', ''])
                connection.sock.sendall(request.encode() + payload)
                response = http.client.HTTPResponse(connection.sock)
                response.begin()
                return response.status, json.loads(response.read())
            finally:
                connection.close()

        with listener:
            if unix and sys.platform != 'win32':
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            worker = threading.Thread(target=lambda: listener.serve_forever(.03), daemon=True)
            worker.start()
            try:
                self.assertEqual(enroll({'Content-Type': 'application/json'})[0], 403)
                self.assertEqual(enroll({**header, 'Tailscale-User-Login': 'another-user@example.test'})[0], 403)
                self.assertEqual(enroll({**header, 'Origin': 'https://some-browser.example.test'})[0], 403)
                self.assertEqual(enroll(header, '/api/v1/exchange')[0], 404)
                status, identity = enroll(header)
                self.assertEqual(status, 200)
                self.assertEqual(enroll(header, '/'), (200, identity))
                self.assertNotIn('token', identity)
                self.assertEqual(self.call('GET', '/api/v1/device', {'token': body['token']}), (200, identity))
                self.cli('revoke', identity['deviceId'])
                self.assertEqual(enroll(header)[0], 403)
                self.assertEqual(self.call('GET', '/api/v1/device', {'token': body['token']})[0], 401)
            finally:
                listener.shutdown()
                worker.join()

    def test_nonoverlapping_fields_merge_and_conflicting_field_requires_resolution(self):
        item = task()
        added = self.exchange(self.a, self.op(self.a, item))
        self.exchange(self.a, self.op(self.a, dict(item, description='On paper'), 1))
        merged = self.exchange(self.b, self.op(self.b, dict(item, due='15:00'), 1), cursor=added['cursor'])
        accepted = merged['receipts'][0]['record']
        self.assertEqual((accepted['payload']['description'], accepted['payload']['due']), ('On paper', '15:00'))
        collided = self.exchange(self.a, self.op(self.a, dict(item, due='16:00'), 2))
        self.assertEqual(collided['receipts'][0]['status'], 'conflict')
        reviewed = self.exchange(self.a, self.op(self.a, dict(accepted['payload'], due='16:00'), 3, resolution=True))
        self.assertEqual(reviewed['receipts'][0]['record']['revision'], 4)

    def test_task_tombstone_and_optional_delete_are_durable(self):
        item = task()
        self.exchange(self.a, self.op(self.a, item))
        self.exchange(self.a, self.op(self.a, dict(item, deletedAt='2026-12-07T19:00:00.000Z'), 1))
        stale = self.exchange(self.b, self.op(self.b, dict(item, title='Old version'), 1))
        self.assertEqual(stale['receipts'][0]['status'], 'conflict')
        self.assertIsNotNone(stale['receipts'][0]['record']['payload']['deletedAt'])
        workout = dict(id=str(uuid4()), at='2026-12-07T18:00:00.000Z', kind='Workout', title='Run',
                       notes='', amount=30, energy=2, sets=0, reps=0, resistance='')
        self.exchange(self.a, self.op(self.a, workout, kind='wellness', scope='workout'), scope='workout')
        self.exchange(self.a, self.op(self.a, None, 1, 'wellness', workout['id'], scope='workout'), scope='workout')
        self.stop()
        self.start()
        remote = self.exchange(self.b, scope='workout')['changes'][-1]
        self.assertIsNone(remote['payload'])
        for base in (0, 1, remote['revision']):
            replay = self.exchange(self.b, self.op(self.b, workout, base, kind='wellness', scope='workout'),
                                   scope='workout')
            self.assertEqual(replay['receipts'][0]['status'], 'conflict')
            self.assertEqual(replay['receipts'][0]['record'], remote)
        self.assertEqual({row['kind'] for row in self.exchange(self.b)['changes']}, {'tasks'})

    def test_locked_plans_and_penalty_events_have_one_canonical_identity(self):
        day = '2026-12-07'
        plan = dict(day=day, zone='UTC', closedAt='2026-12-08T00:00:00.000Z',
                    committedAt='2026-12-07T09:00:00.000Z', kind='committed', reason='',
                    commitments=[], penalty=2, penaltyCap=10, grace=30)
        self.exchange(self.a, self.op(self.a, plan, kind='plans', entity=day))
        competing = self.exchange(self.b, self.op(self.b, dict(plan, penalty=3), kind='plans', entity=day))
        self.assertEqual(competing['receipts'][0]['status'], 'conflict')
        rest = self.exchange(self.a, self.op(self.a, dict(plan, kind='rest', reason='Rest'), 1, 'plans', day))
        self.assertEqual(rest['receipts'][0]['status'], 'accepted')
        penalty = dict(id='penalty:schedule:2026-12-07T12:00:00.000Z', day=day, at='2026-12-07T12:30:00.000Z',
                       before=100, after=98, cause='Required check-in past grace period', taskId=None,
                       checkId='schedule:2026-12-07T12:00:00.000Z', version=1)
        first = self.exchange(self.a, self.op(self.a, penalty, kind='scoreEvents'))
        second = self.exchange(self.b, self.op(self.b, dict(penalty, before=80, after=78), kind='scoreEvents'))
        self.assertEqual(first['receipts'][0]['record'], second['receipts'][0]['record'])

    def test_batch_rollback_schema_scope_and_request_size(self):
        item = task()
        first = self.op(self.a, item)
        invalid = self.op(self.a, dict(task(), completionNotes='must stay private'))
        self.exchange(self.a, first, invalid, status=400)
        self.assertEqual(self.exchange(self.a)['changes'], [])
        self.exchange(self.a, first, status=409, schema=2)
        self.exchange(self.a, first, scope='workout', status=400)
        self.exchange(self.b, first, status=400)
        status, _ = self.call('POST', '/api/v1/exchange', self.a, headers={'Content-Length': str(server.MAX_BODY + 1)})
        self.assertEqual(status, 413)
        self.assertEqual(self.call('GET', '/api/v1/device', {'token': 'wrong'})[0], 401)
        self.assertEqual(self.call('GET', '/api/v1/status', self.a)[0], 404)

    def test_revocation_and_backup_retention(self):
        self.exchange(self.a, self.op(self.a, task()))
        self.cli('revoke', self.a['deviceId'])
        self.assertEqual(self.call('GET', '/api/v1/device', self.a)[0], 401)
        self.exchange(self.a, self.op(self.a, task()), status=401)
        self.assertEqual(len(self.exchange(self.b)['changes']), 1)
        path = self.db.parent / 'backups'
        for _ in range(3):
            server.backup(self.db, path, 2)
        backups = sorted(path.glob('*.sqlite3'))
        self.assertEqual(len(backups), 2)
        with server.closing(server.open_db(backups[-1])) as db:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
            self.assertEqual(db.execute('SELECT count(*) FROM changes').fetchone()[0], 1)

    def test_restore_behind_cursor_rejects_batch_and_stages_new_lineage(self):
        item = task()
        initial = self.op(self.a, item)
        self.exchange(self.a, initial)
        older = server.backup(self.db, self.db.parent / 'backup', 2)
        removed = dict(item, deletedAt='2026-12-07T19:00:00.000Z')
        current = self.exchange(self.a, self.op(self.a, removed, 1))
        old_identity = self.call('GET', '/api/v1/device', self.b)[1]
        self.cli('revoke', self.a['deviceId'])

        # Probe the archived image directly. These pending writes could advance its
        # sequence far enough to conceal the stale cursor if checked after application.
        pending = [self.op(self.b, task()), self.op(self.b, task())]
        with server.closing(server.open_db(older)) as db:
            with self.assertRaises(server.HTTPError) as rejected:
                server.exchange(db, self.b['deviceId'], dict(schema=1, policy=1, scope='core',
                                cursor=current['cursor'], operations=pending))
            self.assertEqual((rejected.exception.status, rejected.exception.code), (409, 'cursor_ahead'))
            self.assertEqual(db.execute('SELECT count(*) FROM changes').fetchone()[0], 1)
            self.assertEqual(db.execute('SELECT count(*) FROM receipts').fetchone()[0], 1)

        # A same-lineage restore can no longer know about removed changes or later
        # revocations. The staged candidate preserves the backup history and fences all old clients.
        candidate = self.db.with_name('candidate.sqlite3')
        original_bytes = older.read_bytes()
        subprocess.check_call([sys.executable, '-IB', server.__file__, '--db', str(older),
                               'stage-restore', str(candidate)], stdout=subprocess.DEVNULL)
        self.assertEqual(older.read_bytes(), original_bytes)
        with self.assertRaisesRegex(RuntimeError, 'must be absent'):
            server.stage_restore(older, candidate)
        self.stop()
        live_fixture = self.db
        self.db = candidate
        self.start()
        for device in (self.a, self.b):
            self.exchange(device, *pending, cursor=current['cursor'], status=401)
        replacement = self.cli('enroll', 'Replacement after review')
        new_identity = self.call('GET', '/api/v1/device', replacement)[1]
        self.assertNotEqual(old_identity['serverId'], new_identity['serverId'])
        restored = self.exchange(replacement)
        self.assertEqual(restored['changes'][0]['payload'], item)
        self.assertEqual(restored['cursor'], 1)
        reconciled = self.exchange(replacement, self.op(replacement, removed, 1), cursor=restored['cursor'])
        self.assertEqual(reconciled['changes'][0]['payload'], removed)
        self.assertEqual(self.exchange(replacement, self.op(replacement, item, 1))['receipts'][0]['status'], 'conflict')
        with server.closing(server.open_db(live_fixture)) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM changes').fetchone()[0], 2)
        with server.closing(server.open_db(older)) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM changes').fetchone()[0], 1)

    def test_change_feed_paginates_without_replaying_a_change(self):
        for size in (server.BATCH, 4):
            self.exchange(self.a, *[self.op(self.a, task()) for _ in range(size)])
        page = self.exchange(self.b)
        self.assertTrue(page['more'])
        next_page = self.exchange(self.b, cursor=page['cursor'])
        self.stop()
        self.start()
        self.assertEqual(self.exchange(self.b, cursor=page['cursor']), next_page)
        self.assertFalse(next_page['more'])
        sequences = [row['sequence'] for row in itertools.chain(page['changes'], next_page['changes'])]
        self.assertEqual(sequences, list(range(1, server.BATCH + 5)))


if __name__ == '__main__':
    unittest.main()
