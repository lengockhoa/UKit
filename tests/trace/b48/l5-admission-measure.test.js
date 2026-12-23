// V5-01 measured comparison of the installed admission path: published 5.2.83 against this candidate, same master, same acceptance,
// alternating order, expectations and decision rule stored before the first run. Plan: 8 cases, no fixture; reads committed files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractRequirements, isBareGoOn } from '../../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { EXPECTED, PROMPT } from './l5-admission-drive.js';
import { MASTER, sha } from './l5-admission.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ev = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence', n), 'utf8'));
const m = ev('v5-b48-l5-admission-measure.json'); const slice = ev('v5-b48-l5-admission-slice.json'); const SIDES = ['published', 'candidate'];
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const ms = (side, step) => m.samples[side].map((r) => r.ms[step]); const range = (a) => [Math.min(...a), Math.max(...a)];
const overlap = (a, b) => { const [x, y] = [range(a), range(b)]; return x[0] <= y[1] && y[0] <= x[1]; };
const before = (t) => expect(Date.parse(m.expected.at)).toBeLessThan(Date.parse(t));
/** The change added nothing of its own to this area: every file it touched was there before. */
const nothingNew = (area) => { const own = slice.changes.filter((c) => c.area === area); expect(slice.changes.length).toBeGreaterThan(0); for (const c of own) expect(slice.commits.find((x) => x.commit === c.commit).productFiles).toContain(c.file); expect(own.map((c) => c.adds).join('\n')).not.toMatch(/new Map\(|[cC]ache\(|config\./); };
/** The step minus the start of the command line itself is all a cache inside the step could save. */
const impact = (steps, area) => { for (const k of steps) {
  const x = m.impact[k]; expect(x.area).toBe(area); expect(x.atMostMs).toBe(Math.max(0, m.summary.candidate[k].median - m.summary.candidate.start.median)); expect(x.worthALook).toBe(x.atMostMs >= m.expected.rule.minSavingMs);
  expect(x.worthALook, `${k} could save ${x.atMostMs} ms`).toBe(false); expect(overlap(ms('published', k), ms('candidate', k)), k).toBe(true);
} nothingNew(area); };

describe('V5-01 admission path, 5.2.83 against the candidate', () => {
  it('V5-01:260 V5-01:456 V5-01:495 both sides do the same work the same number of times in alternating order, with every sample kept', () => {
    expect([m.published.package, m.candidate.package]).toEqual(['@ngockhoale/ukit@5.2.83', '@ngockhoale/ukit@5.2.84']); expect(m.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(m.masterSha256).toBe(sha(MASTER)); expect(m.rounds).toBeGreaterThanOrEqual(5); before(m.recordedAt);
    for (const side of SIDES) {
      expect(m.samples[side].map((r) => r.round)).toEqual([...Array(m.rounds).keys()]);
      for (const r of m.samples[side]) { expect(r.accepted, `${side} ${r.round}`).toMatchObject({ requirements: true, original: true, refused: true, english: true }); expect(r.accepted.workerHasGoal, `${side} ${r.round}`).toBe(side === 'candidate'); expect(r.bytes.master).toBe(m.samples.published[0].bytes.master); expect(r.load).toBeGreaterThan(0); }
      for (const [step, v] of Object.entries(m.summary[side])) { const a = ms(side, step); expect([v.median, v.min, v.max], `${side} ${step}`).toEqual([med(a), ...range(a)]); }
    }
    // context volume, the same on every round of a side
    for (const side of SIDES) for (const k of ['workerGuidance', 'restore']) expect(m.samples[side].every((r) => r.bytes[k] > 200)).toBe(true);
  });

  it('V5-01:456 duplicate work: "go on" added one unprovable requirement each time in 5.2.83 and none now, while a real order still adds one', () => {
    const plain = m.messages.filter((x) => x.orders === 0); const orders = m.messages.filter((x) => x.orders === 1); expect(plain.length).toBeGreaterThanOrEqual(8); expect(orders.length).toBeGreaterThanOrEqual(4);
    expect(m.expected.messages).toEqual(m.messages.map((x) => [x.text, x.orders]));
    expect(plain.map((x) => x.candidate)).toEqual(plain.map(() => 0)); expect(plain.map((x) => x.published)).toEqual(plain.map(() => 1)); expect(orders.map((x) => [x.published, x.candidate])).toEqual(orders.map(() => [1, 1]));
    for (const x of m.messages) expect(isBareGoOn(x.text), x.text).toBe(x.orders === 0); // and the shipped rule still says so
  });

  it('V5-01:071 what a cache could save when the stored master is read was measured against a rule written before, and it decided', () => { impact(['raw'], 'immutable master storage'); });
  it('V5-01:132 what a cache could save when the English view is stored or read was measured against a rule written before, and it decided', () => { impact(['storeEnglish', 'readEnglish'], 'english representation'); });
  it('V5-01:193 what a cache could save when a new session is restored was measured against a rule written before; the rule asked for a look, and the look decided', () => {
    impact(['restoreAgain'], 'resume and durable recovery'); expect(m.impact.restore.atMostMs).toBeGreaterThan(m.expected.rule.minSavingMs); expect(m.impact.restore.worthALook).toBe(true);
    // the look: only the first start of each new shell script in a project is slow, in both versions alike; a cache cannot take that away
    for (const side of SIDES) { const h = Object.entries(m.look[side]); const cost = (list, k) => list.reduce((n, [, v]) => n + med(v[k]), 0); expect(h.length).toBeGreaterThanOrEqual(8); const sh = h.filter(([n]) => n.endsWith('.sh')); expect(sh.length).toBeGreaterThanOrEqual(4); expect(cost(sh, 'first') - cost(sh, 'again'), side).toBeGreaterThan(0.8 * (cost(h, 'first') - cost(h, 'again'))); }
  });

  it('V5-01:094 V5-01:155 the comparison gave no reason for a new primitive in the requirement map or the Goal handoff, and none was added', () => {
    for (const k of ['admit', 'dispatch']) expect(overlap(ms('published', k), ms('candidate', k)), k).toBe(true);
    for (const area of ['requirement mapping and applicability', 'Goal handoff through the normal dispatcher']) nothingNew(area);
    // the handoff differs in what arrives, not in how: only the candidate's worker gets the goal of the named task
    for (const side of SIDES) expect(m.samples[side].every((r) => r.accepted.workerHasGoal === (side === 'candidate'))).toBe(true);
    // both sides reach the same map, and the shipped rules still produce it from the same master
    expect(m.expected.requirements).toEqual(EXPECTED.requirements); expect(extractRequirements(PROMPT).requirements.map((r) => r.text)).toEqual(EXPECTED.requirements);
  });

  it('V5-01:216 V5-01:412 the review journey is compared on the same packet, the same two reviewer calls and the same outcome', () => {
    for (const side of SIDES) { expect(m.review[side].map((r) => r.round)).toEqual([0, 1, 2]); for (const r of m.review[side]) { expect(r).toMatchObject({ appendix: true, missed: true, restriction: true, finding: EXPECTED.review, closure: EXPECTED.closure }); expect(r.reviewerCalls).toBe(m.review.published[0].reviewerCalls); } }
    for (const side of SIDES) for (const r of m.review[side]) { expect(r.ms).toBeGreaterThan(0); expect(r.load).toBeGreaterThan(0); expect(Math.abs(r.packetBytes - m.review[side][0].packetBytes)).toBeLessThan(20); } // times are samples with their load, not a verdict; the size is stable per side
    nothingNew('sol and verification packets');
  });

  it('V5-01:368 what steering must do was written down before it was seen, and was seen exactly so', () => {
    before(m.steering.observedAt); expect(m.expected.steered).toEqual({ replaces: 'appendix', untouched: 'every other requirement and its evidence' });
    expect(m.steering.before).toEqual(m.expected.requirements); expect(m.steering.after).toEqual([...m.expected.requirements.filter((t) => t !== m.expected.appendix), m.expected.restated]);
    expect(m.steering.superseded.map((x) => x.id)).toEqual([m.steering.replacedId]); expect(m.steering.untouchedProofKept).toBe(true);
  });

  it('V5-01:437 what the closure must say was written down before it was seen, and was seen exactly so in every round', () => {
    for (const side of SIDES) for (const r of m.review[side]) { before(r.observedAt); expect(r.closure).toEqual(m.expected.closure); } expect(m.expected.closure).toEqual(['not-closable', 'closable']);
  });
});
