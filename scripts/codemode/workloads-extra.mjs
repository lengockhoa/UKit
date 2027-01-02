// Extra Code Mode benchmark workloads (requirements 201-210, 220, 639, 745-754): repository inventory, structured-data filtering,
// log and test-output aggregation (UVE-style), deterministic comparison, metadata extraction, Sol Review evidence gathering,
// interrupted-run recovery, and a run over the real UKit tree (read-only).
//
// Each workload is two source strings, so both arms run the SAME logic:
//   plan   = body of `async (call, many) => data`   call(tool, args) -> one tool result; many([[tool, args], ...]) -> results in order
//   reduce = body of `(data) => answer`             pure, deterministic, JSON-serialisable
// The traditional arm runs the plan with one model round trip per tool call; the Code Mode arm embeds both in one program
// (`many` batches 16 calls through tools.parallel). No dependency on baseline.mjs (baseline.mjs imports this file).
import fs from 'node:fs';
import path from 'node:path';

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

export const PRELUDE = `const call = (t, a) => tools[t](a);
const many = async (reqs) => { const out = [];
  for (let i = 0; i < reqs.length; i += 16) out.push(...await Promise.all(tools.parallel(reqs.slice(i, i + 16).map(([tool, args]) => ({ tool, args })))));
  return out; };`;

/** Turn {plan, reduce} sources into the workload shape bench.mjs runs: traditional(one), program. */
export function fromSources({ id, title, suitable = true, taskShape, plan, reduce, real = false }) {
  const planFn = new AsyncFunction('call', 'many', plan);
  const reduceFn = new Function('d', reduce); // eslint-disable-line no-new-func
  return {
    id, title, suitable, taskShape, real,
    async traditional(one) {
      const call = (t, a) => one(t, a);
      const many = async (reqs) => { const out = []; for (const [t, a] of reqs) out.push(await one(t, a)); return out; };
      return reduceFn(await planFn(call, many));
    },
    program: `${PRELUDE}\nconst plan = async (call, many) => {\n${plan}\n};\nconst reduce = (d) => {\n${reduce}\n};\nreturn reduce(await plan(call, many));`,
  };
}

const GLOB_READ = (pattern, extra = '') => `const g = await call('glob', { pattern: '${pattern}', maxEntries: 5000 });
const paths = [...g.paths].sort();
const r = await many(paths.map((p) => ['read', { path: p${extra} }]));
return { paths, texts: r.map((x) => x.text) };`;

export const EXTRA_SPECS = Object.freeze([
  {
    id: 'repo-inventory', title: 'inventory src: files per extension and directory, and how many files use ES module syntax (201, 203, 745)',
    taskShape: { expectedToolCalls: 100, intermediateBytesEstimate: 9_000 },
    plan: GLOB_READ('src/**/*.*', ', lines: 3'),
    reduce: `const ext = {}; const dir = {};
d.paths.forEach((p, i) => { const e = p.slice(p.lastIndexOf('.') + 1); const k = p.split('/').slice(0, 2).join('/');
  ext[e] = ext[e] || { files: 0, esm: 0 }; ext[e].files += 1; if (d.texts[i].startsWith('import ') || d.texts[i].includes('\\nimport ')) ext[e].esm += 1; dir[k] = (dir[k] || 0) + 1; });
return { files: d.paths.length, ext, dirs: Object.keys(dir).sort().map((k) => [k, dir[k]]) };`,
  },
  {
    id: 'config-inspection', title: 'inspect structured configuration: enabled services, summed limits, feature flags (205)',
    taskShape: { expectedToolCalls: 6, intermediateBytesEstimate: 3_000 },
    plan: GLOB_READ('services/svc-*.json'),
    reduce: `const docs = d.texts.map((t) => JSON.parse(t));
return { enabled: docs.filter((x) => x.enabled).map((x) => [x.name, x.port]), memTotal: docs.reduce((n, x) => n + x.limits.mem, 0), featureB: docs.filter((x) => x.features.b).map((x) => x.name) };`,
  },
  {
    id: 'structured-filter', title: 'filter large JSON records: failed and slow, counted per owner (206, 747)',
    taskShape: { expectedToolCalls: 8, intermediateBytesEstimate: 45_000 },
    plan: GLOB_READ('data/records-*.json'),
    reduce: `const per = {}; let total = 0;
for (const t of d.texts) for (const r of JSON.parse(t)) { total += 1; if (r.status === 'failed' && r.ms > 300) { const o = per[r.owner] = per[r.owner] || { n: 0, maxMs: 0 }; o.n += 1; o.maxMs = Math.max(o.maxMs, r.ms); } }
return { files: d.paths.length, total, owners: Object.keys(per).sort().map((k) => [k, per[k].n, per[k].maxMs]) };`,
  },
  {
    id: 'log-aggregation', title: 'aggregate application logs: level counts, ERROR per component, first ERROR (207)',
    taskShape: { expectedToolCalls: 6, intermediateBytesEstimate: 25_000 },
    plan: GLOB_READ('logs/app-*.log'),
    reduce: `const lv = {}; const err = {}; let first = null;
d.texts.forEach((t, i) => t.split('\\n').forEach((l, n) => { const m = /^(\\S+) (\\w+) (\\w+) /.exec(l); if (!m) return; lv[m[2]] = (lv[m[2]] || 0) + 1;
  if (m[2] === 'ERROR') { err[m[3]] = (err[m[3]] || 0) + 1; if (!first || m[1] < first[0]) first = [m[1], d.paths[i] + ':' + (n + 1)]; } }));
return { levels: Object.keys(lv).sort().map((k) => [k, lv[k]]), errorsByComponent: Object.keys(err).sort().map((k) => [k, err[k]]), firstError: first };`,
  },
  {
    id: 'test-output-aggregation', title: 'UVE-style test-output aggregation: pass/fail/time totals, slowest tests, every failure kept with a raw-evidence pointer (208, 639, 750, 752, 634)',
    taskShape: { expectedToolCalls: 8, intermediateBytesEstimate: 30_000 },
    plan: GLOB_READ('reports/test-*.log'),
    reduce: `let pass = 0, fail = 0, ms = 0; const all = []; const failures = [];
d.texts.forEach((t, i) => { const lines = t.split('\\n'); lines.forEach((l, n) => { const m = /^(PASS|FAIL) (\\S+) (\\d+)ms$/.exec(l); if (!m) return;
  const x = Number(m[3]); ms += x; all.push([m[2], x]);
  if (m[1] === 'PASS') pass += 1; else { fail += 1; const detail = []; for (let k = n + 1; k < lines.length && /^ /.test(lines[k]); k += 1) detail.push(lines[k].trim());
    failures.push({ test: m[2], evidence: d.paths[i] + ':' + (n + 1), detail }); } }); });
all.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
return { files: d.paths.length, pass, fail, ms, slowest: all.slice(0, 3), failures };`,
  },
  {
    id: 'deterministic-compare', title: 'compare two snapshot directories file by file and report the first differing line (209)',
    taskShape: { expectedToolCalls: 20, intermediateBytesEstimate: 6_000 },
    plan: `const a = (await call('glob', { pattern: 'snapshots/a/*.txt', maxEntries: 5000 })).paths.sort();
const b = a.map((p) => p.replace('snapshots/a/', 'snapshots/b/'));
const r = await many([...a, ...b].map((p) => ['read', { path: p }]));
return { a, left: r.slice(0, a.length).map((x) => x.text), right: r.slice(a.length).map((x) => x.text) };`,
    reduce: `const diffs = [];
d.a.forEach((p, i) => { const l = d.left[i].split('\\n'); const r = d.right[i].split('\\n'); const n = Math.max(l.length, r.length);
  for (let k = 0; k < n; k += 1) if (l[k] !== r[k]) { diffs.push([p.slice(p.lastIndexOf('/') + 1), k + 1]); break; } });
return { compared: d.a.length, differing: diffs.length, diffs };`,
  },
  {
    id: 'metadata-extraction', title: 'extract front-matter metadata from many documents and group it (210)',
    taskShape: { expectedToolCalls: 12, intermediateBytesEstimate: 5_000 },
    plan: GLOB_READ('meta/*.md', ', lines: 6'),
    reduce: `const owner = {}; const status = {}; let latest = '';
for (const t of d.texts) { const f = {}; for (const m of t.matchAll(/^(owner|status|updated): (.+)$/gm)) f[m[1]] = m[2];
  owner[f.owner] = (owner[f.owner] || 0) + 1; status[f.status] = (status[f.status] || 0) + 1; if (f.updated > latest) latest = f.updated; }
return { docs: d.paths.length, owners: Object.keys(owner).sort().map((k) => [k, owner[k]]), status: Object.keys(status).sort().map((k) => [k, status[k]]), latest };`,
  },
  {
    id: 'sol-evidence', title: 'Sol Review evidence gathering: per listed file its size, head, and matching lines with path:line provenance (751)',
    taskShape: { expectedToolCalls: 19, intermediateBytesEstimate: 12_000 },
    plan: `const m = await call('read', { path: 'evidence/manifest.txt' });
const files = m.text.split('\\n').filter(Boolean).sort();
const stats = await many(files.map((p) => ['stat', { path: p }]));
const heads = await many(files.map((p) => ['read', { path: p, lines: 2 }]));
const hits = await many(files.map((p) => ['grep', { pattern: 'export const v1', path: p, maxMatches: 5 }]));
return { files, stats, heads, hits };`,
    reduce: `return d.files.map((p, i) => ({ path: p, size: d.stats[i].size, head: d.heads[i].text.split('\\n').slice(0, 2), matches: d.hits[i].matches.map((x) => p + ':' + x.line) }));`,
  },
  {
    id: 'interrupted-recovery', title: 'interrupted-run recovery: reconcile a step journal against the files on disk and list what to resume (754)',
    taskShape: { expectedToolCalls: 9, intermediateBytesEstimate: 2_000 },
    plan: `const j = JSON.parse((await call('read', { path: 'recovery/journal.json' })).text);
const st = await many(j.steps.map((s) => ['stat', { path: s.output }]));
return { steps: j.steps, st };`,
    reduce: `const out = { done: [], resume: [], repair: [] };
d.steps.forEach((s, i) => { const there = d.st[i].exists && d.st[i].size > 0;
  if (s.state === 'done' && there) out.done.push(s.id); else if (s.state === 'done') out.repair.push(s.id); else out.resume.push(s.id); });
return out;`,
  },
]);

export const EXTRA_WORKLOADS = Object.freeze(EXTRA_SPECS.map((s) => fromSources(s)));

/** Deterministic data for the extra workloads, written under an existing fixture root. Returns the bytes written. */
export function buildExtraFixture(root) {
  let bytes = 0;
  const put = (rel, body) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); bytes += Buffer.byteLength(body); };
  for (let n = 0; n < 8; n += 1) {
    const recs = Array.from({ length: 60 }, (_, i) => ({ id: n * 100 + i, status: ['ok', 'failed', 'skipped', 'ok'][(i + n) % 4], owner: `team${(i * 3 + n) % 5}`, ms: (i * 37 + n * 11) % 500, note: 'x'.repeat(20) }));
    put(`data/records-${n}.json`, JSON.stringify(recs));
  }
  for (let n = 0; n < 6; n += 1) put(`services/svc-${n}.json`, JSON.stringify({ name: `svc${n}`, enabled: n % 2 === 0, port: 8000 + n, limits: { cpu: n + 1, mem: 128 * (n + 1) }, features: { a: true, b: n % 3 === 0 } }, null, 2));
  const LEVELS = ['INFO', 'INFO', 'WARN', 'ERROR', 'INFO'];
  for (let n = 0; n < 6; n += 1) put(`logs/app-${n}.log`, Array.from({ length: 80 }, (_, i) => `2027-01-02T10:${String(n).padStart(2, '0')}:${String(i % 60).padStart(2, '0')} ${LEVELS[(i + n) % 5]} comp${(i + n) % 4} message number ${i} ${'y'.repeat(16)}`).join('\n'));
  for (let n = 0; n < 8; n += 1) {
    const lines = [];
    for (let i = 0; i < 30; i += 1) {
      const name = `tests/unit/a${n}_${i}.test.js`;
      if ((i * 7 + n) % 11 === 0) { lines.push(`FAIL ${name} ${40 + i}ms`, `    AssertionError: expected ${i} to equal ${i + 1} (${name}:${10 + i})`, `    at Object.<anonymous> (${name}:${10 + i}:5)`); } else lines.push(`PASS ${name} ${5 + ((i * 13 + n) % 90)}ms`);
    }
    put(`reports/test-${n}.log`, lines.join('\n'));
  }
  for (let n = 0; n < 10; n += 1) {
    const base = Array.from({ length: 20 }, (_, i) => `snapshot ${n} line ${i}`);
    put(`snapshots/a/s-${n}.txt`, base.join('\n'));
    put(`snapshots/b/s-${n}.txt`, base.map((l, i) => (n % 4 === 0 && i === 5 + n ? `${l} CHANGED` : l)).join('\n'));
  }
  for (let n = 0; n < 12; n += 1) put(`meta/doc-${n}.md`, `---\nowner: team${n % 3}\nstatus: ${n % 4 === 0 ? 'final' : 'draft'}\nupdated: 2027-01-${String(1 + ((n * 5) % 28)).padStart(2, '0')}\n---\nbody ${'z'.repeat(60)}\n`);
  put('evidence/manifest.txt', ['src/mod/m00.js', 'src/mod/m01.js', 'src/mod/m02.js', 'src/mod/m03.js', 'src/mod/m04.js', 'src/mod/m05.js'].join('\n'));
  const states = ['done', 'done', 'done', 'started', 'done', 'started', 'pending', 'done'];
  put('recovery/journal.json', JSON.stringify({ run: 'r1', steps: states.map((state, i) => ({ id: `step-${i}`, state, output: `recovery/out-${i}.txt` })) }));
  for (const i of [0, 1, 3, 4, 7]) put(`recovery/out-${i}.txt`, `output of step ${i}\n`); // step-2 and step-5 are missing; step-3 exists although only started
  fs.writeFileSync(path.join(root, 'recovery', 'out-2.txt'), ''); // step-2 "done" but empty: repair
  return bytes;
}

// Real UKit tree (read-only): the same two-arm method against this repository's own files. Nothing is written there.
export const REAL_SPECS = Object.freeze([
  {
    id: 'real-codemode-runtime-inventory', title: 'real tree: lines and exports of every Code Mode runtime module, 3 largest', real: true,
    taskShape: { expectedToolCalls: 14, intermediateBytesEstimate: 400_000 },
    plan: GLOB_READ('template_project/.claude/ukit/codemode/*.mjs'),
    reduce: `const rows = d.paths.map((p, i) => [p.slice(p.lastIndexOf('/') + 1), d.texts[i].split('\\n').length, (d.texts[i].match(/^export /gm) || []).length]);
rows.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
return { modules: rows.length, lines: rows.reduce((n, r) => n + r[1], 0), exports: rows.reduce((n, r) => n + r[2], 0), largest: rows.slice(0, 3) };`,
  },
  {
    id: 'real-test-case-count', title: 'real tree: count it( cases per tests/codemode file, 3 files with most', real: true,
    taskShape: { expectedToolCalls: 40, intermediateBytesEstimate: 600_000 },
    plan: GLOB_READ('tests/codemode/*.test.js'),
    reduce: `const rows = d.paths.map((p, i) => [p.slice(p.lastIndexOf('/') + 1), (d.texts[i].match(/^\\s*it(?:\\.each)?\\(/gm) || []).length]);
rows.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
return { files: rows.length, cases: rows.reduce((n, r) => n + r[1], 0), most: rows.slice(0, 3) };`,
  },
  {
    id: 'real-import-graph', title: 'real tree: most imported specifiers across scripts/codemode and the codemode runtime', real: true,
    taskShape: { expectedToolCalls: 18, intermediateBytesEstimate: 300_000 },
    plan: `const a = (await call('glob', { pattern: 'scripts/codemode/*.mjs', maxEntries: 5000 })).paths;
const b = (await call('glob', { pattern: 'template_project/.claude/ukit/codemode/*.mjs', maxEntries: 5000 })).paths;
const paths = [...a, ...b].sort();
const r = await many(paths.map((p) => ['read', { path: p }]));
return { paths, texts: r.map((x) => x.text) };`,
    reduce: `const n = {}; for (const t of d.texts) for (const l of t.split('\\n')) { if (!l.startsWith('import ')) continue; const k = l.indexOf(' from '); if (k < 0) continue; const s = l.slice(k + 7, l.indexOf(l[k + 6], k + 7)); n[s] = (n[s] || 0) + 1; }
return { files: d.paths.length, top: Object.entries(n).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 5) };`,
  },
  {
    id: 'real-export-grep', title: 'real tree: exported async functions per src/core file (grep + aggregate)', real: true,
    taskShape: { expectedToolCalls: 2, intermediateBytesEstimate: 120_000 },
    plan: `const r = await call('grep', { pattern: 'export async function', glob: 'src/core/*.js', maxMatches: 1000 });
return { matches: r.matches.map((m) => m.path) };`,
    reduce: `const per = {}; for (const p of d.matches) per[p] = (per[p] || 0) + 1;
return { total: d.matches.length, top: Object.entries(per).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 5) };`,
  },
]);

export const REAL_WORKLOADS = Object.freeze(REAL_SPECS.map((s) => fromSources(s)));
