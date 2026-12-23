// @test-size large
// b48 lane 5: four product changes of this work, as recorded from history, held against the contract each was made for.
// Taking out any one part of a change breaks a named clause in the packed UKit; the clauses hold with all of it in place.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILES, PLAN, TARGET, closeCheck, edit, events, planFor } from './l5-cargo.js';
import { REPO, commitAll, mkBase, packPrefix, project, readJson, ukit, write } from './l5-installed.js';

const RECORD = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-change-scope.json')).changes;
const CLI = 'src/cli/commands/mission.js'; const RT = (f) => `template_project/.claude/ukit/runtime/mission/${f}.mjs`; const IX = (f) => `template_project/.claude/ukit/index/${f}.mjs`;
let base; let prefix; let n = 0;
beforeAll(() => { base = mkBase('scope'); prefix = packPrefix(base); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const mission = (root, args) => { const r = ukit(prefix, root, ['mission', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const start = (files = {}) => { const root = project(base, `p${n += 1}`, { 'package.json': '{"name":"s","type":"module"}\n', '.gitignore': '.ukit/\n.cache/\ntarget\n', 'src/a.js': 'export const a = 1;\n', ...files }, prefix); commitAll(root); return { root, m: (...a) => mission(root, a), close: () => closeCheck({ mission }, root) }; };
const comment = (l) => /^\s*(\/\/|\*|\/\*|$)/.test(l); const importLine = (l) => /^\s*import /.test(l);
/** The parts that change behaviour: every recorded hunk that is more than comments, imports, guidance text or bare closing lines. */
const parts = (changes) => changes.flatMap((c) => c.hunks).map((h) => ({ file: h.file, code: h.added.filter((l) => !comment(l) && !importLine(l)).join('\n') })).filter((h) => /\w/.test(h.code) && h.file.endsWith('js'));

/** Clauses broken with the package as given. */
const broken = (clauses) => { const out = []; for (const [name, fn] of Object.entries(clauses(start))) { let ok = false; try { ok = fn() === true; } catch { ok = false; } if (!ok) out.push(name); } return out; };
/** Remove one part at a time; each removal must break something, and only clauses of this contract are consulted. */
const minimal = (clauses, cuts) => {
  expect(broken(clauses)).toEqual([]);
  const seen = {};
  for (const [name, file, from, to] of cuts) {
    const good = fs.readFileSync(path.join(prefix.pkg, file), 'utf8'); edit(prefix.pkg, file, [from, to]);
    try { seen[name] = broken(clauses); } finally { fs.writeFileSync(path.join(prefix.pkg, file), good); }
  }
  return seen;
};
/** Every behavioural hunk of the recorded change is the site of at least one cut. */
const uncovered = (changes, cuts, declared = []) => parts(changes).filter((h) => !cuts.some(([, file, from]) => file === h.file && from.split('\n').some((l) => l.trim() && h.code.includes(l.trim()))) && !declared.some((d) => h.code.includes(d))).map((h) => `${h.file}: ${h.code.slice(0, 120)}`);

const M = 'docs/master.md'; const AC = '# M\n\n- AC-1: `src/a.js` exports one.\n';
const binding = () => {
  const p = start(); write(p.root, M, AC); const admit = () => p.m('capture', '--master', M);
  admit(); const prove = () => p.m('verify', 'all', 'test', 'node src/a.js', '--run').code;
  return {
    'an admitted, proven master closes': () => prove() === 0 && p.close().verdict === 'closable',
    'the same master again is the same admission': () => { const k = events(p.root, 'prompt').length; admit(); return events(p.root, 'prompt').length === k; },
    'an edited master is open work': () => { write(p.root, M, `${AC}more\n`); return p.close().items.some((x) => x.startsWith(`master ${M} changed`)); },
    'a new session is told': () => new RegExp(`^MASTER ${M} .*CHANGED`, 'm').test(p.m('--session', 'b', 'restore').out),
  };
};
const BINDING = [
  ['name of the file', CLI, 'else { text = mf.text; masterFile = mf.rel; }', 'else { text = mf.text; }'],
  ['declaration', CLI, 'let text; let masterFile;', 'let text; const masterFile = undefined;'],
  ['repeat', CLI, 'if (last?.masterFile && last.sessionKey === sessionKey', 'if (false && last.sessionKey === sessionKey'],
  ['handover', CLI, '...(masterFile ? { ukit_master_file: masterFile } : {})', ''],
  ['close-check', RT('closure'), "if (m.state === 'changed') rep.items.push(", 'if (false) rep.items.push('],
  ['capture step', RT('hooks'), ', masterFile: payload?.ukit_master_file', ''],
  ['journal field', RT('journal'), "...(typeof input.masterFile === 'string' && input.masterFile ?", '...(false ?'],
  ['comparison', RT('journal'), "=== p.textSha256 ? 'bound' : 'changed'", "=== p.textSha256 ? 'bound' : 'bound'"],
  ['restore line', RT('restore'), 'for (const m of masterBindings(projectRoot, missionId, prompts).slice(-3))', 'for (const m of [])'],
];

const failing = (flag) => `node -e "process.exit(require('fs').existsSync('${flag}') ? 1 : 0)"`;
const later = () => {
  const p = start(); const flag = `.ukit/flag`; p.m('capture', '- AC-1: `src/a.js` exports one.');
  const run = (cmd) => p.m('verify', 'AC-1', 'test', cmd, '--run').code; const own = failing(flag);
  return {
    'a pass closes': () => run(own) === 0 && p.close().verdict === 'closable',
    'an unrelated failure leaves the proof alone': () => run('node -e "process.exit(3)"') === 1 && p.close().verdict === 'closable',
    'the same check failing later reopens': () => { fs.writeFileSync(path.join(p.root, flag), ''); return run(own) === 1 && /later-run-failed/.test(JSON.stringify(p.close().items)); },
    'and passing again closes': () => { fs.unlinkSync(path.join(p.root, flag)); return run(own) === 0 && p.close().verdict === 'closable'; },
  };
};
const BROAD = ['any later failure counts', RT('closure'), "const contradicts = e.data.target === 'all' || ", 'const contradicts = true || '];
const LATER = [
  ['no rule', RT('closure'), "staleAcs.set(acId, { files: [], reason: 'later-run-failed' })", 'void 0'],
  ['order of runs', RT('closure'), 'if (e.data.status !== \'failed\' || contradicts) lastRun.set(x.ac, e);', 'if (e.data.status === \'failed\' && contradicts) lastRun.set(x.ac, e);'],
];

const authority = () => {
  const p = start(); p.m('capture', 'Implement the exporter in src/a.js, then publish it.');
  write(p.root, 'plan.json', JSON.stringify({ objective: 'x', milestones: [{ id: 'M1', title: 'build' }], exclusions: ['docs'], effects: ['push', 'publish'], releaseGates: ['release-grant'] }));
  const set = p.m('plan', 'set', 'plan.json'); p.m('plan', 'candidate', 'cand-a', '1.0.0');
  return {
    'the plan keeps its limits and shows them': () => set.code === 0 && /scope: excluded docs; authorized effects push, publish/.test(p.m('plan', 'show').out),
    'an effect outside them is refused before it runs': () => { const g = p.m('guard', 'git tag v1'); return g.code === 1 && /effect-not-authorized/.test(g.out) && /tag/.test(g.out); },
    'and is not recorded as started': () => { const g = p.m('plan', 'intent', 'E1', 'git tag v1', 'v1'); return g.code !== 0 && /authorizes only push, publish/.test(g.out) && events(p.root, 'mutation.intent').length === 0; },
    'an exact grant is reused': () => p.m('plan', 'grant', '1.0.0', '--by', 'owner').code === 0 && /already stands; reused/.test(p.m('plan', 'grant', '1.0.0', '--by', 'owner').out) && events(p.root, 'evidence.add').filter((e) => e.data.kind === 'release-grant').length === 1,
    'and a question about it is answered from the record': () => p.m('plan', 'authority', '1.0.0').code === 0 && p.m('plan', 'authority', '1.0.1').code === 1,
    'a grant for one action does not open another': () => { p.m('plan', 'grant', '2.0.0', '--by', 'owner', '--action', 'unpublish'); return p.m('plan', 'authority', '2.0.0').code === 1 && p.m('plan', 'authority', '2.0.0', '--action', 'unpublish').code === 0; },
    'the publish gate reads the same decision': () => p.m('guard', 'npm', 'publish').code === 0,
    'help names the question': () => /plan authority <version>/.test(p.m('--help').out),
    'a missing file is explained with the new fields': () => /exclusions\?, effects\?/.test(p.m('plan', 'set').out),
  };
};
const AUTHORITY = [
  ['help', CLI, "log('  plan authority <version> ", "log('  plan <version> "], ['refusal text', CLI, "if (r?.reason === 'excluded' || r?.reason === 'effect-not-authorized') {", 'if (false) {'], ['usage', CLI, ', exclusions?, effects?}', '}'],
  ['reuse message', CLI, "r?.reused ? 'already stands; reused' : 'recorded'", "'recorded'"], ['question', CLI, "if (sub === 'authority') {", "if (sub === 'none') {"], ['guard text', CLI, "v.reason === 'excluded' || v.reason === 'effect-not-authorized' ? `[UKit]", 'false ? `[UKit]'],
  ['plan fields', RT('plan'), 'releaseGates, roleSignals, roleFlow, exclusions, effects, sessionKey', 'releaseGates, roleSignals, roleFlow, sessionKey, exclusions = null, effects = null, ...none'],
  ['kept exclusions', RT('plan'), '...(Array.isArray(exclusions) ?', '...(false ?'], ['intent check', RT('plan'), 'if (!scope.ok) return scope;', ''], ['grant reuse', RT('plan'), 'if (held.reuse && held.candidate) return', 'if (false) return'],
  ['folded state', RT('plan'), 'exclusions: d.exclusions || prev?.exclusions || [], effects: d.effects || prev?.effects || null,', ''], ['grant name', RT('plan'), "ref: `${clean(action, 40)}@${clean(version, 40)}", "ref: `publish@${clean(version, 40)}"],
  ['publish gate', RT('plan'), '? !releaseAuthority(st, { version, channel }).reuse', '? true'], ['guard check', RT('plan'), "if (!scope.ok) return { allowed: false, kind", "if (false) return { allowed: false, kind"], ['shown scope', RT('plan'), 'if (st.exclusions?.length || st.effects) L.push(', 'if (false) L.push('],
];

const record = () => {
  const p = start(); p.m('capture', '- AC-1: `src/a.js` exports one.'); const last = () => events(p.root, 'verify.run').at(-1)?.data.observed ?? {};
  return {
    'a run keeps what it printed, when it started and how long it took': () => { const t = Date.now(); p.m('verify', 'AC-1', 'test', 'node -e "setTimeout(() => console.log(42), 300)"', '--run'); const o = last(); return o.output === '42' && o.startedAt >= t && o.durationMs >= 250 && o.durationMs < 60_000; },
    'verify all proves what only a receipt claimed': () => { const q = start(); q.m('capture', '- AC-1: `src/a.js` exports one.'); q.m('verify', 'AC-1', 'receipt', 'I looked at it'); q.m('verify', 'all', 'test', 'node src/a.js', '--run'); return q.close().verdict === 'closable'; },
  };
};
const RECORD_CUTS = [
  ['output', CLI, 'output: safe(run.output), ', ''], ['last lines', CLI, "const lastLines = (text) => String(text).trim().split('\\n').slice(-3).join(' | ');", "const lastLines = () => '';"], ['start', CLI, 'const startedAt = Date.now();', 'const startedAt = 0;'], ['duration', CLI, 'const durationMs = Date.now() - startedAt;', 'const durationMs = 0;'],
  ['returned fields', CLI, 'timedOut, startedAt, durationMs, sha:', 'timedOut, sha:'], ['claim only', CLI, 'const claimOnly = (a) => Boolean(a.evidence?.length) &&', 'const claimOnly = (a) => false &&'], ['chosen ids', CLI, "|| (kind !== 'receipt' && claimOnly(a))", ''],
];
const cargoPlan = () => { const p = start({ ...FILES, 'Cargo.lock': 'version = 3\n' }); const all = planFor(p.root, TARGET); const plain = planFor(p.root, 'crates/core/src/plain.rs');
  return { 'code gated on the profile gets one release run': () => all.commands.filter((c) => c.includes('--release')).join() === PLAN.release, 'code that is not gets none': () => plain.commands.length > 0 && !plain.commands.some((c) => c.includes('--release')), 'every command past the short line is still named': () => [PLAN.target, PLAN.feature, PLAN.dependent].every((c) => all.commands.includes(c)) }; };
const CARGO = [
  ['detector', IX('verification-plan'), 'export const profileGated = (source) => ', 'export const profileGated = (source) => false && '], ['list', IX('verification-plan'), 'const profileCommands = [];', 'const profileCommands = { push() {}, *[Symbol.iterator]() {} };'], ['source read', IX('verification-plan'), 'const source = await readText(path.join(rootDir, target));', "const source = '';"],
  ['release command', IX('verification-plan'), 'if (profileGated(source)) profileCommands.push(', 'if (false) profileCommands.push('], ['place in the plan', IX('verification-plan'), '...[...new Set(profileCommands)].slice(0, 1), ', ''], ['named remainder', IX('verify-context'), 'console.log(`moreCommands: ', 'void (`moreCommands: '],
];
const everyCutBreaks = (seen, cuts) => { for (const [name] of cuts) expect(seen[name].length, `without "${name}" nothing breaks`).toBeGreaterThan(0); };

describe('b48 l5: each change is as large as its contract needs', () => {
  it('V5-15:052 the binding of a master file: all nine parts are needed, and every recorded hunk is one of them', () => {
    expect(uncovered(RECORD['master-binding'], BINDING)).toEqual([]);
    everyCutBreaks(minimal(binding, BINDING), BINDING);
  }, 400_000);

  it('V5-15:234 V5-13:234 V5-13:235 V5-15:084 V5-15:086 the first form of the rule reached callers it should not have; the narrowed form keeps both, in one owner', () => {
    const [first, second] = RECORD['later-failure'];
    expect(uncovered([second], [BROAD, ...LATER])).toEqual([]);
    const cuts = [BROAD, ...LATER]; const seen = minimal(later, cuts); everyCutBreaks(seen, cuts);
    expect(seen[BROAD[0]]).toEqual(['an unrelated failure leaves the proof alone']); // what the first form did to other callers
    expect(first.hunks.flatMap((h) => h.added).join('\n')).not.toContain('contradicts'); expect(second.subject).toMatch(/only a contradicting failure/);
    // one owner, no new file, no new export, nothing but the store it already used
    for (const c of [first, second]) { expect(c.files).toEqual([{ status: 'M', file: RT('closure') }]); }
    const now = [...fs.readFileSync(path.join(REPO, RT('closure')), 'utf8').matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].map((m) => m[1]).sort();
    // later work may export more; these two changes added none, and every name from before them is still there
    expect(now).toEqual(expect.arrayContaining(first.exportsBefore[RT('closure')])); expect([first, second].flatMap((c) => c.hunks).flatMap((h) => h.added).filter((l) => /^\s*export\b/.test(l))).toEqual([]);
    const imports = first.hunks.flatMap((h) => h.added).filter(importLine); expect(imports).toEqual(["import { readActive, readEvents, readEventsOfKinds } from './store.mjs';"]);
  }, 400_000);

  it('V5-15:174 recorded authority, exclusions and effects: every recorded hunk is needed by a clause of the contract', () => {
    const plan = parts(RECORD['release-authority']).filter((h) => h.code.includes('releaseAuthority(st, { action')); expect(plan.length).toBeGreaterThan(0);
    expect(uncovered(RECORD['release-authority'], AUTHORITY, ['export function releaseAuthority'])).toEqual([]);
    everyCutBreaks(minimal(authority, AUTHORITY), AUTHORITY);
  }, 500_000);

  it('V5-15:235 the record of a check run: output, start, duration and the reach of `verify all` each carry a clause', () => {
    const mine = RECORD['verification-record'].map((c) => ({ ...c, hunks: c.hunks.filter((h) => h.file === CLI) }));
    expect(uncovered(mine, RECORD_CUTS)).toEqual([]); everyCutBreaks(minimal(record, RECORD_CUTS), RECORD_CUTS);
  }, 400_000);

  it('V5-16:235 the Cargo plan of the installed UKit: detector, command, place and display each carry a clause', () => {
    const mine = RECORD['verification-record'].map((c) => ({ ...c, hunks: c.hunks.filter((h) => h.file.includes('/index/')) }));
    expect(uncovered(mine, CARGO)).toEqual([]); everyCutBreaks(minimal(cargoPlan, CARGO), CARGO);
  }, 400_000);
});
