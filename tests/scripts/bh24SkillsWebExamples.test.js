// The webapp-testing examples save where a user machine can write (bug hunt 24).
// playwright is a stand-in: its screenshot writes the file and creates no folders.
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';

const EXAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/webapp-testing/examples');
const STAND_IN = `
class Any:
    def __getattr__(self, name): return lambda *a, **k: Any()
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def __iter__(self): return iter([])
    def __len__(self): return 0
    @property
    def chromium(self): return Any()
    def screenshot(self, path=None, **k): open(path, 'wb').close()
def sync_playwright(): return Any()
`;
const dirs = [];
afterAll(() => { for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true }); });

describe('webapp-testing examples', () => {
  it.each(['console_logging.py', 'static_html_automation.py'])('%s runs to the end and saves its output', (name) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-web-'));
    dirs.push(dir);
    fs.mkdirSync(path.join(dir, 'playwright'));
    fs.writeFileSync(path.join(dir, 'playwright/__init__.py'), '');
    fs.writeFileSync(path.join(dir, 'playwright/sync_api.py'), STAND_IN);
    const res = spawnSync(cachedTestPythonSite().python, ['-B', path.join(EXAMPLES, name)], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, PYTHONPATH: dir, TMPDIR: dir, TEMP: dir, TMP: dir, HOME: dir, USERPROFILE: dir },
    });
    expect(res.status, res.stderr).toBe(0);
    expect(fs.readdirSync(dir).some((file) => /\.(log|png)$/.test(file))).toBe(true);
  });
});
