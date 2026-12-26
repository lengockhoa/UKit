// Child of c69-2.test.js: runs the candidate-drift contract against the runtime copy in argv[2], one real git repo and one
// mission per clause under argv[3]. Prints {clause: observed outcome}.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , runtime, work] = process.argv;
const load = (f) => import(pathToFileURL(path.join(runtime, 'mission', f)));
const [graph, journal, store, closure] = await Promise.all(['graph.mjs', 'journal.mjs', 'store.mjs', 'closure.mjs'].map(load));

async function observe(name, { evidence = {}, raw, change = () => {} }) {
  const root = path.join(work, name); fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: root, stdio: 'ignore' });
  const write = (f, t) => fs.writeFileSync(path.join(root, f), t);
  write('.gitignore', '.ukit/\n.claude/\n'); write('src/a.js', 'one\n'); write('src/b.js', 'one\n');
  git('init', '-q'); git('add', '.'); git('commit', '-q', '-m', 'base');
  write('src/a.js', 'verified\n');
  const { missionId } = store.ensureMission({ projectRoot: root, sessionKey: 's1' });
  const ctx = { projectRoot: root, missionId, sessionKey: 's1' };
  const g = await graph.loadGraph(ctx);
  const { prompt } = await journal.recordPrompt({ ...ctx, text: 'Add the export button.' });
  const req = g.addRequirement({ promptId: prompt.promptId, text: 'Add the export button' });
  const task = g.addTask({ reqIds: [req.id], title: 'export' });
  const ac = g.addAc({ taskId: task.id, reqId: req.id });
  if (raw) g.apply('ac.update', { id: ac.id, evidence: { ts: Date.now(), missionId, ...raw } });
  else g.recordEvidence(ac.id, { kind: 'test', ref: 'suite', ...evidence });
  await graph.persistGraph(g, ctx);
  change({ git, write });
  const r = await closure.closureCheck(ctx);
  return r.stale?.length ? `stale: ${[r.stale[0].reason, ...r.stale[0].files].filter(Boolean).join(' ')}` : r.verdict;
}

const seen = {};
for (const [name, spec] of Object.entries({
  untouched: {},
  'edited after the run': { change: ({ write }) => write('src/b.js', 'two\n') },
  'verified diff committed': { change: ({ git }) => git('commit', '-q', '-am', 'land') },
  'other content committed': { change: ({ git, write }) => { write('src/a.js', 'two\n'); git('commit', '-q', '-am', 'land'); } },
  'another file than the bound one edited': { evidence: { files: ['src/a.js'] }, change: ({ write }) => write('src/b.js', 'two\n') },
  'the bound file edited': { evidence: { files: ['src/a.js'] }, change: ({ write }) => write('src/a.js', 'two\n') },
  'recorded before candidates existed': { raw: { kind: 'test', ref: 'old' }, change: ({ write }) => write('src/b.js', 'two\n') },
})) {
  try { seen[name] = await observe(name.replaceAll(' ', '-'), spec); } catch (e) { seen[name] = `error: ${e.message}`; }
}
process.stdout.write(JSON.stringify(seen));
