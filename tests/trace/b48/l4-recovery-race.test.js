// V5-08, lane 4: two sessions ask at the same moment on the packed, installed package. Cases: 3, heavy fixture (one project).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { host } from './l5-admission.js';
import { mkBase, packPrefix, readJson } from './l5-installed.js';
import { MASTER, shipProject } from './l5-recovery-drive.js';

const base = mkBase('race'); const ROUNDS = 6; let x; let y; let prefix;
const go = (h, ...a) => new Promise((done) => { const c = spawn(process.execPath, [path.join(prefix.pkg, 'bin/ukit'), 'mission', ...a, '--session', h.sid], { cwd: h.root, env: { ...prefix.env, CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: h.sid }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); c.on('close', (exit) => done({ exit, out })); });
const both = (...a) => Promise.all([x, y].map((h) => go(h, ...a)));

beforeAll(() => {
  prefix = packPrefix(base); const { root } = shipProject(base, 'race', prefix); x = host(prefix, root, 'left'); y = host(prefix, root, 'right'); x.say(MASTER); y.hook('SessionStart', null, { source: 'startup' }); y.say('tiếp tục');
}, 300_000);
afterAll(() => { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });

describe('V5-08 two sessions at the same moment', () => {
  it('V5-08 the lease of a task goes to exactly one of two sessions that ask together, and the other is told so', async () => {
    expect(y.active()).toBe(x.active());
    for (let i = 0; i < ROUNDS; i += 1) {
      const r = await both('controller', 'acquire'); expect(r.map((q) => q.exit).sort()).toEqual([0, 1]); const won = r.findIndex((q) => q.exit === 0); expect(readJson(path.join(x.storage, 'mission', x.active(), 'controller.json')).owner).toBe(['left', 'right'][won]); expect(r[1 - won].out).toMatch(/controller-held|busy/); expect([x, y][won].mission('controller', 'release').exit).toBe(0);
    }
  }, 240_000);
  it('V5-08 the same side effect is begun by exactly one of two sessions that ask together, as one attempt', async () => {
    for (let i = 0; i < ROUNDS; i += 1) { const r = await both('plan', 'intent', `E${i}`, `send message ${i}`, 'mail'); expect(r.map((q) => q.exit).sort()).toEqual([0, 1]); expect(r.find((q) => q.exit === 1).out).toMatch(/controller-held|busy|unreconciled-intent/); }
    const m = JSON.parse(x.mission('plan', 'json').stdout).mutations; expect(m.map((q) => [q.id, q.status, q.attempt])).toEqual(Array.from({ length: ROUNDS }, (_, i) => [`E${i}`, 'unknown', 1]));
  }, 240_000);
  it('V5-08 one session that asks twice at the same moment begins the side effect once, and the second call is told it is already open', async () => {
    const z = [x, y].find((h) => h.mission('plan', 'intent', 'F0', 'send first', 'mail').exit === 0); expect(z).toBeTruthy();
    for (let i = 1; i <= ROUNDS; i += 1) { const r = await Promise.all([z, z, z].map((h) => go(h, 'plan', 'intent', `F${i}`, `send note ${i}`, 'mail'))); expect(r.map((q) => q.exit).sort()).toEqual([0, 1, 1]); for (const q of r.filter((v) => v.exit === 1)) expect(q.out).toMatch(/unreconciled-intent|busy/); }
    const m = JSON.parse(z.mission('plan', 'json').stdout).mutations.filter((q) => q.id.startsWith('F')); expect(m.map((q) => [q.id, q.status, q.attempt])).toEqual(Array.from({ length: ROUNDS + 1 }, (_, i) => [`F${i}`, 'unknown', 1]));
  }, 240_000);
});
