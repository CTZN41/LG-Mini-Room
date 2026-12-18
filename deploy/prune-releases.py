#!/usr/bin/env python3
"""Prune inactive Miniroom releases on the Linux host. Default is a dry run."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

ROOT = Path('/opt/lg-miniroom-releases')
LOCK = Path('/run/lg-miniroom-prune.lock')
AI = Path('/opt/lg-miniroom-ai/current')
NAME = re.compile(r'(?:[a-z0-9][a-z0-9-]*-)?[a-f0-9]{10,64}')
REF = re.compile(re.escape(str(ROOT)) + r'/([^/\s\x00"\\]+)')


def command(*args):
    return subprocess.check_output(args, text=True).strip()


def protected():
    names = set()
    for unit in ('miniroom', 'miniroom-ai-intake'):
        if command('systemctl', 'is-active', unit) != 'active':
            raise RuntimeError(unit)
        pid = int(command('systemctl', 'show', unit, '-p', 'MainPID', '--value'))
        path = Path(f'/proc/{pid}/cwd').resolve(strict=True)
        if unit == 'miniroom' and path.parent != ROOT:
            raise RuntimeError('Unrecognized running release')
        names.update(REF.findall(str(path)))
    if not AI.is_symlink() or AI.resolve(strict=True).parent != ROOT:
        raise RuntimeError('Unrecognized AI release')
    names.add(AI.resolve().name)
    for p in Path('/opt').glob('*'):
        if p.is_symlink():
            names.update(REF.findall(str(p.resolve())))
    for p in Path('/proc').glob('[0-9]*'):
        try:
            names.update(REF.findall((p / 'cmdline').read_bytes().decode(errors='replace')))
            for f in (p / 'cwd', p / 'exe', *(p / 'fd').glob('*')):
                try:
                    names.update(REF.findall(os.readlink(f)))
                except (FileNotFoundError, ProcessLookupError):
                    pass
        except (FileNotFoundError, ProcessLookupError):
            pass
    for root in (Path('/etc/systemd/system'), Path('/etc/caddy'), Path('/etc/cron.d')):
        for f in root.rglob('*'):
            if f.is_file() and f.suffix in ('', '.service', '.conf', '.timer', '.socket'):
                names.update(REF.findall(f.read_text(errors='replace')))
    names.update(REF.findall(Path('/proc/self/mountinfo').read_text()))
    return names


def is_release(d):
    if not NAME.fullmatch(d.name) or d.is_symlink() or not d.is_dir():
        return False
    s = d.stat()
    if s.st_uid or s.st_mode & 0o022:
        return False
    for f in ('server.mjs', 'package.json', 'package-lock.json'):
        if (d / f).is_symlink() or not (d / f).is_file():
            return False
    return json.loads((d / 'package.json').read_bytes()).get('name') == 'lg-mini-room'


def has_state(d):
    if (d / '.git').exists() or (d / '.keep').exists():
        return True
    def fail(error):
        raise error
    for folder, dirs, files in os.walk(d, onerror=fail):
        for name in dirs + files:
            if name in ('.git', '.keep', 'uploads', 'backups', 'private') or name.startswith('.env'):
                return True
            if name.endswith(('.sqlite', '.db', '.sqlite3', '.key', '.pem', '-wal', '-shm', '.bak')):
                if Path(folder) / name != d / 'data/furniture.sqlite':
                    return True
    return False


def candidates():
    if ROOT.resolve(strict=True) != ROOT or ROOT.stat().st_uid or ROOT.stat().st_mode & 0o022:
        raise RuntimeError('Unsafe release root')
    live = protected()
    dirs = [d for d in ROOT.iterdir() if is_release(d)]
    if not dirs:
        return []
    dates = command('stat', '-c', '%W', '--', *dirs).splitlines()
    if len(dates) != len(dirs) or any(int(t) <= 0 for t in dates):
        raise RuntimeError('Missing birth times')
    recent = sorted(zip(map(int, dates), dirs), reverse=True)
    if len(recent) <= 5:
        return []
    cutoff = min(recent[4][0], time.time() - 86400)
    return [d for created, d in recent if created < cutoff and d.name not in live and not has_state(d)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    with open(LOCK, 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        plan = {d: d.stat() for d in candidates()}
        print('Eligible:', len(plan), flush=True)
        if not args.apply:
            for d in plan:
                print(d.name)
            return
        if not shutil.rmtree.avoids_symlink_attacks:
            raise RuntimeError('Safe removal unavailable')
        for d, identity in plan.items():
            if (d.parent != ROOT or not is_release(d) or not os.path.samestat(identity, d.stat())
                    or has_state(d) or d.name in protected()):
                raise RuntimeError(f'Release changed or in use: {d.name}')
            shutil.rmtree(d)
            print('Removed', d.name, flush=True)


if __name__ == '__main__':
    main()
