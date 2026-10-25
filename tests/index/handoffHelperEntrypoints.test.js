import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scripts = path.join(root, 'template_project/.claude/ukit/index');
const cases = [
  ['ready-gate', ['unused', 'extra'], 2, 'READY_GATE: usage'],
  ['amend-guard', [], 2, 'AMEND_GUARD: usage'],
  ['plan-count', [], 2, 'PLAN_COUNT: usage'],
  ['source-snapshot', [], 2, 'usage: source-snapshot'],
  ['task-budget-validator', [], 0, 'VERDICT:'],
];

describe('handoff helper realpath entrypoints', () => {
  for (const [name, args, status, output] of cases) {
    it(`${name} executes through directory and renamed file aliases, but not imports`, () => {
      const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-helper-entry-'));
      try {
        const dir = path.join(temp, 'alias');
        const file = path.join(temp, 'renamed.mjs');
        fs.symlinkSync(scripts, dir, process.platform === 'win32' ? 'junction' : 'dir');
        fs.symlinkSync(path.join(scripts, `${name}.mjs`), file, 'file');
        for (const entry of [path.join(dir, `${name}.mjs`), file]) {
          const run = spawnSync(process.execPath, [entry, ...args], { cwd: temp, encoding: 'utf8' });
          expect(run.status, run.stderr).toBe(status);
          expect(run.stdout + run.stderr).toContain(output);
        }
        const imported = spawnSync(process.execPath, ['--input-type=module', '-e',
          `await import(${JSON.stringify(pathToFileURL(file).href)});`], { cwd: temp, encoding: 'utf8' });
        expect(imported.status, imported.stderr).toBe(0);
        expect(imported.stdout + imported.stderr).toBe('');
      } finally {
        fs.rmSync(temp, { recursive: true, force: true });
      }
    });
  }
});
