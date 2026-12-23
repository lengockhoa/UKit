// V5-05:286 on a real update: which file owns each worker preset, per host, before and after. No assertions here.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { installed } from './_l3-installed.js';

export const PRESETS = ['bug-debugger', 'code-reviewer', 'feature-implementer', 'handoff-planner', 'ukit-deep-reasoner', 'ukit-small-task-maintainer', 'ukit-vision-analyst'];
export const HOSTS = { claude: '.claude/agents', omp: '.omp/agents' };
export const OWN = '---\nname: owner-auditor\ndescription: Owner preset.\nmodel: sonnet\n---\nCheck the ledger.\n';
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const RECORD = '.claude/ukit/.ukit/install.json';

// Every file below the agents directories (whatever its extension), the project's and the user's, with the name it declares.
export function inventory(I) {
  const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
  const rec = I.json(RECORD).files.map((f) => (typeof f === 'string' ? f : f.p));
  const rows = (base) => walk(base).map((f) => { const s = fs.readFileSync(f, 'utf8'); return { file: path.relative(base, f), name: /^name:\s*["']?([^\s"']+)/m.exec(s.split('---')[1] ?? '')?.[1] ?? null, sha: sha(s) }; }).sort((a, b) => a.file.localeCompare(b.file));
  return Object.fromEntries(Object.entries(HOSTS).map(([h, d]) => [h, { files: rows(I.file(d)), user: rows(path.join(I.home, d)), recorded: rec.filter((p) => p.startsWith(`${d}/`)).sort() }]));
}
export const owners = (inv, name) => [...inv.files, ...inv.user].filter((f) => f.name === name).map((f) => f.file);

export function presetOwner({ first, second, tag, edited = [] }) {
  const I = installed({ 'README.md': 'fixture\n' }, tag, first); const steps = [];
  const clean = (s) => s.replaceAll(I.root, '<work>').split('\n').filter((l) => /agents\/|error|warn|note:|version|^ukit |preset|duplicate|done|complete|kept|retired|removed|prune/i.test(l) && !/^- \[(unchanged|create)\]/.test(l)).join('\n').slice(0, 2500);
  const cli = (label, ...a) => { const r = I.ukit(...a); steps.push({ label, command: `ukit ${a.join(' ')}`, exit: r.exit, out: clean(r.out) }); };
  const look = (label) => steps.push({ label, inventory: inventory(I), record: I.json(RECORD).version });
  cli('install predecessor', 'install'); cli('predecessor version', '--version');
  for (const d of Object.values(HOSTS)) I.put(`${d}/owner-auditor.md`, OWN);
  for (const rel of edited) I.put(rel, `${I.read(rel)}\nOwner note.\n`);
  look('before'); I.cli = second; cli('candidate version', '--version');
  cli('update', 'install'); look('after update'); cli('second update', 'install'); look('after second update'); cli('status', 'status');
  // Control: an old copy left beside the new one under another file name must be seen by the same count and by `ukit status`.
  for (const d of Object.values(HOSTS)) I.put(`${d}/old-reviewer.md`, I.read(`${d}/code-reviewer.md`));
  look('control: leftover planted'); cli('control: status', 'status');
  try { I.clean(); } catch { /* a hook child may still write */ }
  return steps;
}
