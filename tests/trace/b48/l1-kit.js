// Lane 1 helpers (no test cases): the b27 fixture repo plus a private snapshot directory, driving the shipped CLI.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { evaluateGate } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { goodResults, writeShadow } from '../../helpers/uveGateLedger.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { CLI, repo } from '../b27/_uve-fixture.js';

export async function project(files, opts) {
  const p = await repo(files, opts);
  p.snaps = path.join(p.home, 'snaps');
  p.env.UKIT_UVE_SNAPSHOTS_DIR = p.snaps;
  p.storage = path.join(p.root, '.ukit', 'storage', 'test-batches');
  p.config = (o) => { fs.mkdirSync(path.join(p.root, '.ukit', 'storage'), { recursive: true }); fs.writeFileSync(path.join(p.root, '.ukit', 'storage', 'test-batches.json'), JSON.stringify(o)); };
  p.runDir = (body) => path.join(p.root, body.runDir);
  p.candidate = (body) => JSON.parse(fs.readFileSync(path.join(p.runDir(body), 'candidate.json'), 'utf8'));
  p.snapshots = () => (fs.existsSync(p.snaps) ? fs.readdirSync(p.snaps) : []);
  p.worktrees = () => p.git('worktree', 'list', '--porcelain').stdout.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
  /** Background CLI run: { child, done: Promise<{status, signal, body}> }. */
  p.start = (args, env = {}) => {
    const child = spawn(process.execPath, [CLI, ...args, '--json', '--root', p.root], { cwd: p.root, env: { ...process.env, ...p.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.resume();
    const done = new Promise((r) => child.on('close', (status, signal) => { let body = null; try { body = JSON.parse(out); } catch { /* killed */ } r({ status, signal, body, out }); }));
    return { child, done };
  };
  return p;
}

export async function until(fn, ms = 60_000) {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error('condition not met in time'); await new Promise((r) => setTimeout(r, 25)); }
}

/** Every regular file below dir, as [path, text]. */
export function texts(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const f = path.join(e.parentPath ?? e.path, e.name); return [f, fs.readFileSync(f, 'utf8')]; });
}

export const t = (imports, value) => `import { it, expect } from 'vitest';\n${imports}\nit('holds', async () => { expect(${value}).toBeTruthy(); });\n`;
export const A = 'tests/subject.test.js'; export const O = 'tests/aside.test.js'; // both have a source of the same name, so the native op knows them
export const BASE = { 'src/subject.js': 'export const subject = 1;\n', 'src/aside.js': 'export const aside = 1;\n', [O]: t("import { aside } from '../src/aside.js';", 'aside'), 'src/v.js': 'export const v = 1;\n' };

/** A project whose tests all passed once, so that its checkpoint describes this very tree. */
export async function passed(files, prepare = () => {}, open = [], from = 'unaffected,unaffected') {
  const p = await project({ ...BASE, ...files }, { index: false }); open.push(p); p.env.UKIT_NATIVE_BIN = resolveHostBinary(); await prepare(p);
  p.pass = async () => { const { body } = await p.json(['run', '--changed']); if (body.verdict !== 'PASS' || body.uve?.checkpoint?.committed === false) throw new Error(`setup run: ${JSON.stringify(body).slice(0, 2000)}`); return body; };
  p.edit = async (edits) => { for (const [f, s] of Object.entries(edits)) p.write(f, s); return p.refresh(); };
  p.plan = async () => (await p.json(['plan', '--changed'])).body.plan;
  p.status = async (edits) => { await p.edit(edits); const plan = await p.plan(); return { plan, a: plan.files[A].status, o: plan.files[O].status, why: plan.files[A].reasons.join('; ') }; };
  await p.refresh(); await p.pass();
  const before = await p.plan(); const start = [before.files[A].status, before.files[O].status].join();
  if (start !== from) throw new Error(`the starting point is not "nothing moved": ${start}`);
  return p;
}

/** Opens the reuse gate of a fixture project the way the maintainers do: recorded good comparisons, evaluated and committed. */
export async function openGate(p) {
  writeShadow(p.root, goodResults());
  const names = ['HOME', 'USERPROFILE']; const had = names.map((k) => process.env[k]); for (const k of names) process.env[k] = p.env[k];
  try { await evaluateGate(p.root, { nativeProbe: async () => true }); } finally { names.forEach((k, i) => { if (had[i] === undefined) delete process.env[k]; else process.env[k] = had[i]; }); }
  p.git('add', '-A'); p.git('commit', '-qm', 'gate');
}
