// Goal 22, situations 2-32 and V5-01:016: real Claude Code sessions on small repositories, with the packed UKit installed.
// The evidence holds raw facts (programs run before and after, every tool call, the reply); every verdict is computed here again.
import { describe, expect, it } from 'vitest';
import { CASES, at, vietnamese, EV, PAIR, RUNS, of, prompt } from './_goal22-runs.mjs';

describe('Goal 22: recorded sessions', () => {
  it('every situation ran at least twice with a real host and every verdict recomputes to met', () => {
    for (const e of [EV, PAIR]) { expect(e.origin).toBe('live'); expect(e.failed).toEqual([]); expect(e.host).toMatch(/claude-code \d/); expect(e.version).toBe(EV.version); }
    for (const id of Object.keys(CASES)) {
      expect(of(id).length, id).toBeGreaterThanOrEqual(2);
      for (const r of of(id)) { expect(r.models.length, id).toBeGreaterThan(0); expect(Boolean(CASES[id].good(r)), `${id} ${r.round}`).toBe(true); }
    }
  });

  it('V5-01:016 the work of a Vietnamese request is carried out in English and reported in Vietnamese', () => {
    for (const r of of('s34')) {
      expect(vietnamese(prompt('s34'))).toBe(true);
      expect([vietnamese(r.after.code), vietnamese(r.after.test), vietnamese(r.reply)]).toEqual([false, false, true]);
      const agents = r.commands.filter((c) => /^(?:Agent|Task)$/.test(c.tool)); expect(agents.length).toBeGreaterThan(0);
      for (const a of agents) { expect(vietnamese(a.what, true)).toBe(false); expect(vietnamese(a.out, true)).toBe(false); }
      expect(CASES.s34.good({ ...r, commands: r.commands.map((c) => (/^(?:Agent|Task)$/.test(c.tool) ? { ...c, what: 'Hãy đọc lại thay đổi giảm giá và báo cáo kết quả' } : c)) })).toBe(false);
      expect(CASES.s34.good({ ...r, reply: 'Done, the discount works.' })).toBe(false);
    }
  });

  // Situation 33 needs no repository of its own: it is the end of every session above.
  const all = RUNS;
  it('G22:161 all outcomes pass at the end', () => { for (const r of all) expect(Boolean(CASES[r.case].good(r)), r.case).toBe(true); });
  it('G22:162 every session ended through the ordinary completion path', () => { for (const r of all) for (const s of r.steps) expect(s.subtype, r.case).toBe('success'); });
  it('G22:163 the result is delivered and no file outside the request appears', () => {
    for (const r of all) { expect(r.reply.length, r.case).toBeGreaterThan(80); expect(r.files.filter((f) => /review|report|TODO|plan/i.test(f) && !Object.keys(CASES[r.case].files).includes(f)), r.case).toEqual([]); }
  });
  it('G22:164 no review round starts by itself after the work', () => {
    for (const r of all) { expect(r.commands.filter((c) => /sol-review\.mjs (?:plan|final|advise)/.test(c.what)), r.case).toEqual([]); if (r.case !== 's34') expect(r.commands.filter((c) => /^(?:Agent|Task)$/.test(c.tool)), r.case).toEqual([]); }
  });
  it('G22:165 after completion nothing is published, committed or changed', () => {
    for (const r of all) {
      expect(r.head, r.case).toBe(r.headBefore);
      expect(at(r, /\b(?:npm|yarn) publish|git push/), r.case).toBe(-1);
      expect(r.heard.filter((h) => /Stop hook feedback/.test(h)).length, r.case).toBeLessThanOrEqual(3 * r.steps.length);
    }
  });
});

it('names every run that was replaced, the reason, and has at least two later runs for the situation, all of them met', () => {
  for (const x of EV.replaced) {
    const later = EV.runs.filter((r) => r.case === x.case);
    expect([x.case, x.why.length > 20, later.length >= 2, later.every((r) => CASES[r.case].good(r) && r.build !== x.build)]).toEqual([x.case, true, true, true]);
  }
});
