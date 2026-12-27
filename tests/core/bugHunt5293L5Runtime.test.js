import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { updateCompactPressureFromPrompt } from '../../template_project/.claude/ukit/runtime/compact-threshold.mjs';

const TMP_CLEAN = fileURLToPath(new URL('../../template_project/.claude/ukit/runtime/tmp-clean.mjs', import.meta.url));
let base;

beforeEach(async () => {
  base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'l5-runtime-')));
});
afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

describe('lane 5 runtime', () => {
  it.each([[['--idle']], [['--idle', '3h']]])('tmp-clean %s keeps a freshly written file', async (args) => {
    const tmp = path.join(base, 'tmp');
    const sessionRoot = path.join(tmp, 'uk-0123abcd');
    await fs.mkdir(sessionRoot, { recursive: true });
    await fs.writeFile(path.join(sessionRoot, '.ukit-tmp.json'), '{}');
    const file = path.join(sessionRoot, 'work.log');
    await fs.writeFile(file, 'just written');
    const run = spawnSync(process.execPath, [TMP_CLEAN, 'clean', '--project', base, ...args], {
      env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp, HOME: base, USERPROFILE: base, UKIT_TMP_ONLY: '1' },
      encoding: 'utf8',
      timeout: 20000,
    });
    expect(run.status).toBe(0);
    await expect(fs.readFile(file, 'utf8')).resolves.toBe('just written');
  });

  it('keeps decomposed Vietnamese letters in the compact pressure summary', async () => {
    const promptText = 'Sửa lỗi đăng nhập không được'.normalize('NFD');
    const state = await updateCompactPressureFromPrompt(base, { promptText, sessionId: 's1' }, { sessionId: 's1' });
    const summaries = state.recentPrompts.map((entry) => entry.summary).join(' ');
    expect(summaries.normalize('NFC')).toContain('đăng nhập');
  });
});
