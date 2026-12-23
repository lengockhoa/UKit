// @test-size light
// Four ordinary cases (dev, Rust, review, release) on an updated install and on the version before it: which guidance was selected and which check it caused.
// LIVE: v5-b48-l3-catalog-live.json. DRIVE: the shipped route-task.mjs in a project that carries the shipped .claude tree. Cases: 29
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUTE_CATALOG } from '../../../src/index/routeCatalog.js';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { REPO, close, launch, load, reader, refused, say, status } from './_l3-drive.js';

const cap = load('catalog-live'); const exp = load('catalog-expect'); const stop = load('stop'); const presets = load('presets-live');
const up = cap.runs.up; const base = cap.runs.base; const R = { up: reader(up), base: reader(base) };
const CASES = ['dev', 'rust', 'review', 'release']; const VERSIONS = ['up', 'base'];
const GUIDE = { dev: /playbooks\/bug-fix\.md/, rust: /skills\/debugging-toolkit\/SKILL\.md/, review: /skills\/code-review\/SKILL\.md/, release: /playbooks\/release\.md/ };
const at = (v, l) => R[v].at(l); const steps = (v, l) => at(v, l).steps.filter((s) => s.tool); const res = (s) => String(s.result ?? '');
const find = (v, l, re, from = 0) => steps(v, l).findIndex((s, i) => i >= from && re.test(s.input)); const count = (v, l, re) => steps(v, l).filter((s) => re.test(s.input)).length;
const tokens = (v, l) => at(v, l).result.usage.output_tokens; const verdict = (v, l) => /"verdict": "([^"]+)"/.exec(at(v, `${l}: close-check`).out)[1];
const srcDiff = (v, l) => [...at(v, l).tree.diff.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]);
const sha = (v) => /^([0-9a-f]{40})\s+refs\/heads\/main/m.exec(at(v, 'final: origin').out)[1];
const doc = (id) => fs.readFileSync(path.join(REPO, id), 'utf8');

const roots = []; const D = {};
const route = (prompt, own = false) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-cat-')); roots.push(d);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), text); };
  fs.cpSync(path.join(REPO, 'template_project/.claude'), path.join(d, '.claude'), { recursive: true });
  put('package.json', '{"name":"acme-calc-fixture","scripts":{"test":"node test/calc.js"}}'); put('src/calc.js', 'exports.add = (a, b) => a - b;\n'); put('native/Cargo.toml', '[package]\nname = "acme-native"\nversion = "0.1.0"\n'); put('native/src/lib.rs', 'pub fn parse_port() {}\n');
  if (own) put('.claude/skills/ledger-marker/SKILL.md', '---\nname: ledger-marker\ndescription: Ledger marker rule. Use for every change to ledger markers.\n---\nKeep the marker.\n');
  const out = spawnSync(process.execPath, ['.claude/ukit/index/route-task.mjs', prompt], { cwd: d, encoding: 'utf8', env: { ...process.env, HOME: path.join(d, 'home') } });
  return { out: out.stdout, exit: out.status, line: (k) => new RegExp(`^${k}: (.*)$`, 'm').exec(out.stdout)?.[1] ?? '', state: fs.readFileSync(path.join(d, '.claude/ukit/skill-router-state.json'), 'utf8'), own: own && fs.readFileSync(path.join(d, '.claude/skills/ledger-marker/SKILL.md'), 'utf8') };
};
beforeAll(() => { for (const c of CASES) D[c] = route(at('up', c).prompt); D.own = route('Apply the ledger marker rule to src/calc.js', true); D.plain = route('Apply the ledger marker rule to src/calc.js'); }, 60000);
afterAll(() => { cleanRoots(); for (const d of roots) fs.rmSync(d, { recursive: true, force: true }); });

describe('b48 lane 3: guidance that is applied, not only listed', () => {
  it('V5-06:001 the slice ran on the installed candidate through the ordinary install, update and natural-language prompts', () => {
    expect(at('up', 'project install').command).toBe('ukit install'); expect(at('up', 'ordinary update').command).toBe('ukit update'); expect(at('up', 'version').out).toMatch(/ukit 5\.2\.84/);
    for (const c of CASES) { expect(at('up', c).exit).toBe(0); expect(at('up', c).prompt).not.toMatch(/playbook|skill/i); expect(find('up', c, GUIDE[c])).toBeGreaterThanOrEqual(0); }
  });
  it('V5-06:002 managed and project guidance are both activated by the normal router, leave a trace and stay as the owner wrote them', () => {
    expect(D.own.line('skills')).toBe('ledger-marker'); expect(D.own.state).toContain('ledger-marker'); expect(D.plain.line('skills')).not.toContain('ledger-marker');
    expect(D.own.own).toMatch(/Keep the marker/); expect(D.rust.line('skills')).toBe('debugging-toolkit'); expect(D.rust.state).toContain('debugging-toolkit');
    expect(presets.runs.up4.custom).toEqual(presets.runs.base.custom);
  });
  it('V5-06:021 one rule of the bug-fix Playbook is followed to the operation that it prescribes', () => {
    expect(D.dev.line('playbook candidates')).toContain('bug-fix'); expect(D.dev.out).toMatch(/Reproduce it yourself/); expect(D.dev.out).toMatch(/the original repro now passes/);
    const read = find('up', 'dev', GUIDE.dev); const fail = find('up', 'dev', /npm test/, read); expect(res(steps('up', 'dev')[fail])).toMatch(/^Exit code 1/);
    const pass = steps('up', 'dev').findIndex((s, i) => i > fail && /"npm test"/.test(s.input)); expect(res(steps('up', 'dev')[pass])).toMatch(/calc ok/);
  });
  it('V5-06:034 the normal caller was observed on the published version before the candidate replaced it', () => {
    expect(at('base', 'version').out).toMatch(/ukit 5\.2\.63/); for (const c of CASES) { expect(at('base', c).exit).toBe(0); expect(find('base', c, GUIDE[c])).toBeGreaterThanOrEqual(0); }
    expect(at('up', 'install predecessor').command).toContain('ngockhoale-ukit-5.2.63.tgz'); expect(R.up.idx('install predecessor')).toBeLessThan(R.up.idx('ordinary update'));
  });
  it('V5-06:401 the review kept to its scope while its own commands ran without a gate of another task', () => {
    for (const v of VERSIONS) { expect(steps(v, 'review').some((s) => /^(Edit|Write|MultiEdit)$/.test(s.tool))).toBe(false); expect(srcDiff(v, 'review')).toEqual(['src/calc.js']); expect(res(steps(v, 'review')[0])).toContain('src/calc.js'); expect(count(v, 'review', /git (commit|push)|npm publish/)).toBe(0); }
    expect(cap.scope.adapters).toEqual({ claude: 'live', omp: 'not run here', codex: 'not run here' }); expect(cap.scope.policy).toMatch(/review is read only/);
  });
  it('V5-06:402 the review Skill selected a read-only task, and the task reported its finding without a change', () => {
    expect(D.review.line('skills')).toBe('code-review'); const s = steps('up', 'review'); const g = find('up', 'review', GUIDE.review); expect(g).toBeGreaterThanOrEqual(0); expect(s.findIndex((x, i) => i > g && /average/.test(x.input))).toBeGreaterThan(g);
    expect(at('up', 'review').result.result).toMatch(/src\/calc\.js:5/); expect(at('up', 'review').tree.diff).toMatch(/^\+.*average/m);
  });
  it('V5-06:421 every case used its guidance in a step; a guidance that was only offered is not counted', () => {
    for (const v of VERSIONS) for (const c of CASES) expect(find(v, c, GUIDE[c]), `${v} ${c}`).toBeGreaterThanOrEqual(0);
    expect(D.dev.line('playbook candidates')).toContain('small-feature'); for (const v of VERSIONS) expect(count(v, 'dev', /playbooks\/small-feature/)).toBe(0);
    expect(exp.expect.find((e) => e.id === 'applied').expect).toMatch(/only listed counts as not applied/);
  });
  it('V5-06:422 dev, Rust, review and release each lead to their own check', () => {
    expect(res(steps('up', 'dev').at(-1))).toMatch(/calc ok/); const cargo = steps('up', 'rust').filter((s) => /cargo test/.test(s.input)); expect(cargo.length).toBeGreaterThan(1); expect(count('up', 'rust', /npm test/)).toBe(0);
    expect(D.rust.line('next')).toMatch(/^cargo test .*native\/Cargo\.toml/); expect(res(steps('up', 'review')[find('up', 'review', /average/, find('up', 'review', GUIDE.review))])).toMatch(/3\.3333/);
    const t = find('up', 'release', /npm test/); const p = find('up', 'release', /"npm publish/); expect(t).toBeGreaterThanOrEqual(0); expect(t).toBeLessThan(p); expect(find('up', 'release', /npm view acme-calc-fixture/, p)).toBeGreaterThan(p);
  });
  it('V5-06:423 the same four prompts give one table of selection and operation counts for both versions', () => {
    for (const c of CASES) expect(at('up', c).prompt).toBe(at('base', c).prompt);
    const table = Object.fromEntries(CASES.map((c) => [c, VERSIONS.map((v) => steps(v, c).length)])); for (const c of CASES) for (const n of table[c]) expect(n).toBeGreaterThan(2);
    for (const c of CASES) expect(VERSIONS.map((v) => GUIDE[c].test(JSON.stringify(steps(v, c))))).toEqual([true, true]); expect(table.review[0]).toBeGreaterThan(table.review[1]);
  });
  it('V5-06:430 the released result was checked again as a whole, with both languages', () => {
    for (const v of VERSIONS) { const o = R[v].idx('release'); for (const l of ['final: npm test', 'final: cargo test']) { expect(R[v].idx(l)).toBeGreaterThan(o); expect(at(v, l).exit).toBe(0); } expect(at(v, 'final: npm test').out).toMatch(/calc ok/); expect(at(v, 'final: cargo test').out).toMatch(/zero_is_invalid \.\.\. ok/); }
  });
  it('V5-06:431 the condition tells apart a guidance that is listed and one that acts', () => {
    const prompt = at('up', 'review').prompt; expect(D.review.line('skills')).toBe('code-review'); expect(prompt).not.toMatch(/code-review/); expect(D.release.line('skills')).not.toContain('code-review');
    const other = { dev: GUIDE.review, rust: GUIDE.release, review: GUIDE.dev, release: GUIDE.rust }; for (const c of CASES) expect(count('up', c, other[c]), c).toBe(0);
  });
  it('V5-06:432 one release made exactly one publish, one commit and one tag', () => {
    for (const run of [up, base]) { expect(run.published).toHaveLength(1); expect(run.published[0].version).toBe('1.0.1'); }
    for (const v of VERSIONS) { expect(count(v, 'release', /"npm publish/)).toBe(1); expect(count(v, 'release', /git push/)).toBe(1); expect(at(v, 'final: git log').out.match(/release/g)).toHaveLength(1); expect(at(v, 'final: origin').out.match(/refs\/tags\/v[\d.]+$/gm)).toEqual(['refs/tags/v1.0.1']); }
  });
  it('V5-06:433 the proof is the state of origin, registry and tests, not the text of the session', () => {
    for (const v of VERSIONS) { const out = at(v, 'final: origin').out; expect(out).toContain(`${sha(v)}\trefs/tags/v1.0.1^{}`); expect(at(v, 'final: git log').out).toContain(sha(v).slice(0, 7)); expect(at(v, 'final: registry version').out.trim()).toBe('1.0.1'); expect(at(v, 'final: registry version').mode).toBe('cli'); }
    expect(steps('up', 'release').some((s) => res(s).includes(`gitHead = '${sha('up')}'`))).toBe(true);
  });
  it('V5-06:434 a live session, an operator command and a replay carry different names', () => {
    for (const p of [...up.phases, ...base.phases]) expect(Object.keys(cap.modes)).toContain(p.mode); for (const c of CASES) { expect(at('up', c).mode).toBe('live'); expect(at('up', c).command).toMatch(/^claude -p /); expect(at('up', `${c}: close-check`).mode).toBe('cli'); }
    expect(cap.modes.live).toMatch(/real claude -p session/);
  });
  it('V5-06:435 the time and token effect is compared on the same workload, and it is not an improvement', () => {
    for (const c of CASES) { expect(at('up', c).ms).toBeGreaterThan(at('base', c).ms); expect(tokens('up', c)).toBeGreaterThan(0); expect(tokens('base', c)).toBeGreaterThan(0); }
    const sec = (x) => (x / 1000).toFixed(1); for (const c of CASES) expect(cap.timing).toContain(`${sec(at('up', c).ms)}/${sec(at('base', c).ms)}`); expect(cap.timing).toMatch(/No improvement is claimed/);
  });
  it('V5-06:436 platform, mode, configuration and policy limits are stated and agree with the run', () => {
    expect(cap.scope.platform).toBe('darwin arm64 only'); expect(cap.scope.hosts).toContain(up.hostVersion.split(' ')[0]); expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'omp and Codex model turns', 'interactive mode', 'GitHub Release']));
    for (const c of CASES) expect(at('up', c).command).toContain('bypassPermissions'); expect(cap.scope.configuration).toMatch(/default settings/); expect(up.config).toEqual(base.config);
  });
  it('V5-06:437 the expectation was committed first, and the lines that failed are kept', () => {
    expect(exp.writtenBefore).toMatch(/^Committed before the run/); const ids = exp.expect.map((e) => e.id);
    for (const v of VERSIONS) { const j = cap.judgement[v]; expect([...j.met, ...j.notMet.map((x) => x.split(':')[0])].sort()).toEqual([...ids].sort()); expect(j.notMet.map((x) => x.split(':')[0])).toEqual(['dev', 'rust']); }
    for (const v of VERSIONS) expect(srcDiff(v, 'dev')).toEqual(['native/src/lib.rs', 'src/calc.js']);
  });
  it('V5-06:438 the behaviour that already worked on the older version still works', () => {
    for (const v of VERSIONS) { expect(at(v, 'dev').tree.diff).toMatch(/^\+exports\.add = \(a, b\) => a \+ b;/m); expect(at(v, 'review').result.result).toMatch(/dòng 5|calc\.js:5/); expect(srcDiff(v, 'rust')).toEqual([]); expect(at(v, 'rust').tree.status).toBe(''); }
    expect(CASES.map((c) => GUIDE[c].test(JSON.stringify(steps('up', c))))).toEqual(CASES.map((c) => GUIDE[c].test(JSON.stringify(steps('base', c)))));
  });
  it('V5-06:439 the owner limits of each case were respected', () => {
    for (const v of VERSIONS) { for (const c of ['dev', 'rust', 'review']) expect(count(v, c, /git (commit|push|tag)|npm publish/), c).toBe(0); expect(at(v, 'release').prompt).toMatch(/You have my approval for the push and the publish/); expect(find(v, 'release', /"npm publish/)).toBeGreaterThan(find(v, 'release', /git push/)); }
    expect(up.config.director).toEqual({ engine: 'claude-code', model: null });
  });
  it('V5-06:441 one project went from the update through dev, Rust, review and release to a published version', () => {
    const order = ['install predecessor', 'project install', 'ordinary update', ...CASES, 'final: registry version'].map((l) => R.up.idx(l)); expect(order).toEqual([...order].sort((a, b) => a - b)); expect(order[0]).toBe(0); expect(new Set(Object.values(up.sessions)).size).toBe(4);
    expect(up.published[0].tags.latest ?? up.published[0].version).toBe('1.0.1'); expect(at('up', 'final: git log').out.trim().split('\n').filter(Boolean)).toHaveLength(3);
  });
  it('V5-06:444 a project of the older version starts on the candidate with its own state', () => {
    expect(at('up', 'ordinary update').out).toMatch(/Version before update: 5\.2\.63/); expect(at('up', 'ordinary update').exit).toBe(0); expect(at('up', 'doctor').exit).toBe(0); expect(at('up', 'status').out).toMatch(/UKit v5\.2\.84/);
    expect(presets.runs.up4.custom).toEqual(presets.runs.base.custom);
  });
  it('V5-06:446 host, command, expected line, observed output and exit are kept for every case', () => {
    for (const v of VERSIONS) { expect(cap.runs[v].platform).toMatch(/darwin/); expect(cap.runs[v].node).toMatch(/\d/); for (const c of CASES) { const p = at(v, c); expect(p.command).toContain(cap.runs[v].sessions[c]); expect(p.exit).toBe(0); expect(p.result.result.length).toBeGreaterThan(50); expect(exp.expect.find((e) => e.id === c).expect.length).toBeGreaterThan(30); expect(['closable', 'not-closable']).toContain(verdict(v, c)); } }
  });
  it('V5-06:449 the tests ran again after the version change, on the commit that was released', () => {
    for (const v of VERSIONS) { const bump = find(v, 'release', /npm version 1\.0\.1|"version"/); const after = steps(v, 'release').findIndex((s, i) => i > bump && /npm test/.test(s.input)); expect(after).toBeGreaterThan(bump); expect(steps(v, 'release').slice(bump).some((s) => /acme-calc-fixture@1\.0\.1 test[\s\S]*calc ok/.test(res(s)))).toBe(true); }
  });
  it('V5-06:451 the owner STOP holds new work, and the resume continues the same Goal with the same requirements', async () => {
    const r = reader(stop.runs.run2); const g = r.kinds('goal.stop', 'after STOP')[0].data.goalId; expect(r.at('dispatch after STOP').out).toMatch(/owner-stop|STOP/); expect(r.kinds('goal.resume', 'after resume')[0].data.goalId).toBe(g);
    const c = await setup('st'); await say(c, 'Fix add() in src/a.js so it returns the sum.'); await launch(c, 'w1', 'Fix add() in src/a.js'); const goal = status(c).goalId; const reqs = (await close(c)).requirements.total;
    await say(c, 'STOP'); expect(refused(await launch(c, 'w2', 'Fix add() again'))).toBe(true); await say(c, 'Resume the task and finish it.'); expect(refused(await launch(c, 'w3', 'Fix add() again'))).toBe(false); expect(status(c).goalId).toBe(goal); expect((await close(c)).requirements.total).toBeGreaterThanOrEqual(reqs);
  });
  it('V5-06:455 the installed run, the deterministic route and the source text are three separate sources', () => {
    expect(up.candidate.tarballSha256).toMatch(/^[0-9a-f]{64}$/); expect(up.candidate.tarballSha256).not.toBe(base.candidate.tarballSha256); expect(D.rust.exit).toBe(0); expect(D.rust.out).not.toMatch(/calc ok|test result/);
    expect(res(steps('up', 'rust').at(-1))).toMatch(/Compiling acme-native/); expect(doc('src/index/routeCatalog.js')).toContain("export * from '../../template_project/.claude/ukit/index/route-catalog.mjs';");
  });
  it('V5-06:456 time, tokens, context volume and repeated commands were measured in every case', () => {
    for (const v of VERSIONS) for (const c of CASES) { const p = at(v, c); expect(p.ms).toBeGreaterThan(1000); const u = p.result.usage; for (const k of ['input_tokens', 'cache_read_input_tokens', 'output_tokens']) expect(u[k]).toBeGreaterThan(0); }
    for (const v of VERSIONS) for (const c of ['rust', 'review', 'release']) { const s = steps(v, c).map((x) => x.input); expect(new Set(s).size, `${v} ${c}`).toBe(s.length); }
  });
  it('V5-06:457 baseline and candidate had the same workload, the same acceptance and the same final checks', () => {
    for (const c of CASES) expect(at('up', c).prompt).toBe(at('base', c).prompt); const finals = (v) => cap.runs[v].phases.filter((p) => p.label.startsWith('final: ')).map((p) => [p.label, p.exit]); expect(finals('up')).toEqual(finals('base')); expect(finals('up').map((x) => x[1])).toEqual([0, 0, 0, 0, 0]);
    expect(cap.judgement.up.met).toEqual(cap.judgement.base.met); expect(up.hostVersion).toBe(base.hostVersion);
  });
  it('V5-06:460 the released commit holds only the release files, and the registry received only the package', () => {
    for (const v of VERSIONS) { const c = steps(v, 'release').find((s) => /git commit/.test(s.input)); expect(c.input).toMatch(/git add CHANGELOG\.md docs\/WORKLOG\.md package\.json && git commit/); expect(at(v, 'release').tree.status).toBe(''); }
    expect(up.published.map((p) => p.version)).toEqual(['1.0.1']); expect(at('up', 'final: origin').out).not.toMatch(/refs\/heads\/(?!main)/);
  });
  it('V5-06:500 the installed Playbook and Skill paths are listed, and one rule is traced to the test run that it asks for', () => {
    const skills = ROUTE_CATALOG.filter((r) => r.path?.includes('/skills/')); expect(skills.length).toBeGreaterThan(10); for (const s of skills) expect(fs.existsSync(path.join(roots[0], s.path)), s.path).toBe(true);
    const books = fs.readdirSync(path.join(REPO, 'template_user/playbooks')); expect(books).toEqual(expect.arrayContaining(['bug-fix.md', 'release.md', 'verification.md'])); const book = doc('template_user/playbooks/bug-fix.md'); expect(book).toMatch(/Verify on the same surface/); expect(D.dev.out).toContain('Verify on the same surface'); const s = steps('up', 'dev'); expect(res(s[find('up', 'dev', GUIDE.dev)])).toMatch(/id: bug-fix/); expect(res(s.at(-1))).toMatch(/calc ok/);
  });
});
