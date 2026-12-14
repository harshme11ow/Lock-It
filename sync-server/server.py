"""Private Lock It synchronization service. Requires Python 3.9+ and SQLite."""

import argparse
from collections import defaultdict, deque
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import socket
import socketserver
import sqlite3
import threading
import time
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from uuid import UUID, uuid4
from zoneinfo import TZPATH, ZoneInfo, ZoneInfoNotFoundError

SCHEMA = 1
POLICY = 1
SERVICE_VERSION = '0.5.0'
BUILD_FILES = ('server.py', 'schema.sql', 'records-v1.json')
BUILD_ID = sha256(b''.join(
    sha256(Path(__file__).with_name(name).read_bytes()).digest() for name in BUILD_FILES
)).hexdigest()
MAX_BODY = 2 * 1024 * 1024
MAX_RECORD = 384 * 1024
BATCH = 48
SCOPES = {'core', 'responses', 'chat', 'memory', 'meal', 'hydration', 'workout', 'sleep', 'wellness', 'intentions'}
WELLNESS = {'meal': 'Meal', 'hydration': 'Hydration', 'workout': 'Workout', 'sleep': 'Sleep', 'wellness': 'Rest day'}
FIELDS = {
    'profile': 'name zone schedule planning tone intensity penalty penaltyCap defaultScored',
    'coordination': 'deviceId',
    'tasks': 'id title description criteria category priority day start due estimate scored checkpoint deadlineCheck subtasks recurrence status completedAt deletedAt order seriesId',
    'taskEvents': 'id taskId at kind before after',
    'templates': 'id name task',
    'plans': 'day zone closedAt committedAt kind reason commitments penalty penaltyCap grace schedule',
    'checks': 'id day taskId recoveryId at originalAt required eligible grace status answeredAt firstResponseAt clarificationAt recoveredAt servedAt',
    'checkText': 'id answers followUp overrideReason',
    'checkChat': 'id chat',
    'taskNotes': 'id completionNotes',
    'eventNotes': 'id reason',
    'recoveryText': 'id obstacle action',
    'responses': 'id checkId at answers review',
    'recovery': 'id taskId checkId achievable start due completedAt',
    'scoreEvents': 'id day at before after cause taskId checkId version',
    'scoreCorrections': 'id day taskId at reason',
    'sessions': 'id taskId mode startedAt resumedAt elapsed target endedAt reflection',
    'coachMemory': 'id kind day at',
    'debriefs': 'day wins improve tomorrow summary',
    'wellness': 'id at kind title notes amount energy sets reps resistance',
    'reinforcement': 'collection value',
}
CORE = {'profile', 'coordination', 'tasks', 'taskEvents', 'templates', 'plans', 'checks',
        'recovery', 'scoreEvents', 'scoreCorrections', 'sessions'}
OPTIONAL = {'checkText': 'responses', 'responses': 'responses', 'checkChat': 'chat',
            'debriefs': 'chat', 'coachMemory': 'memory', 'taskNotes': 'responses',
            'eventNotes': 'responses', 'recoveryText': 'responses', 'reinforcement': 'intentions'}
KEY = re.compile(r'^[A-Za-z0-9._:+-]{1,250}$')
TOKEN = re.compile(r'^li_[A-Za-z0-9_-]{43}$')
MISSING = object()
RECORD_SCHEMAS = json.loads(Path(__file__).with_name('records-v1.json').read_text(encoding='utf-8'))


class HTTPError(Exception):
    def __init__(self, status, code):
        super().__init__(code)
        self.status = status
        self.code = code


def require(ok, code='invalid_payload', status=400):
    if not ok:
        raise HTTPError(status, code)


def stamp():
    return datetime.now(timezone.utc).isoformat()


def encoded(value):
    return json.dumps(value, separators=(',', ':'), sort_keys=True, ensure_ascii=False, allow_nan=False)


def uid(value):
    try:
        return type(value) is str and str(UUID(value)) == value
    except ValueError:
        return False


def date(value):
    if type(value) is not str or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        return False
    try:
        datetime.strptime(value, '%Y-%m-%d')
        return True
    except ValueError:
        return False


def instant(value):
    if type(value) is not str or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z', value):
        return False
    try:
        datetime.fromisoformat(value[:-1] + '+00:00')
        return True
    except ValueError:
        return False


def matches_schema(value, schema):
    # The protocol generator emits this subset of draft-2020-12.
    if 'anyOf' in schema and not any(matches_schema(value, option) for option in schema['anyOf']):
        return False
    if 'oneOf' in schema and sum(matches_schema(value, option) for option in schema['oneOf']) != 1:
        return False
    if 'const' in schema and value != schema['const'] or 'enum' in schema and value not in schema['enum']:
        return False
    kind, actual = schema.get('type'), type(value)
    if kind == 'object':
        if actual is not dict or not set(schema.get('required', ())) <= value.keys():
            return False
        properties = schema.get('properties', {})
        extras = schema.get('additionalProperties', True)
        for name, child in value.items():
            if 'propertyNames' in schema and not matches_schema(name, schema['propertyNames']):
                return False
            rule = properties.get(name, extras)
            if rule is False or (type(rule) is dict and not matches_schema(child, rule)):
                return False
    elif kind == 'array':
        if actual is not list or not schema.get('minItems', 0) <= len(value) <= schema.get('maxItems', MAX_RECORD):
            return False
        if not all(matches_schema(child, schema.get('items', {})) for child in value):
            return False
    elif kind == 'string':
        if actual is not str or not schema.get('minLength', 0) <= len(value) <= schema.get('maxLength', MAX_RECORD):
            return False
        if 'pattern' in schema and re.search(schema['pattern'], value) is None:
            return False
        format_name = schema.get('format')
        if format_name in ('date-time', 'date', 'uuid') and not {
            'date-time': instant, 'date': date, 'uuid': uid,
        }[format_name](value):
            return False
    elif kind in ('number', 'integer'):
        if actual not in ((int,) if kind == 'integer' else (int, float)):
            return False
        if not schema.get('minimum', -float('inf')) <= value <= schema.get('maximum', float('inf')):
            return False
    elif kind == 'boolean' and actual is not bool or kind == 'null' and value is not None:
        return False
    return True


def open_db(path):
    db = sqlite3.connect(path, timeout=3, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    db.execute('PRAGMA synchronous=FULL')
    db.execute('PRAGMA wal_autocheckpoint=256')
    return db


def initialize(path):
    new = not path.exists()
    if new:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(open_db(path)) as db:
        version = db.execute('PRAGMA user_version').fetchone()[0]
        if version == 0:
            if db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchone():
                raise RuntimeError('Refusing to initialize an unrelated database.')
            db.execute('PRAGMA journal_mode=WAL')
            schema = Path(__file__).with_name('schema.sql').read_text(encoding='utf-8')
            db.executescript('BEGIN IMMEDIATE;\n' + schema + '\nPRAGMA user_version=1;')
            db.execute("INSERT INTO meta VALUES ('id', ?), ('created', ?)", (str(uuid4()), stamp()))
            db.commit()
        elif version != SCHEMA:
            raise RuntimeError('Unsupported database version.')
    if new:
        path.chmod(0o600)


def record(row):
    return {'scope': row['scope'], 'kind': row['kind'], 'entity': row['entity'],
            'revision': row['revision'], 'sequence': row['sequence'], 'payload': json.loads(row['payload'])}


def task_fields(value, full):
    fields = set(FIELDS['tasks'].split())
    if not full:
        fields -= set('id status completedAt deletedAt order seriesId'.split())
    require(type(value) is dict and set(value) == fields)
    require(date(value['day']) and type(value['title']) is str and 0 < len(value['title']) <= 150)
    require(all(value[field] is None or (type(value[field]) is str and
                re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', value[field]))
                for field in ('start', 'due', 'checkpoint')))
    require(not (value['start'] and value['due']) or value['start'] <= value['due'])
    require(value['recurrence'] in ('none', 'daily', 'weekdays', 'weekly'))
    if full:
        require(uid(value['id']) and (value['seriesId'] is None or uid(value['seriesId'])))
        require(value['status'] in ('Planned', 'In progress', 'Completed', 'Rescheduled', 'Excused', 'Cancelled'))


def validate_record(kind, entity, scope, value):
    require(kind in FIELDS and type(entity) is str and KEY.fullmatch(entity), 'invalid_entity')
    require(scope == ('core' if kind in CORE else OPTIONAL.get(kind)) or
            (kind == 'wellness' and scope in WELLNESS), 'invalid_scope')
    if value is None:
        require(kind in {'templates', 'checks', 'checkText', 'checkChat', 'taskNotes', 'eventNotes', 'recoveryText', 'coachMemory',
                         'debriefs', 'wellness'}, 'protected_history')
        return
    require(type(value) is dict and len(encoded(value).encode('utf-8')) <= MAX_RECORD)
    require(matches_schema(value, RECORD_SCHEMAS[kind]))
    fields = set(FIELDS[kind].split())
    required = fields - ({'schedule'} if kind == 'plans' else set())
    require(required <= value.keys() <= fields)
    if kind in ('profile', 'coordination'):
        require(entity == kind)
    elif kind == 'reinforcement':
        collection, row = value['collection'], value['value']
        require(entity == collection + ':' + row['id'])
        if collection == 'opportunities':
            require(bool(row['intentionId']) != bool(row['review']))
            require(instant(row['dueAt']) and instant(row['expiresAt']) and row['dueAt'] < row['expiresAt'])
    elif kind in ('plans', 'debriefs'):
        require(date(entity) and value['day'] == entity)
    else:
        require(value['id'] == entity)
    for field in ('day', 'at', 'originalAt', 'answeredAt', 'firstResponseAt', 'clarificationAt', 'servedAt',
                  'recoveredAt', 'completedAt', 'deletedAt', 'closedAt', 'committedAt', 'startedAt',
                  'resumedAt', 'endedAt'):
        if field in value and value[field] is not None:
            require((date if field == 'day' else instant)(value[field]))
    if kind == 'tasks':
        task_fields(value, True)
    if kind == 'taskEvents':
        require(uid(value['id']) and uid(value['taskId']))
        require(value['kind'] in ('created', 'updated', 'completed', 'rescheduled', 'excused',
                                  'cancelled', 'deleted', 'reopened'))
        task_fields(value['after'], True)
        require(value['after']['id'] == value['taskId'])
        if value['before'] is not None:
            task_fields(value['before'], True)
            require(value['before']['id'] == value['taskId'])
    if kind == 'templates':
        task_fields(value['task'], False)
    if kind == 'profile':
        require(type(value['name']) is str and 0 < len(value['name']) <= 150)
    if kind in ('profile', 'plans') and any(Path(item).is_dir() for item in TZPATH):
        try:
            ZoneInfo(value['zone'])
        except (ValueError, ZoneInfoNotFoundError):
            raise HTTPError(400, 'invalid_timezone') from None
    if 'schedule' in value:
        schedule = value['schedule']
        require(type(schedule) is dict and set(schedule) == set(
            'mode interval times wake sleep weekdays overrides pauseUntil grace'.split()))
    if kind == 'coordination':
        require(value['deviceId'] is None or uid(value['deviceId']))
    if kind == 'plans':
        require(value['kind'] in ('committed', 'rest') and type(value['commitments']) is list
                and len(value['commitments']) <= 1000)
        unique = set()
        for commitment in value['commitments']:
            require(type(commitment) is dict and {'taskId', 'title', 'dueAt'} <= commitment.keys()
                    <= {'taskId', 'title', 'dueAt', 'checkTimes'})
            require(uid(commitment['taskId']) and commitment['taskId'] not in unique
                    and instant(commitment['dueAt']))
            require(type(commitment.get('checkTimes', [])) is list
                    and all(instant(item) for item in commitment.get('checkTimes', [])))
            unique.add(commitment['taskId'])
    if kind == 'checks':
        require(value['status'] in ('pending', 'clarify', 'submitted', 'dismissed')
                and type(value['required']) is bool and type(value['eligible']) is bool
                and instant(value['at']) and instant(value['originalAt'])
                and type(value['grace']) is int and 5 <= value['grace'] <= 720)
        if entity.startswith('schedule:'):
            require(entity == 'schedule:' + value['originalAt'] and value['taskId'] is None)
        if entity.startswith('task:'):
            require(uid(value['taskId']) and entity == 'task:' + value['taskId'] + ':' + value['originalAt'])
    if kind == 'wellness':
        require(value['kind'] == WELLNESS[scope] and uid(entity))
    if kind == 'sessions':
        require(instant(value['endedAt']))
    if kind == 'scoreEvents':
        require(value['version'] == POLICY, 'unsupported_policy', 409)


def merged_fields(base, remote, desired):
    result = remote.copy()
    for field in base.keys() | desired.keys():
        old, new, server = base.get(field, MISSING), desired.get(field, MISSING), remote.get(field, MISSING)
        if new == old or server == new:
            continue
        if server != old:
            return None
        if new is MISSING:
            result.pop(field, None)
        else:
            result[field] = new
    return result


def merge_checks(base, remote, desired):
    """Merge device-local delivery evidence for the same scheduled instant."""
    evidence = {'servedAt', 'eligible', 'recoveredAt'}
    left = {key: value for key, value in remote.items() if key not in evidence}
    right = {key: value for key, value in desired.items() if key not in evidence}
    if base is None:
        result = left if left == right else None
    else:
        result = merged_fields({key: value for key, value in base.items() if key not in evidence}, left, right)
    if result is None or not (remote['at'] == desired['at'] == result['at']):
        return None
    for field in ('servedAt', 'recoveredAt'):
        moments = [item[field] for item in (remote, desired) if item[field]]
        result[field] = min(moments, default=None)
    result['eligible'] = remote['eligible'] or desired['eligible']
    return result


def choose(kind, base_revision, payload, resolution, current, previous):
    remote = current['payload'] if current else None
    revision = current['revision'] if current else 0
    if current and remote == payload:
        return True, remote
    if (kind == 'reinforcement' and remote and payload and base_revision == 0
            and payload['collection'] == 'opportunities' and payload['value']['status'] == 'scheduled'
            and all(payload['value'][field] == remote['value'][field] for field in ('day', 'intentionId', 'review'))):
        return True, remote
    if kind == 'scoreEvents' and remote and payload and payload['id'].startswith(('penalty:', 'final:')):
        return True, remote
    if base_revision == revision:
        if not resolution and current:
            if remote is None and kind in {'tasks', 'wellness'}:
                return False, remote
            if kind == 'tasks' and remote and remote['deletedAt']:
                return False, remote
            if kind == 'plans' and not (remote['kind'] == 'committed' and payload['kind'] == 'rest'
                                       and all(remote.get(key) == value for key, value in payload.items()
                                               if key not in {'kind', 'reason'})
                                       and remote.get('schedule') == payload.get('schedule')):
                return False, remote
            if kind in {'scoreEvents', 'scoreCorrections', 'taskEvents'}:
                return False, remote
        return True, payload
    if resolution or not remote or not payload:
        return False, remote
    if kind == 'checks':
        merged = merge_checks(previous, remote, payload)
    elif previous is None or kind in {'plans', 'scoreEvents', 'scoreCorrections', 'taskEvents'} or (
        kind == 'tasks' and (remote['deletedAt'] or payload['deletedAt'])
    ):
        return False, remote
    else:
        merged = merged_fields(previous, remote, payload)
    return merged is not None, merged


def apply_operation(db, device, scope, op):
    require(type(op) is dict and op.keys() == {
        'opId', 'deviceId', 'kind', 'entity', 'baseRevision', 'operation', 'timestamp',
        'schema', 'payload', 'resolution', 'scope',
    })
    require(uid(op['opId']) and op['deviceId'] == device and type(op['baseRevision']) is int
            and 0 <= op['baseRevision'] <= 2**53 - 1 and instant(op['timestamp'])
            and type(op['resolution']) is bool and op['schema'] == SCHEMA and op['scope'] == scope)
    payload, kind, entity = op['payload'], op['kind'], op['entity']
    require(type(kind) is str and op['operation'] == ('delete' if payload is None else 'put'))
    try:
        validate_record(kind, entity, scope, payload)
    except HTTPError as error:
        if error.code == 'invalid_payload' and kind in FIELDS:
            raise HTTPError(400, 'invalid_record_' + kind) from None
        raise
    fingerprint = sha256(encoded([scope, op]).encode()).hexdigest()
    receipt = db.execute(
        'SELECT r.device AS author, r.request_hash, c.* FROM receipts r JOIN changes c USING(sequence) WHERE r.op=?',
        (op['opId'],),
    ).fetchone()
    if receipt:
        require(receipt['author'] == device and receipt['request_hash'] == fingerprint, 'operation_reused', 409)
        return {'opId': op['opId'], 'status': 'accepted', 'record': record(receipt)}
    head = db.execute(
        'SELECT c.* FROM heads h JOIN changes c USING(sequence) WHERE h.kind=? AND h.entity=?',
        (kind, entity),
    ).fetchone()
    current = record(head) if head else None
    require(not current or current['scope'] == scope, 'invalid_scope')
    base = op['baseRevision']
    require(base <= (current['revision'] if current else 0), 'unknown_revision', 409)
    row = db.execute('SELECT payload FROM changes WHERE kind=? AND entity=? AND revision=?',
                     (kind, entity, base)).fetchone() if base else None
    previous = json.loads(row[0]) if row else None
    accepted, value = choose(kind, base, payload, op['resolution'], current, previous)
    if accepted:
        try:
            validate_record(kind, entity, scope, value)
        except HTTPError:
            accepted = False
    if not accepted:
        return {'opId': op['opId'], 'status': 'conflict', 'record': current}
    if not current or current['payload'] != value:
        revision = (current['revision'] if current else 0) + 1
        seq = db.execute(
            'INSERT INTO changes(scope,kind,entity,revision,payload,device,op,received,resolution)'
            ' VALUES (?,?,?,?,?,?,?,?,?)',
            (scope, kind, entity, revision, encoded(value), device, op['opId'], stamp(), op['resolution']),
        ).lastrowid
        db.execute('INSERT INTO heads VALUES (?,?,?) ON CONFLICT(kind,entity) DO UPDATE SET sequence=excluded.sequence',
                   (kind, entity, seq))
        current = record(db.execute('SELECT * FROM changes WHERE sequence=?', (seq,)).fetchone())
    db.execute('INSERT INTO receipts VALUES (?,?,?,?)', (op['opId'], device, fingerprint, current['sequence']))
    return {'opId': op['opId'], 'status': 'accepted', 'record': current}


def exchange(db, device, body):
    require(type(body) is dict and body.keys() == {'schema', 'policy', 'scope', 'cursor', 'operations'})
    require(body['schema'] == SCHEMA and body['policy'] == POLICY, 'unsupported_version', 409)
    scope, cursor, operations = body['scope'], body['cursor'], body['operations']
    require(type(scope) is str and scope in SCOPES and type(cursor) is int and 0 <= cursor <= 2**53 - 1
            and type(operations) is list and len(operations) <= BATCH)
    db.execute('BEGIN IMMEDIATE' if operations else 'BEGIN')
    try:
        require(db.execute('SELECT 1 FROM devices WHERE id=? AND revoked IS NULL', (device,)).fetchone(),
                'revoked_device', 401)
        seq = db.execute('SELECT coalesce(max(sequence),0) FROM changes').fetchone()[0]
        require(cursor <= seq, 'cursor_ahead', 409)
        receipts = [apply_operation(db, device, scope, op) for op in operations]
        if operations:
            seq = db.execute('SELECT coalesce(max(sequence),0) FROM changes').fetchone()[0]
        changes, size, more = [], 0, False
        rows = db.execute('SELECT * FROM changes WHERE scope=? AND sequence>? ORDER BY sequence LIMIT ?',
                          (scope, cursor, BATCH + 1))
        for row in rows:
            size += len(row['payload'].encode('utf-8')) + 512
            if len(changes) >= BATCH or size > MAX_BODY:
                more = True
                break
            changes.append(record(row))
        db.commit()
        return {'receipts': receipts, 'changes': changes,
                'cursor': changes[-1]['sequence'] if more else seq, 'more': more}
    except BaseException:
        db.rollback()
        raise


class BoundedRequests:
    daemon_threads = True
    request_queue_size = 8

    def __init__(self, address, database):
        self.database = database
        self.started = time.monotonic()
        self.errors = 0
        self.slots = threading.BoundedSemaphore(4)
        self.lock = threading.Lock()
        self.requests = defaultdict(deque)
        super().__init__(address, Handler)

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            try:
                request.sendall(b'HTTP/1.0 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n')
            except OSError:
                pass
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.slots.release()

    def allow(self, key, limit):
        now = time.monotonic()
        with self.lock:
            for old in list(self.requests):
                hits = self.requests[old]
                while hits and now - hits[0] >= 60:
                    hits.popleft()
                if not hits:
                    del self.requests[old]
            hits = self.requests[key]
            if len(hits) >= limit:
                return False
            hits.append(now)
            return True


class Server(BoundedRequests, ThreadingHTTPServer):
    def __init__(self, port, database):
        super().__init__(('127.0.0.1', port), database)


class EnrollmentServer(BoundedRequests, socketserver.ThreadingTCPServer):
    """Accept proxy identity on the owner-only Unix socket."""

    def __init__(self, path, database, owner_login):
        self.owner_login = owner_login
        if not hasattr(socket, 'AF_UNIX'):
            raise RuntimeError('Automatic enrollment requires Unix sockets.')
        self.address_family = socket.AF_UNIX
        parent = path.parent.stat()
        if os.name == 'posix' and (parent.st_mode & 0o077 or parent.st_uid != os.getuid()):
            raise RuntimeError('The enrollment socket directory must be private and owned by Lock It.')
        if path.exists() or path.is_symlink():
            raise RuntimeError('The enrollment socket path already exists.')
        self.bound_socket = None
        super().__init__(str(path), database)
        self.bound_socket = path
        path.chmod(0o600)

    def server_close(self):
        super().server_close()
        if self.bound_socket is not None:
            self.bound_socket.unlink(missing_ok=True)


@contextmanager
def enrollment_listener(path, database, owner_login):
    if not owner_login:
        yield
        return
    with EnrollmentServer(path, database, owner_login) as server:
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield
        finally:
            server.shutdown()
            worker.join()


def device_identity(db, device):
    server_id = db.execute("SELECT value FROM meta WHERE name='id'").fetchone()[0]
    return {'serverId': server_id, 'deviceId': device['id'], 'deviceName': device['name'],
            'schema': SCHEMA, 'policy': POLICY, 'intentions': True}


def register_device(db, name, token):
    """Use the same credential and device identity when a setup request is retried."""
    fingerprint = sha256(token.encode()).hexdigest()
    db.execute('BEGIN IMMEDIATE')
    try:
        row = db.execute('SELECT id, name, revoked FROM devices WHERE token_hash=?',
                         (fingerprint,)).fetchone()
        if row:
            require(row['revoked'] is None, 'revoked_device', 403)
            device = row
        else:
            device = {'id': str(uuid4()), 'name': name}
            db.execute('INSERT INTO devices VALUES (?,?,?,?,NULL)',
                       (device['id'], name, fingerprint, stamp()))
        db.commit()
        return device_identity(db, device)
    except BaseException:
        db.rollback()
        raise


class Handler(BaseHTTPRequestHandler):
    server_version = 'LockItSync'
    sys_version = ''

    def setup(self):
        self.request.settimeout(6)
        super().setup()

    def log_message(self, fmt, *args):
        pass

    def send_json(self, status, body):
        payload = encoded(body).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(payload)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(payload)

    def authenticate(self, db):
        auth = self.headers.get('Authorization', '')
        token = auth[7:] if auth.startswith('Bearer ') else ''
        device = db.execute('SELECT id,name FROM devices WHERE token_hash=? AND revoked IS NULL',
                            (sha256(token.encode()).hexdigest(),)).fetchone() if TOKEN.fullmatch(token) else None
        if not device:
            require(self.server.allow('unauthorized', 45), 'rate_limit', 429)
            raise HTTPError(401, 'invalid_device')
        require(self.server.allow(device['id'], 240), 'rate_limit', 429)
        return device

    def do_GET(self):
        self.route()

    def do_POST(self):
        self.route()

    def read_json(self, maximum_size):
        require(not self.headers.get('Transfer-Encoding') and self.headers.get_content_type() == 'application/json')
        sizes = self.headers.get_all('Content-Length', [])
        require(len(sizes) == 1 and sizes[0].isascii() and sizes[0].isdecimal() and len(sizes[0]) < 10,
                'invalid_length', 411)
        size = int(sizes[0])
        require(0 < size <= maximum_size, 'payload_too_large', 413)
        data = self.rfile.read(size)
        require(len(data) == size, 'invalid_length')
        try:
            return json.loads(data, parse_constant=lambda value: (_ for _ in ()).throw(ValueError(value)))
        except (ValueError, RecursionError):
            raise HTTPError(400, 'invalid_json') from None

    def enroll_device(self, route):
        require(self.command == 'POST' and route in ('/', '/api/v1/enroll'), 'route_not_found', 404)
        require(self.server.allow('enrollment', 30), 'rate_limit', 429)
        body = self.read_json(1024)
        require(not self.headers.get('Origin') and not self.headers.get('Sec-Fetch-Site'),
                'native_enrollment_required', 403)
        require(self.headers.get_all('Tailscale-User-Login', []) == [self.server.owner_login],
                'owner_login_required', 403)
        require(type(body) is dict and body.keys() == {'deviceName', 'token'})
        name, token = body['deviceName'], body['token']
        require(type(name) is str and 1 <= len(name.strip()) <= 64 and name.isprintable())
        require(type(token) is str and TOKEN.fullmatch(token))
        with closing(open_db(self.server.database)) as db:
            self.send_json(200, register_device(db, name.strip(), token))

    def route(self):
        try:
            path = urlsplit(self.path)
            require(not path.query and not path.fragment, 'route_not_found', 404)
            route = path.path.removeprefix('/lock-it')
            if isinstance(self.server, EnrollmentServer):
                self.enroll_device(route)
                return
            method = self.command
            require((method, route) in {('GET', '/api/v1/health'), ('GET', '/api/v1/device'),
                                        ('POST', '/api/v1/exchange')}, 'route_not_found', 404)
            if route == '/api/v1/health':
                require(self.server.allow('health', 60), 'rate_limit', 429)
                with closing(open_db(self.server.database)) as db:
                    db.execute("SELECT value FROM meta WHERE name='id'").fetchone()
                self.send_json(200, {'status': 'ok', 'schema': SCHEMA, 'policy': POLICY,
                                     'version': SERVICE_VERSION, 'build': BUILD_ID,
                                     'capabilities': {'intentions': True}})
                return
            with closing(open_db(self.server.database)) as db:
                device = self.authenticate(db)
                identity = device_identity(db, device)
                if route == '/api/v1/device':
                    self.send_json(200, identity)
                    return
                body = self.read_json(MAX_BODY)
                self.send_json(200, {**identity, **exchange(db, device['id'], body)})
        except HTTPError as error:
            self.send_json(error.status, {'error': error.code})
        except (TypeError, ValueError, RecursionError, OverflowError):
            self.send_json(400, {'error': 'invalid_payload'})
        except (sqlite3.Error, OSError):
            self.server.errors += 1
            try:
                self.send_json(503, {'error': 'storage_unavailable'})
            except OSError:
                pass


def backup(path, destination, keep):
    destination.mkdir(mode=0o700, parents=True, exist_ok=True)
    label = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    temp = destination / (label + '.partial')
    target = destination / (label + '.sqlite3')
    try:
        with closing(open_db(path)) as source, closing(sqlite3.connect(temp)) as copy:
            source.backup(copy, pages=64, sleep=.05)
            if copy.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Backup did not pass SQLite integrity check.')
        with temp.open('r+b') as contents:
            os.fsync(contents.fileno())
        temp.replace(target)
        if os.name == 'posix':
            fd = os.open(destination, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        for expired in sorted(destination.glob('????????T????????????Z.sqlite3'), reverse=True)[keep:]:
            expired.unlink()
    finally:
        temp.unlink(missing_ok=True)
    return target


def stage_restore(source, target):
    """Prepare a backup on a new lineage without opening it to previous devices."""
    if not source.is_file():
        raise RuntimeError('The source backup must already exist.')
    if any(os.path.lexists(str(target) + suffix) for suffix in ('', '-wal', '-shm', '-journal')):
        raise RuntimeError('The destination and SQLite sidecars must be absent.')
    # Work beside the destination so publishing the verified file is atomic.
    with TemporaryDirectory(prefix='.lock-it-restore-', dir=target.parent) as directory:
        staged = Path(directory) / 'sync.sqlite3'
        with closing(sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True)) as original, \
                closing(sqlite3.connect(staged)) as copy:
            original.backup(copy, pages=64, sleep=.05)
            mode = copy.execute('PRAGMA journal_mode=DELETE').fetchone()[0]
            if mode != 'delete' or copy.execute('PRAGMA user_version').fetchone()[0] != SCHEMA:
                raise RuntimeError('Unsupported backup format.')
            if copy.execute('PRAGMA integrity_check').fetchall() != [('ok',)] or \
                    copy.execute('PRAGMA foreign_key_check').fetchone():
                raise RuntimeError('Backup did not pass SQLite integrity checks.')
            with copy:
                if copy.execute("UPDATE meta SET value=? WHERE name='id'", (str(uuid4()),)).rowcount != 1:
                    raise RuntimeError('Backup is missing its server identity.')
                copy.execute('UPDATE devices SET revoked=? WHERE revoked IS NULL', (stamp(),))
        if os.name == 'posix':
            staged.chmod(0o600)
        with staged.open('r+b') as contents:
            os.fsync(contents.fileno())
        # Both operations publish atomically and fail if the destination exists.
        if os.name == 'nt':
            staged.rename(target)
        else:
            os.link(staged, target)
        if os.name == 'posix':
            fd = os.open(target.parent, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--version', action='version', version=f'Lock It Sync {SERVICE_VERSION} ({BUILD_ID})')
    parser.add_argument('--db', type=Path, default=Path('/var/lib/lock-it/sync.sqlite3'))
    commands = parser.add_subparsers(dest='command', required=True)
    serve = commands.add_parser('serve')
    serve.add_argument('--port', type=int, default=8789)
    serve.add_argument('--enrollment-socket', type=Path, default=Path('/run/lockit-sync/enroll.sock'))
    enroll = commands.add_parser('enroll')
    enroll.add_argument('name')
    revoke = commands.add_parser('revoke')
    revoke.add_argument('device')
    commands.add_parser('status')
    commands.add_parser('integrity')
    save = commands.add_parser('backup')
    save.add_argument('directory', type=Path)
    save.add_argument('--keep', type=int, default=14)
    restore = commands.add_parser('stage-restore', help='prepare --db backup at a new path with revoked credentials')
    restore.add_argument('destination', type=Path)
    args = parser.parse_args()
    if args.command == 'stage-restore':
        try:
            stage_restore(args.db, args.destination)
        except (OSError, RuntimeError, sqlite3.Error) as error:
            parser.error(str(error))
        print(args.destination)
        return
    if args.command not in ('serve', 'enroll') and not args.db.is_file():
        parser.error('the sync database must already exist')
    initialize(args.db)
    if args.command == 'serve':
        owner_login = os.environ.get('LOCK_IT_ENROLL_LOGIN', '').strip()
        if owner_login and (len(owner_login) > 254 or '@' not in owner_login or
                            not owner_login.isascii() or any(character.isspace() for character in owner_login)):
            parser.error('LOCK_IT_ENROLL_LOGIN must be the exact Tailscale login for the workspace owner')
        with Server(args.port, args.db) as server, enrollment_listener(args.enrollment_socket, args.db, owner_login):
            print(f'Lock It sync listening on 127.0.0.1:{server.server_port}', flush=True)
            server.serve_forever()
        return
    with closing(open_db(args.db)) as db:
        if args.command == 'enroll':
            if not 1 <= len(args.name.strip()) <= 64 or not args.name.isprintable():
                parser.error('use a device name of 1–64 printable characters')
            device = str(uuid4())
            token = 'li_' + secrets.token_urlsafe(32)
            db.execute('INSERT INTO devices VALUES (?,?,?,?,NULL)',
                       (device, args.name.strip(), sha256(token.encode()).hexdigest(), stamp()))
            print(encoded({'deviceId': device, 'deviceName': args.name.strip(), 'token': token}))
        elif args.command == 'revoke':
            if not uid(args.device) or not db.execute(
                'UPDATE devices SET revoked=? WHERE id=? AND revoked IS NULL', (stamp(), args.device)
            ).rowcount:
                parser.error('no active device with that ID')
        elif args.command == 'status':
            devices = db.execute('SELECT id,name,created,revoked FROM devices ORDER BY created').fetchall()
            activity = db.execute('SELECT count(*) AS changes,max(received) AS last_change FROM changes').fetchone()
            print(encoded({'devices': [dict(item) for item in devices], 'activity': dict(activity),
                           'database_bytes': args.db.stat().st_size,
                           'last_backup': max((item.name for item in (args.db.parent / 'backups').glob('*.sqlite3')),
                                              default=None)}))
        elif args.command == 'integrity':
            if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise SystemExit('integrity check failed')
            print('ok')
        elif args.command == 'backup':
            if not 1 <= args.keep <= 365:
                parser.error('keep must be between 1 and 365')
            print(backup(args.db, args.directory, args.keep))


if __name__ == '__main__':
    main()
