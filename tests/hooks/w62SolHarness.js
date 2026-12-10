// Shared fixture for wave-6 Sol advisor tests: fake `codex` on PATH, seeded git repo, isolated temp dirs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { seedGitRepo } from '../helpers/gitSeed.js';

export const RT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/ukit/runtime');
export const load = (f) => import(pathToFileURL(path.join(RT, f)).href);

export const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] !== 'exec') process.exit(1);
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv: a, input, advisorEnv: process.env.UKIT_SOL_ADVISOR || null }) + '\\n');
  if (process.env.FAKE_MODE === 'quota') { console.error('error: 429 Too Many Requests'); process.exit(1); }
  const finish = () => { fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE || JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] })); process.exit(0); };
  if (process.env.FAKE_MODE === 'slow') setTimeout(finish, 1500); else finish();
});
`;

export function makeWorld(tag) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ukit-w62-${tag}-`)));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, 'CLAUDE.md'), '# rules\n- Use yarn.\n');
  seedGitRepo(tmp);
  const saved = { ...process.env };
  const log = path.join(os.tmpdir(), `ukit-w62-${tag}-log-${process.pid}-${Date.now()}.jsonl`);
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.FAKE_CODEX_LOG = log;
  for (const k of ['FAKE_ADVICE', 'FAKE_MODE', 'UKIT_SOL_ADVISOR']) delete process.env[k];
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const cleanup = () => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(log, { force: true }); };
  return { tmp, calls, cleanup, log };
}
export const advice = (items, assessment = 'adjust') => { process.env.FAKE_ADVICE = JSON.stringify({ assessment, summary: 's', items }); };
export const item = (title, kind = 'concern') => ({ kind, title, why: 'w', evidence: 'e', fix: 'f', confidence: 'confirmed' });
