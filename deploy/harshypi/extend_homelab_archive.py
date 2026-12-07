"""Add an optional Lock It member to the existing HomeLab backup archive."""

import argparse
import ast
import os
from pathlib import Path
import stat
import tempfile

SNAPSHOT = "JOB_SNAPSHOT = Path('/var/lib/homelab-job-scout-export/jobs.sqlite3')"
JOB = """        try:
            if JOB_SNAPSHOT.is_file() and time.time() - JOB_SNAPSHOT.stat().st_mtime <= MAX_SNAPSHOT_AGE:
                collect(archive, JOB_SNAPSHOT, 'job-scout/jobs.sqlite3')
        except PermissionError:
            pass
"""
LOCK_IT = """        try:
            if LOCK_IT_SNAPSHOT.is_file() and time.time() - LOCK_IT_SNAPSHOT.stat().st_mtime <= MAX_SNAPSHOT_AGE:
                collect(archive, LOCK_IT_SNAPSHOT, 'lock-it/lock-it.sqlite3')
        except PermissionError:
            pass
"""


def extend(path: Path, backup: Path):
    if path.is_symlink():
        raise SystemExit('Use the existing regular HomeLab backup source file.')
    original = path.read_text(encoding='utf-8')
    if 'LOCK_IT_SNAPSHOT' in original:
        if LOCK_IT in original:
            print('HomeLab backup already includes the optional Lock It export.')
            return
        raise SystemExit('Review the existing Lock It backup integration.')
    if original.count(SNAPSHOT) != 1 or original.count(JOB) != 1:
        raise SystemExit('HomeLab backup source differs from the audited version.')
    updated = original.replace(SNAPSHOT, SNAPSHOT + "\nLOCK_IT_SNAPSHOT = Path('/var/lib/homelab-lockit-export/lock-it.sqlite3')")
    updated = updated.replace(JOB, JOB + LOCK_IT)
    ast.parse(updated)
    with backup.open('x', encoding='utf-8') as saved:
        saved.write(original)
    mode = stat.S_IMODE(path.stat().st_mode)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as stream:
        staged = Path(stream.name)
        try:
            stream.write(updated)
            stream.flush()
            os.fsync(stream.fileno())
            staged.chmod(mode)
            if path.read_text(encoding='utf-8') != original:
                raise SystemExit('HomeLab backup source changed during the edit.')
            staged.replace(path)
        finally:
            staged.unlink(missing_ok=True)
    print('HomeLab archive now includes a recent verified Lock It snapshot when available.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('backup', type=Path)
    arguments = parser.parse_args()
    extend(arguments.source, arguments.backup)
