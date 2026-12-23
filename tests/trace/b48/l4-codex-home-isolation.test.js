// A run that installs or updates UKit under its own HOME must also get its own CODEX_HOME: UKit writes the global Codex
// instructions to $CODEX_HOME, and an exported value of the developer's shell would point that at the real one. Cases: 2.
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { envFor } from '../../../scripts/e2e/lib/update-world.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..');
it('the isolated world pins CODEX_HOME inside its own HOME whatever the shell exports', () => {
  const prev = process.env.CODEX_HOME; process.env.CODEX_HOME = '/somewhere/real';
  try { const e = envFor({ home: '/w/home', prefix: '/w/p', cache: '/w/c', tmp: '/w/t', extra: {} }); expect(e.HOME).toBe('/w/home'); expect(e.CODEX_HOME).toBe(path.join('/w/home', '.codex')); } finally { if (prev === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = prev; }
});
it('no install harness inherits the environment with an isolated HOME and the real CODEX_HOME', () => {
  const bad = []; let seen = 0;
  for (const dir of ['scripts/e2e', 'scripts/release', 'scripts/bench']) for (const f of fs.readdirSync(path.join(REPO, dir)).filter((x) => x.endsWith('.mjs'))) {
    for (const l of fs.readFileSync(path.join(REPO, dir, f), 'utf8').split('\n')) if (/\.\.\.(process\.env|baseEnv),[^}]*\bHOME: [a-zA-Z.]+, USERPROFILE/.test(l) || /^\s*\.\.\.process\.env, HOME:/.test(l)) { seen += 1; if (!/CODEX_HOME:/.test(l)) bad.push(`${dir}/${f}`); }
  }
  expect(seen).toBeGreaterThanOrEqual(7); expect(bad).toEqual([]);
});
