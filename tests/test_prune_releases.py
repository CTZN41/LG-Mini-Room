"""Exercise release selection in an isolated temporary directory."""
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    'prune', Path(__file__).resolve().parents[1] / 'deploy' / 'prune-releases.py')
prune = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prune)


@unittest.skipUnless(sys.platform == 'linux', 'Linux systemd release host')
class TestRetention(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.root = self.base / 'releases'
        self.root.mkdir()
        self.dirs = []
        now = 1800000000
        for i in range(14):
            d = self.root / ('web-%014x' % i)
            d.mkdir()
            (d / 'server.mjs').touch()
            (d / 'package-lock.json').touch()
            (d / 'package.json').write_text('{"name":"lg-mini-room"}')
            self.dirs.append(d)
        # Directory modification order does not determine retention.
        def stat_dates(*args):
            return '\n'.join(str(now - (13-self.dirs.index(d))*86400) for d in args[4:])
        self.live = {self.dirs[0].name}
        for m in [patch.object(prune, 'ROOT', self.root),
                  patch.object(prune, 'protected', return_value=self.live),
                  patch.object(prune, 'command', side_effect=stat_dates),
                  patch.object(prune.time, 'time', return_value=now),
                  patch.object(Path, 'stat', self._as_root(Path.stat))]:
            m.start()
            self.addCleanup(m.stop)

    @staticmethod
    def _as_root(stat):
        def get(path, *args, **kwargs):
            s = list(stat(path, *args, **kwargs))
            s[4] = 0
            return os.stat_result(s)
        return get

    def test_guards(self):
        (self.dirs[1] / '.keep').touch()
        (self.dirs[2] / '.git').mkdir()
        (self.dirs[3] / '.env.local').touch()
        (self.dirs[4] / 'db.sqlite').touch()
        (self.dirs[5] / 'uploads').mkdir()
        (self.dirs[6] / 'package-lock.json').unlink()
        (self.root / 'web-deadbeefcafe').symlink_to(self.dirs[7])
        self.assertEqual(set(prune.candidates()), set(self.dirs[7:9]))

    def test_fail_closed(self):
        with patch.object(prune, 'command', return_value='0'):
            with self.assertRaises(RuntimeError):
                prune.candidates()

    def test_dry_run_and_switch(self):
        with patch.object(prune, 'LOCK', self.base / 'lock'), patch.object(sys, 'argv', ['prune']):
            prune.main()
            self.assertEqual(len(list(self.root.iterdir())), 14)
            sys.argv.append('--apply')
            with patch.object(prune, 'protected', side_effect=[set(), {self.dirs[8].name}]):
                with self.assertRaises(RuntimeError):
                    prune.main()
            self.assertEqual(len(list(self.root.iterdir())), 14)
            prune.main()
            self.assertEqual(set(self.root.iterdir()), {self.dirs[0], *self.dirs[-5:]})


if __name__ == '__main__':
    unittest.main()
