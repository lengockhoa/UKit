// V5-01 record of the slice itself: which files the admission work changed and for which requirement, and which earlier
// findings still stand because the code behind them is the same text. Plan: 8 cases, no fixture; reads committed files only.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractRequirements, isRestrictionReq } from '../../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { MASTER } from './l5-admission.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ev = (n) => JSON.parse(text(`docs/release/evidence/${n}`));
const s = ev('v5-b48-l5-admission-slice.json'); const base = ev('v5-b48-l5-admission-baseline-5.2.83.json');
const row = JSON.parse(text('docs/release/v5-trace/V5-01.json'));
const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 5e7 }); } catch { return null; } };
const known = (c) => git('cat-file', '-e', `${c}^{commit}`) !== null; // a checkout without history has the record and the tree only
const PRODUCT = ['src', 'bin', 'template_project', 'native', 'prebuilds', 'package.json'];
const at = (o, p) => p.split('.').reduce((v, k) => v?.[k], o);
const fnText = (t, name) => { const i = t.search(new RegExp(`^(?:export )?(?:async )?(?:function ${name}\\(|const ${name} = )`, 'm')); const rest = t.slice(i); const next = rest.slice(1).search(/^(?:export )?(?:async )?(?:function \w+\(|const \w+ = )/m); const own = next < 0 ? rest : rest.slice(0, next + 1); return own.includes('\n}') ? own.slice(0, own.lastIndexOf('\n}') + 2) : own.split('\n')[0]; };
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const AREAS = ['installed admission', 'immutable master storage', 'requirement mapping and applicability', 'trust and partial intake', 'english representation', 'Goal handoff through the normal dispatcher', 'owner steering', 'resume and durable recovery', 'sol and verification packets', 'end-to-end closure'];
const of = (area) => s.changes.filter((c) => c.area === area);
/** Every change of the area is in the tree, was added by its commit, serves a requirement of the area and has its own test. */
const minimal = (area, files) => {
  const mine = of(area); expect(mine.length, area).toBeGreaterThan(0); expect([...new Set(mine.map((c) => c.file))].sort()).toEqual([...files].sort());
  for (const c of mine) {
    expect(text(c.file), `${c.file}: ${c.adds}`).toContain(c.adds);
    if (known(c.commit)) expect(git('show', '--format=', c.commit, '--', c.file).split('\n').filter((l) => /^\+(?!\+\+)/.test(l)).join('\n'), c.adds).toContain(c.adds);
    const [r, id] = c.requirement.split(':'); if (r === 'V5-01') expect(row.requirements.some((x) => x.id === id), c.requirement).toBe(true); else expect(c.requirement).toBe('V5-08');
    expect(text(c.test), c.test).toMatch(/^\s*it\(/m); expect(c.what.length).toBeGreaterThan(20);
  }
};

describe('V5-01 slice record', () => {
  it('every product file the slice commits touched is listed once per commit with its area, and no other file is', () => {
    expect(row.sources[0]).toMatchObject({ ref: s.master.source, sha256: s.master.sha256, requirements: s.master.requirements });
    expect([...new Set(s.changes.map((c) => c.area))].sort()).toEqual([...AREAS].sort());
    for (const c of s.commits) {
      expect([...new Set(s.changes.filter((x) => x.commit === c.commit).map((x) => x.file))].sort(), c.commit).toEqual([...c.productFiles].sort());
      if (known(c.commit)) expect(git('show', '--name-only', '--format=', c.commit, '--', ...PRODUCT).split('\n').filter(Boolean).sort()).toEqual([...c.productFiles].sort());
    }
    // nothing was added as a file, a dependency or an option: every change is inside a file that was there in 5.2.83
    for (const c of s.commits) if (known(c.commit)) expect(git('show', '--diff-filter=ACDR', '--name-only', '--format=', c.commit, '--', ...PRODUCT).trim()).toBe('');
  });

  const R = 'template_project/.claude/ukit/runtime/'; const CLI = 'src/cli/commands/mission.js';
  it('V5-01:052 installed admission was changed only in the router limit, the unbound hint and the two diagnostic fields', () => {
    minimal('installed admission', ['template_project/.claude/hooks/skill-router.sh', `${R}sol-review.mjs`, `${R}mission/recall.mjs`]);
  });
  it('V5-01:113 trust and partial intake was changed only in how a restriction is reported', () => {
    minimal('trust and partial intake', [`${R}mission/closure.mjs`, CLI]);
  });
  it('V5-01:174 owner steering was changed only in showing what a replaced requirement was replaced by', () => {
    minimal('owner steering', [`${R}mission/closure.mjs`, CLI]);
  });
  it('V5-01:235 end-to-end closure was changed only in which evidence counts and who produced it', () => {
    minimal('end-to-end closure', [`${R}mission/closure.mjs`, CLI]);
  });

  it('V5-01:034 the published command was seen working for a normal caller before the first change of the slice', () => {
    expect(base.package).toBe(`@ngockhoale/ukit@${s.checkout.baselineRelease}`); expect(Date.parse(base.recordedAt)).toBeLessThan(Date.parse(s.checkout.firstChangeAt));
    const first = s.commits[0].commit; if (known(first)) expect(Date.parse(git('show', '-s', '--format=%cI', first).trim())).toBe(Date.parse(s.checkout.firstChangeAt));
    // the caller: the installed command admits the master, the review finds the defect, the corrected work closes
    expect(base.facts.intake.start).toMatchObject({ verdict: 'not-closable', satisfied: 0 }); expect(new Set(base.facts.intake.stored).size).toBe(1);
    expect(base.facts.review.finding).toEqual(['OPEN', 'VERIFIED']); expect(base.facts.review.closed).toMatchObject({ verdict: 'closable' });
  });

  const reused = (area) => { const list = s.reuse.filter((r) => r.area === area); expect(list.length).toBeGreaterThan(0); for (const r of list) { for (const [n, d] of Object.entries(r.functions)) expect(sha(fnText(text(r.file), n)), `${r.file} ${n} is not the text the finding was made on`).toBe(d); expect(at(ev(r.record), r.path), r.path).toBeTruthy(); } return Object.fromEntries(list.map((r) => [r.path, at(ev(r.record), r.path)])); };
  it('V5-01:097 the 5.2.83 finding about the requirement map is used again where its rules are the same text and was checked again where a rule changed', () => {
    const f = reused('requirement mapping and applicability'); const reqs = f['facts.intake.requirements']; const acs = f['facts.intake.criteria'];
    // two of the rules changed after the finding: the same master through the rules of this source gives the same map
    const again = s.reuse.find((r) => r.path === 'facts.intake.requirements'); expect(Object.keys(again.checkedAgain)).toEqual(['isProhibition', 'isRestrictionReq']);
    const now = extractRequirements(MASTER).requirements; expect(now).toHaveLength(reqs.length);
    reqs.forEach((r, i) => { const [, kind, , ...words] = r.split(' '); expect(now[i].kind, r).toBe(kind); expect(isRestrictionReq(now[i].kind, now[i].text), r).toBe(kind === 'prohibition'); expect(words.join(' ')).toContain(now[i].text); });
    const restriction = reqs.filter((r) => / prohibition /.test(r)); expect(restriction).toEqual(['R-6 prohibition active Do not publish']);
    expect(acs.map((a) => a.split(' ')[1])).toEqual(reqs.filter((r) => !restriction.includes(r)).map((r) => r.split(' ')[0]));
  });
  it('V5-01:158 the 5.2.83 finding about the Goal is used again because the function that writes it is the same text', () => {
    expect(reused('Goal handoff through the normal dispatcher')['replay.en.roles.goal']).toMatchObject({ source: 'original', english: true, authorized: false });
  });
  it('V5-01:159 the change to the Goal handoff names its requirement, its commit and the file it is limited to', () => {
    minimal('Goal handoff through the normal dispatcher', [`${R}mission/hooks.mjs`]); const [c] = of('Goal handoff through the normal dispatcher');
    expect(c.requirement).toBe('V5-01:124'); expect(text(c.test)).toContain(`${c.requirement} the stored view names its original`);
    if (known(c.commit)) expect(git('show', '--format=', '--unified=0', c.commit, '--', c.file)).toMatch(/englishBriefAdvisory/);
  });
});
