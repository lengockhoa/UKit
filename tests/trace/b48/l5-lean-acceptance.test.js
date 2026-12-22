// @test-size large
// V5-13 final lean acceptance on an installed consumer: an older UKit installed through npm, updated by its own
// `ukit update` to the packed candidate, then judged against docs/release/evidence/v5-b48-l5-lean-expected.json, which was
// committed before this file existed.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, commitAll, mkBase, readJson, write } from './l5-installed.js';
import { ADVISOR, REVIEW, activate, advise, crosswalk, review, reviewerHost, seed, touch } from './l5-sol-filter.mjs';
import { OLD, RETIRED, RETIRED_EDITED, RETIRED_HOOK, differing, ledger, read, tree, updateLab, world } from './l5-update.js';

const EXP = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-lean-expected.json'));
const RUN = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-lean-acceptance.json'));
const OLD_FILTER = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-path-filter.json')).removedSource;
const OWNER = { '.claude/skills/acme/SKILL.md': '---\nname: acme\ndescription: mine\n---\nMine.\n', '.claude/hooks/acme.sh': '#!/bin/sh\nexit 0\n', 'notes/owner.txt': 'owner\r\nbytes' };
let base; let lab; let w; let app; let env; let sibling; let siblingBefore; let ownerBefore; let ok; let stale; let clean; let version;

const at = (root, rel) => path.join(root, rel);
const copy = (name) => { const to = path.join(base, 'main', name, 'app'); fs.cpSync(clean, to, { recursive: true, verbatimSymlinks: true }); return to; };
const ownerNow = (root) => Object.fromEntries([...Object.keys(OWNER), RETIRED_EDITED].map((f) => [f, read(root, f)]));

/** Everything the expectation speaks about, observed on one installed project and the global package behind it. */
async function observe(root, pkg, name) {
  const files = () => tree(root, '.');
  const before = files();
  const r = review(root, env, path.join(base, 'out', name, 'review'));
  const a = advise(root, env, path.join(base, 'out', name, 'advise'));
  const after = files();
  const cw = crosswalk(at(root, '.claude/ukit/runtime'));
  const q = spawnSync(process.execPath, [at(root, '.claude/ukit/index/query-index.mjs'), 'alphaOne'], { cwd: root, env, encoding: 'utf8', timeout: 60_000 });
  const doctor = await w.ukit(root, ['doctor']);
  return {
    reuse: { owners: cw.owners.map((o) => o.script), callers: [...new Set(cw.callers.map((c) => c.script))].sort(), filterRunsInReviewer: r.calls[REVIEW], used: [r.calls[ADVISOR] > 0, a.calls[ADVISOR] > 0] },
    cleanup: { shipped: EXP.cleanup.deletedModules.filter((f) => fs.existsSync(path.join(pkg, f))), inProject: EXP.cleanup.retiredInProject.filter((f) => fs.existsSync(at(root, f))) },
    preserved: { exits: [r.exit, a.exit], requests: [r.requests, a.requests], sent: [r.sent, a.sent], named: [[...r.named].sort(), [...a.named].sort()], query: q.stdout, doctor: doctor.code },
    limits: { owner: Object.entries(ownerNow(root)).filter(([f, t]) => t !== ownerBefore[f]).map(([f]) => f), sibling: differing(siblingBefore, tree(sibling, '.')), byReview: differing(before, after).filter((f) => !/^\.\/\.(ukit|git|cache)\//.test(f)) },
    consumer: { package: readJson(path.join(pkg, 'package.json')).version, project: ledger(root).version, cli: version, sameBytes: [REVIEW, ADVISOR].map((f) => read(root, f) === read(path.join(pkg, 'template_project'), f)) },
  };
}
/** The parts of the expectation that the observation does not meet. */
function unmet(o, candidate) {
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const E = EXP; const parts = {
    reuse: eq(o.reuse.owners, [E.reuse.owner]) && eq(o.reuse.callers, E.reuse.callers) && o.reuse.filterRunsInReviewer === E.reuse.filterRunsInReviewer && eq(o.reuse.used, [true, true]),
    cleanup: eq(o.cleanup, { shipped: [], inProject: [] }),
    preserved: eq(o.preserved.exits, [0, 0]) && eq(o.preserved.requests, [1, 1]) && o.preserved.sent.every((s) => eq(s, E.preserved.sent)) && o.preserved.named.every((n) => eq(n, E.preserved.withheld)) && o.preserved.query.includes(E.preserved.query) && o.preserved.doctor === E.preserved.doctorExit,
    limits: eq(o.limits, { owner: E.limits.ownerFilesChanged, sibling: E.limits.siblingProjectChanged, byReview: E.limits.filesChangedByReviewCommands }),
    consumer: eq([o.consumer.package, o.consumer.project, o.consumer.cli], [candidate, candidate, candidate]) && eq(o.consumer.sameBytes, [true, true]),
  };
  return Object.keys(parts).filter((k) => !parts[k]);
}
const edit = (root, rel, fn) => { const f = at(root, rel); const s = fs.readFileSync(f, 'utf8'); const b = fn(s); if (b === s) throw new Error(`no change in ${rel}`); fs.writeFileSync(f, b); };

beforeAll(async () => {
  base = mkBase('lean');
  lab = await updateLab(base);
  lab.reg.published['@ngockhoale/ukit'] = [lab.old];
  w = await world(lab, 'main');
  app = await w.project('work', seed());
  sibling = await w.project('sibling');
  for (const [f, t] of Object.entries(OWNER)) write(app, f, t);
  fs.appendFileSync(at(app, RETIRED_EDITED), 'owner line\n');
  env = { ...w.env, ...reviewerHost(w.root) };
  commitAll(app); touch(app);
  ownerBefore = ownerNow(app); siblingBefore = tree(sibling, '.');
  stale = path.join(base, 'main', 'stale', 'app');
  fs.cpSync(app, stale, { recursive: true, verbatimSymlinks: true });
  lab.reg.published['@ngockhoale/ukit'] = [lab.old, lab.next];
  const u = await w.ukit(app, ['update']);
  if (u.code !== 0) throw new Error(u.out);
  version = (await w.ukit(app, ['--version'])).out.trim().replace(/^\D*/, '');
  activate(app, env); activate(stale, env);
  clean = path.join(base, 'main', 'clean', 'app'); // before any review: an unchanged question is answered from the cache
  fs.cpSync(app, clean, { recursive: true, verbatimSymlinks: true });
  ok = await observe(app, w.pkg, 'ok');
}, 400_000);
afterAll(async () => { await lab?.reg.close(); if (base) fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });

describe('final lean acceptance on an updated consumer', { timeout: 175_000 }, () => {
  it('V5-13:437 the observation equals what was committed before the check ran', () => {
    expect(unmet(ok, lab.cand.version), JSON.stringify(ok)).toEqual([]);
    // The kept first run names the expectation it was judged by; a later edit of the expectation is not the same promise.
    expect(RUN.expectation.sha256).toBe(spawnSync(process.execPath, ['-e', "process.stdout.write(require('crypto').createHash('sha256').update(require('fs').readFileSync(process.argv[1])).digest('hex'))", path.join(REPO, 'docs/release/evidence/v5-b48-l5-lean-expected.json')], { encoding: 'utf8' }).stdout);
    expect(Date.parse(RUN.expectation.committedAt)).toBeLessThan(Date.parse(RUN.firstRun.startedAt));
    expect(RUN.firstRun.unmet).toEqual([]);
  });

  it('V5-13:438 behaviour that had to survive the lean changes is the same as on the published package with two copies', () => {
    const { before, after } = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-path-filter.json'));
    expect(ok.preserved.sent).toEqual([after.runs.review.sent, after.runs.advise.sent]);
    // Everything the old package sent is still sent, apart from the two credential files it leaked.
    expect(before.runs.review.sent.filter((f) => !ok.preserved.sent[0].includes(f))).toEqual(['ci/build.npmrc', 'ops/team.npmrc']);
    expect(before.runs.advise.sent).toEqual(ok.preserved.sent[1]);
    expect(ok.preserved.query).toContain('src/a.js');
    expect(ok.preserved.doctor).toBe(0);
  });

  it('V5-13:439 the update and the review commands stay inside project, owner and operation limits', () => {
    expect(ok.limits).toEqual({ owner: [], sibling: [], byReview: [] });
    expect(read(app, RETIRED_EDITED)).toMatch(/owner line\n$/); // retired, but edited by the owner: kept
    expect(fs.existsSync(at(sibling, RETIRED))).toBe(true); // the other project was not cleaned from here
    expect(ledger(sibling).version).toBe(OLD);
  });

  it('V5-13:440 the project runs the candidate it claims: npm package, ledger, CLI and the two callers agree', async () => {
    expect(ok.consumer).toEqual({ package: lab.cand.version, project: lab.cand.version, cli: lab.cand.version, sameBytes: [true, true] });
    // the reviewer's one import resolves to the advisor inside this project, not to the package or this checkout
    const spec = read(app, REVIEW).match(/sensitivePath \} from '(\.[^']+)'/)[1];
    expect(fs.realpathSync(path.resolve(path.dirname(at(app, REVIEW)), spec))).toBe(fs.realpathSync(at(app, ADVISOR)));
    // a project the update has not reached is not accepted, whatever its reviewer does
    const o = await observe(stale, w.pkg, 'stale');
    expect(o.consumer.project).toBe(OLD);
    expect(unmet(o, lab.cand.version)).toEqual(['cleanup', 'consumer']);
  });

  it('V5-13:431 each half-finished lean change is refused for its own reason', async () => {
    const half = {
      'old filter copy put back': (r) => edit(r, REVIEW, (s) => s.replace(/, sensitivePath \} from '\.\/sol-advisor\.mjs';/, " } from './sol-advisor.mjs';").replace('// ---------- bundle ----------\n', (m) => m + OLD_FILTER)),
      'retired skill still in the project': (r) => { write(r, RETIRED, 'x'); },
      'owner file rewritten': (r) => { write(r, 'notes/owner.txt', 'owner\nbytes'); },
      'ordinary file withheld from the reviewer': (r) => edit(r, ADVISOR, (s) => s.replace(/export function sensitivePath\((\w+)\) \{/, (m, a) => `${m}\n  if (String(${a}).endsWith('guide.md')) return true;`)),
    };
    const got = {};
    for (const [name, change] of Object.entries(half)) { const r = copy(name.replace(/\W+/g, '-')); change(r); got[name] = unmet(await observe(r, w.pkg, name.replace(/\W+/g, '-')), lab.cand.version); }
    const pkg = path.join(base, 'pkg-again'); fs.cpSync(w.pkg, pkg, { recursive: true }); write(pkg, EXP.cleanup.deletedModules[0], 'export {};\n');
    got['deleted module shipped again'] = unmet(await observe(copy('again'), pkg, 'again'), lab.cand.version);
    for (const [name, why] of Object.entries(got)) expect(why, name).toContain(EXP.partial[name]);
    // Changing the reviewer or the advisor by hand also breaks byte identity; the old copy leaks too. Nothing else moves.
    expect(got).toEqual({ 'old filter copy put back': ['reuse', 'preserved', 'consumer'], 'retired skill still in the project': ['cleanup'], 'owner file rewritten': ['limits'], 'ordinary file withheld from the reviewer': ['preserved', 'consumer'], 'deleted module shipped again': ['cleanup'] });
  });
});
if (process.env.L5_LEAN_OUT) afterAll(() => { fs.writeFileSync(process.env.L5_LEAN_OUT, JSON.stringify({ observed: ok, unmet: unmet(ok, lab.cand.version), tgz: spawnSync('shasum', ['-a', '256', lab.cand.tgz], { encoding: 'utf8' }).stdout.slice(0, 64) }, null, 1)); });
