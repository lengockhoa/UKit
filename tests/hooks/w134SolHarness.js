import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { seedGitRepo } from '../helpers/gitSeed.js';

export const RT = path.resolve('template_project/.claude/ukit/runtime');
export const load = (f) => import(pathToFileURL(path.join(RT, f)).href);
export const SID = 'w134-sess';

// Scripted fake codex: call N answers <dir>/r<N>.json after an optional __delayMs; signals start via <dir>/started-N.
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
  const write = () => { const { __delayMs, ...v } = r; fs.writeFileSync(out, JSON.stringify(v)); process.exit(0); };
  if (r.__delayMs) setTimeout(write, r.__delayMs); else write();
} else process.exit(0);
`;

export async function makeWorld(tag) {
  const sol = await load('sol-review.mjs');
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ukit-w134-${tag}-`)));
  const fdir = path.join(tmp, 'fake'); fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'bin')); fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, '.gitignore'), 'fake/\nbin/\n.ukit/\n');
  seedGitRepo(tmp);
  const saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.FAKE_DIR = fdir;
  sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
  sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
  fs.mkdirSync(path.join(tmp, '.ukit/storage/cache/route-state'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.ukit/storage/cache/route-state', `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' }));
  const script = (...rs) => rs.forEach((r, i) => fs.writeFileSync(path.join(fdir, `r${i + 1}.json`), JSON.stringify(r)));
  return { sol, tmp, fdir, script, cleanup: () => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); } };
}
