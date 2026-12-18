import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../helpers/gitSeed.js';

export const ROOT = path.resolve('.');
export const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime');
export const sol = await import(pathToFileURL(path.join(RT, 'sol-review.mjs')).href);
export const SID = 'w108-sess';

// Scripted fake codex: call N answers with <FAKE_DIR>/r<N>.json; __exit simulates a quota failure.
const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === 'exec') {
  const dir = process.env.FAKE_DIR; const out = val('-o');
  const input = fs.readFileSync(0, 'utf8');
  const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1;
  fs.writeFileSync(path.join(dir, 'call-' + n + '.txt'), input);
  let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, 'r' + n + '.json'), 'utf8')); } catch { r = { verdict: 'PENDING' }; }
  if (r.__exit) { console.error('quota exceeded'); process.exit(1); }
  fs.writeFileSync(out, JSON.stringify(r)); process.exit(0);
}
process.exit(0);
`;

export function makeReview() {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w108sr-')));
  const fdir = path.join(tmp, 'fake'); fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(tmp, 'a.txt'), 'x\n');
  seedGitRepo(tmp);
  const saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.FAKE_DIR = fdir;
  sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
  sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
  fs.mkdirSync(path.join(tmp, '.ukit/storage/cache/route-state'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' }));
  const h = {
    tmp, fdir,
    calls: () => fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length,
    prompt: (i) => fs.readFileSync(path.join(fdir, `call-${i}.txt`), 'utf8'),
    script: (...rs) => rs.forEach((r, i) => fs.writeFileSync(path.join(fdir, `r${i + 1}.json`), JSON.stringify(r))),
    task: () => sol.readSolState(tmp, SID).tasks.T1,
    plan: (txt, counter) => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: txt, counter }),
    ids: (phase = 'plan') => h.task().review[phase].findings.map((f) => f.id),
    cleanup: () => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); },
  };
  return h;
}
export const F = (o = {}) => ({ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'validation layer is missing', issue: 'input validation is absent in the handler', evidence: 'src/a.js', new_evidence: '', verify: 'run the handler test', ...o });
export const V = (verdict, findings = []) => ({ verdict, grounds: ['g'], findings });
export const cn = (ids, decision = 'ACCEPTED', evidence = 'verified in src/a.js line by line') => ids.map((id) => ({ id, decision, evidence, action: 'act' }));
