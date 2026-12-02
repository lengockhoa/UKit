import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const IDX = path.resolve('template_project/.claude/ukit/index');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r8-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'src', 'a.js'), 'export function a() { return 1; }\n');
const run = (s, a) => spawnSync(process.execPath, [path.join(IDX, s), ...a], { cwd: tmp, encoding: 'utf8', timeout: 90000 });

describe('round 8: resolve/verify-context keep an intent starting with --', () => {
  for (const s of ['resolve-context.mjs', 'verify-context.mjs']) {
    it(`${s} does not treat "--max-old-space-size exceeded" as a flag`, () => {
      const r = run(s, ['--root', tmp, '--max-old-space-size exceeded']);
      expect(r.stderr).not.toContain('Usage:');
    });
    it(`${s} still ignores real flags`, () => {
      const r = run(s, ['--root', tmp, '--no-outline']);
      expect(r.stderr).toContain('Usage:');
    });
  }
});

describe('round 8: amend-guard rejects paths escaping the handoff root', () => {
  it('../PLAN.md is a usage error', () => {
    const root = path.join(tmp, 'handoff');
    fs.mkdirSync(root, { recursive: true });
    const r = run('amend-guard.mjs', [root, '../PLAN.md']);
    expect(r.status).toBe(2);
  });
  it('in-root file still ok', () => {
    const root = path.join(tmp, 'handoff2');
    fs.mkdirSync(root, { recursive: true });
    const r = run('amend-guard.mjs', [root, 'PLAN.md']);
    expect(r.status).toBe(0);
  });
});

describe('round 8: extractSymbols indexes common exported declaration shapes (src + installed twin)', async () => {
  const src = await import(path.resolve('src/index/buildIndex.js'));
  const mirror = await import(path.resolve('template_project/.claude/ukit/index/lib/index-core.mjs'));
  const cases = [
    ['export abstract class A {}', 'A', 'class'],
    ['export declare class DC {}', 'DC', 'class'],
    ['export function* gen() {}', 'gen', 'function'],
    ['export async function* agen() {}', 'agen', 'function'],
    ['export declare function d(): void;', 'd', 'function'],
    ['export const fn = function () {};', 'fn', 'callable'],
  ];
  for (const [mod, label] of [[src, 'src'], [mirror, 'mirror']]) {
    for (const [code, name, type] of cases) {
      it(`${label}: ${code}`, () => {
        const rows = mod.extractSymbols('a.ts', `${code}\n`);
        expect(rows.some((r) => r.name === name && r.type === type)).toBe(true);
      });
    }
  }
});
