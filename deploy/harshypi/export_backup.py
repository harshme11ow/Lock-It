"""Publish the latest verified Lock It snapshot to a protected backup input."""

import argparse
from contextlib import closing
import os
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile


def publish(backups: Path, destination: Path):
    snapshots = [item for item in backups.iterdir()
                 if re.fullmatch(r'\d{8}T\d{12}Z\.sqlite3', item.name)
                 and item.is_file() and not item.is_symlink()]
    if not snapshots:
        raise SystemExit('No finalized Lock It snapshot is available.')
    source = max(snapshots)
    with tempfile.NamedTemporaryFile(prefix='.lock-it-', dir=destination.parent, delete=False) as file:
        staged = Path(file.name)
        try:
            with source.open('rb') as original:
                shutil.copyfileobj(original, file, length=64 * 1024)
            file.flush()
            os.fsync(file.fileno())
            with closing(sqlite3.connect(staged.as_uri() + '?mode=ro&immutable=1', uri=True)) as db:
                if (db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]
                        or db.execute('PRAGMA user_version').fetchone() != (1,)
                        or not db.execute("SELECT value FROM meta WHERE name='id'").fetchone()):
                    raise SystemExit('The Lock It export did not pass integrity verification.')
            staged.chmod(0o640)
            staged.replace(destination)
            directory = os.open(destination.parent, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
        finally:
            staged.unlink(missing_ok=True)
    print(f'Published verified Lock It backup {source.name}', flush=True)


if __name__ == '__main__':
    arguments = argparse.ArgumentParser(description=__doc__)
    arguments.add_argument('--source', type=Path, default=Path('/var/lib/lock-it/backups'))
    arguments.add_argument('--destination', type=Path,
                           default=Path('/var/lib/homelab-lockit-export/lock-it.sqlite3'))
    options = arguments.parse_args()
    if options.destination.is_symlink():
        raise SystemExit('Refusing to publish to a symbolic link.')
    publish(options.source.resolve(), options.destination.absolute())
