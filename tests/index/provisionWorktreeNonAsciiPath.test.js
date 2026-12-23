// A project folder with Vietnamese letters: the prepared worktree gets the runtime and the index in its own folder. On Windows
// Node's native directory copy writes such paths to another folder without an error, so this file also runs on the Windows CI.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';

const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit nền tảng ')));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

it('copies .claude and the index into the worktree of a project with a non-ASCII path', () => {
  const main = path.join(dir, 'dự án'); const wt = path.join(dir, 'bản sao');
  const files = { '.claude/ukit/x.mjs': 'export const x = 1;\n', '.claude/kỹ năng/đọc.md': 'nội dung\n', '.cache/index/files.json': '{}\n', '.cache/index/con/tệp.json': '[]\n', '.ukit/storage/config.json': '{}\n', 'node_modules/a.js': '\n' };
  for (const [rel, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(main, rel)), { recursive: true }); fs.writeFileSync(path.join(main, rel), text); }
  execFileSync('git', ['init', '-q', main]); fs.mkdirSync(wt); execFileSync('git', ['init', '-q', wt]);
  const before = fs.readdirSync(dir).sort();
  const r = spawnSync(process.execPath, [path.resolve('template_project/.claude/ukit/index/provision-worktree.mjs'), wt, '--main-root', main], { encoding: 'utf8', timeout: 60_000 });
  expect(r.status, r.stderr).toBe(0);
  for (const rel of Object.keys(files).filter((f) => /^\.(claude|cache)/.test(f))) expect(fs.readFileSync(path.join(wt, rel), 'utf8'), rel).toBe(files[rel]);
  expect(fs.readdirSync(dir).sort()).toEqual(before); // nothing landed beside it under a garbled name
});
