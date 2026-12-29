// fetch-fonts.mjs did nothing, with exit 0, when reached through a linked skills folder (bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/canvas-design/scripts');
const dirs = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

describe('canvas-design fetch-fonts.mjs', () => {
  it('runs when the skills folder is reached through a link', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-fonts-'));
    dirs.push(dir);
    fs.cpSync(SCRIPTS, path.join(dir, 'real'), { recursive: true });
    fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'linked'), 'junction');
    const res = spawnSync(process.execPath, [path.join(dir, 'linked', 'fetch-fonts.mjs'), '--list'], { encoding: 'utf8', timeout: 30_000 });
    expect(res.stdout).toContain('Outfit');
  });
});
