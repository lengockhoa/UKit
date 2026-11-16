import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { mergeManagedTemplate, recordFor, sectionHashes } from '../../src/core/managedTemplateMerge.js';

// Section-level merge for managed_template files (replaces the old `.ukit-new` sidecar).
const T1 = '# Title\nintro\n\n## A\nalpha v1\n\n## B\nbeta v1\n';
const T2 = '# Title\nintro\n\n## A\nalpha v2\n\n## B\nbeta v1\n\n## C\ngamma v2\n';

const merge = (existing, template, recorded) => mergeManagedTemplate({ existing, template, recorded });

describe('mergeManagedTemplate', () => {
  it('replaces untouched sections, adds new template sections in position', () => {
    const r = merge(T1, T2, sectionHashes(T1));
    expect(r.content).toBe(T2);
    expect(r.changed).toBe(true);
    expect(r.notices).toEqual([]);
  });

  it('keeps an owner-changed section, notices once when the template also changed', () => {
    const edited = T1.replace('alpha v1', 'alpha MINE');
    const r = merge(edited, T2, sectionHashes(T1));
    expect(r.content).toContain('alpha MINE');
    expect(r.content).not.toContain('alpha v2');
    expect(r.content).toContain('gamma v2');
    expect(r.notices).toEqual([{ heading: '## A' }]);

    // Second run with the same template and recorded hashes from the first: no write, no notice.
    const again = merge(r.content, T2, r.sections);
    expect(again.changed).toBe(false);
    expect(again.content).toBe(r.content);
    expect(again.notices).toEqual([]);
  });

  it('keeps owner-only sections in their relative position', () => {
    const edited = T1.replace('## B', '## Mine\nmy notes\n\n## B');
    const r = merge(edited, T2, sectionHashes(T1));
    const order = [...r.content.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(order).toEqual(['A', 'Mine', 'B', 'C']);
  });

  it('first run without a baseline keeps differing sections silently and records hashes', () => {
    const edited = T1.replace('beta v1', 'beta MINE');
    const r = merge(edited, T2, null);
    expect(r.content).toContain('beta MINE');
    expect(r.notices).toEqual([]);
    expect(r.sections['## B']).toBe(sectionHashes(T2)['## B']);
    const again = merge(r.content, T2, r.sections);
    expect(again.changed).toBe(false);
    expect(again.notices).toEqual([]);
  });

  it('removes an upstream-removed section the owner never changed; keeps it when changed', () => {
    const next = '# Title\nintro\n\n## A\nalpha v1\n';
    expect(merge(T1, next, sectionHashes(T1)).content).toBe(next);
    const edited = T1.replace('beta v1', 'beta MINE');
    const r = merge(edited, next, sectionHashes(T1));
    expect(r.content).toContain('beta MINE');
    // once kept it is owner-only: no longer recorded
    expect(r.sections['## B']).toBeUndefined();
  });

  it('preserves CRLF and BOM, and ignores ## inside code fences', () => {
    const existing = `﻿${T1.replace('alpha v1', 'alpha MINE').replace(/\n/g, '\r\n')}`;
    const r = merge(existing, T2, sectionHashes(T1));
    expect(r.content.startsWith('﻿')).toBe(true);
    expect(r.content.replace(/\r\n/g, '')).not.toContain('\n');
    expect(r.content).toContain('gamma v2');
    const fenced = '# T\n\n## A\n```\n## not a heading\n```\n';
    expect(Object.keys(sectionHashes(fenced))).toEqual(['', '## A']);
  });

  it('unclosed fence in an owner-edited section: three feed-back runs are stable, no duplicated heading', () => {
    const edited = T1.replace('beta v1', 'beta MINE\n```js\nunclosed');
    let rec = sectionHashes(T1);
    let text = edited;
    const outs = [];
    for (let i = 0; i < 3; i += 1) {
      const r = merge(text, T2, rec);
      outs.push(r.content);
      text = r.content;
      rec = r.sections;
    }
    expect(outs[1]).toBe(outs[0]);
    expect(outs[2]).toBe(outs[1]);
    expect(outs[2].match(/^## C$/gm)).toHaveLength(1);
    expect(outs[2].match(/^## A$/gm)).toHaveLength(1);
    expect(outs[2]).toContain('beta MINE');
  });

  it('heading already present as a line is never appended again (guard)', () => {
    // fence opened with a longer run and closed too short stays unclosed; heading inside must not duplicate
    const odd = '# Title\nintro\n\n## A\nalpha v1\n\n````\n```\n## C\n';
    let text = odd;
    let rec = null;
    for (let i = 0; i < 3; i += 1) {
      const r = merge(text, T2, rec);
      text = r.content;
      rec = r.sections;
    }
    expect(text.match(/^## C$/gm)).toHaveLength(1);
  });

  const threeRuns = (text, tpl, rec) => {
    const outs = [];
    for (let i = 0; i < 3; i += 1) {
      const r = merge(text, tpl, rec);
      outs.push(r.content);
      text = r.content;
      rec = r.sections;
    }
    return outs;
  };
  const T3 = `${T1}\n## New\nreal new section\n`;

  it('L1: a ## line quoted in a closed fence does not block the real same-named template section', () => {
    const owner = T1.replace('beta v1', 'beta v1\n```\n## New\n```');
    const outs = threeRuns(owner, T3, sectionHashes(T1));
    expect(outs[0]).toContain('real new section');
    expect(outs[0]).toContain('```\n## New\n```'); // owner's quote kept
    expect(outs[1]).toBe(outs[0]);
    expect(outs[2]).toBe(outs[0]);
  });

  it('L1: a section the owner deleted (recorded as offered) never returns', () => {
    const owner = T2.replace('\n## C\ngamma v2\n', '');
    const outs = threeRuns(owner, T2, recordFor(T2));
    expect(outs[0]).toBe(owner);
    expect(outs[2]).toBe(owner);
  });

  // F-C: a record written by 3.5.6 (no `@format`) recorded EVERY template key, even one it
  // skipped because the heading sat in a fence. It must not be trusted for "already offered".
  describe('legacy (3.5.6) record', () => {
    const twoStep = async (owner, tpl, prev, markdownOpts = {}) => {
      const old = await import('../fixtures/managedTemplateMerge.3.5.6.mjs');
      const o = old.mergeManagedTemplate({ existing: owner, template: prev, recorded: old.sectionHashes(prev), ...markdownOpts });
      const outs = [];
      let text = o.content;
      let rec = o.sections;
      for (let i = 0; i < 3; i += 1) {
        const r = merge(text, tpl, rec);
        outs.push(r);
        text = r.content;
        rec = r.sections;
      }
      return { oldOut: o, outs };
    };

    it('reviewer probe: 3.5.6 skipped a quoted heading and recorded it; current appends it once, then is byte-stable', async () => {
      const prev = '# T\n\n## A\n\nalpha\n';
      const tpl = `${prev}\n## New\nreal new section\n`;
      const owner = '# T\n\n## A\n\nalpha MINE\n\n```md\n## New\n```\n';
      const { oldOut, outs } = await twoStep(owner, tpl, tpl);
      expect(oldOut.content).toBe(owner); // 3.5.6: blocked
      expect(oldOut.sections['## New']).toBeDefined(); // ...but recorded as present
      expect(outs[0].content.match(/real new section/g)).toHaveLength(1);
      expect(outs[0].content).toContain('alpha MINE');
      expect(outs[0].content).toContain('```md\n## New\n```');
      expect(outs[1].content).toBe(outs[0].content);
      expect(outs[2].content).toBe(outs[0].content);
      expect(outs[0].sections['@format']).toBe('2');
    });

    it('unclosed fence: held and noticed once, no growth', async () => {
      const prev = '# T\n\n## A\n\nalpha\n';
      const tpl = `${prev}\n## New\nreal new section\n`;
      const owner = '# T\n\n## A\n\nalpha\n\n```bash\n## New\n';
      const { outs } = await twoStep(owner, tpl, tpl);
      expect(outs.map((r) => r.content)).toEqual([owner, owner, owner]);
      expect(outs.map((r) => r.notices.filter((n) => n.held).length)).toEqual([1, 0, 0]);
    });

    it('owner-deleted section returns once on the upgrade run, then stays deleted', async () => {
      const owner = T2.replace('\n## C\ngamma v2\n', '');
      const { outs } = await twoStep(owner, T2, T2);
      expect(outs[0].content).toContain('gamma v2'); // documented one-time return
      const deleted = outs[0].content.replace('\n## C\ngamma v2\n', '');
      expect(deleted).not.toBe(outs[0].content);
      let rec = outs[0].sections;
      let text = deleted;
      for (let i = 0; i < 3; i += 1) {
        const r = merge(text, T2, rec);
        expect(r.content).toBe(deleted);
        rec = r.sections;
        text = r.content;
      }
    });

    it('CRLF + BOM: same result as LF, EOL and BOM preserved', async () => {
      const prev = '# T\n\n## A\n\nalpha\n';
      const tpl = `${prev}\n## New\nreal new section\n`;
      const owner = '# T\n\n## A\n\nalpha MINE\n\n```md\n## New\n```\n';
      const crlf = `﻿${owner.replace(/\n/g, '\r\n')}`;
      const lf = (await twoStep(owner, tpl, tpl)).outs;
      const win = (await twoStep(crlf, tpl, tpl)).outs;
      expect(win[0].content.startsWith('﻿')).toBe(true);
      expect(win[0].content.replace(/^﻿/, '').replace(/\r\n/g, '\n')).toBe(lf[0].content);
      expect(win[0].content).toContain('\r\n');
      expect(win[1].content).toBe(win[0].content);
      expect(win[2].content).toBe(win[0].content);
    });

    it('downgrade: 3.5.6 ignores @format/@held/@renamed keys; upgrading again never duplicates', async () => {
      const old = await import('../fixtures/managedTemplateMerge.3.5.6.mjs');
      const owner = '# T\n\n## A\n\nalpha MINE\n\n```md\n## New\n```\n';
      const prev = '# T\n\n## A\n\nalpha\n';
      const tpl = `${prev}\n## New\nreal new section\n`;
      const cur = merge(owner, tpl, old.sectionHashes(prev));
      const strip = (rec) => Object.fromEntries(Object.entries(rec).filter(([k]) => !k.startsWith('@')));
      const a = old.mergeManagedTemplate({ existing: cur.content, template: tpl, recorded: cur.sections });
      const b = old.mergeManagedTemplate({ existing: cur.content, template: tpl, recorded: strip(cur.sections) });
      expect(a.content).toBe(b.content);
      expect(a.notices).toEqual(b.notices);
      // 3.5.6 wrote a record without @format: current treats it as legacy again, no duplicate
      const up = merge(a.content, tpl, a.sections);
      expect(up.content.match(/real new section/g)).toHaveLength(1);
      expect(merge(up.content, tpl, up.sections).content).toBe(up.content);
    });
  });

  it('L1: a corrupt record is treated as no record and converges by run 2', () => {
    const outs = threeRuns(T1, T2, 'garbage');
    expect(outs[0]).toContain('## C\ngamma v2'); // new section added, differing ones kept (no baseline)
    expect(outs[0]).toContain('alpha v1');
    expect(outs[1]).toBe(outs[0]);
    expect(outs[2]).toBe(outs[0]);
  });

  it('L1 upgrade path: no record + quoted heading + real section missing appends it, then is byte-stable', () => {
    const owner = T1.replace('beta v1', 'beta v1\n```\n## New\n```');
    for (const rec of [null, 'garbage', {}, [], { '## A': 5 }]) {
      const outs = threeRuns(owner, T3, rec);
      expect(outs[0], JSON.stringify(rec)).toContain('real new section');
      expect(outs[0]).toContain('```\n## New\n```');
      expect(outs[1]).toBe(outs[0]);
      expect(outs[2]).toBe(outs[0]);
    }
  });

  it('L1 lost record: a section already appended earlier is not appended again, even hidden behind an unclosed fence', () => {
    const owner = `${T1.replace('beta v1', 'beta v1\n```bash')}`;
    const first = merge(owner, T3, null);
    // record lost every time: each run starts with no record
    let text = first.content;
    for (let i = 0; i < 3; i += 1) text = merge(text, T3, null).content;
    expect(text).toBe(first.content);
  });

  const REN = [{ from: '## Old name', to: '## New name', fromHashes: [] }];
  const R1 = '# T\n\n## Old name\nbody v1\n\n## Z\nzed\n';
  const R2 = '# T\n\n## New name\nbody v2\n\n## Z\nzed\n';
  const mergeR = (existing, rec) => mergeManagedTemplate({ existing, template: R2, recorded: rec, renames: REN });

  it('L2: an unedited renamed section is updated in place, not duplicated', () => {
    const r = mergeR(R1, sectionHashes(R1));
    expect(r.content).toBe(R2);
    expect(r.notices).toEqual([]);
    expect(mergeR(r.content, r.sections).changed).toBe(false);
  });

  it('L2: an owner-edited renamed section is kept with one notice and no duplicate', () => {
    const owner = R1.replace('body v1', 'body MINE');
    const r = mergeR(owner, sectionHashes(R1));
    expect(r.content).toContain('body MINE');
    expect(r.content.match(/^## (Old|New) name$/gm)).toHaveLength(1);
    expect(r.notices).toHaveLength(1);
    expect(r.notices[0]).toMatchObject({ heading: '## Old name', renamedTo: '## New name' });
    const again = mergeR(r.content, r.sections);
    expect(again.changed).toBe(false);
    expect(again.notices).toEqual([]);
  });

  it('L2: a 3.5.6 copy holding old and new side by side loses no owner text and gets a notice once', () => {
    const both = '# T\n\n## Old name\nbody MINE\n\n## New name\nbody v2\n\n## Z\nzed\n';
    const r = mergeR(both, sectionHashes(R2));
    expect(r.content).toContain('body MINE');
    expect(r.notices).toHaveLength(1);
    const again = mergeR(r.content, r.sections);
    expect(again.content).toBe(r.content);
    expect(again.notices).toEqual([]);
  });

  it('L2 mechanism (synthetic rename): side-by-side copy whose old section matches a listed fromHashes body drops the stale one', () => {
    const ren = [{ from: '## Old name', to: '## New name', fromHashes: [sectionHashes(R1)['## Old name']] }];
    const both = '# T\n\n## Old name\nbody v1\n\n## New name\nbody v2\n\n## Z\nzed\n';
    const r = mergeManagedTemplate({ existing: both, template: R2, recorded: sectionHashes(R2), renames: ren });
    expect(r.content).toBe(R2);
  });

  it('fuzz: 600 seeded owner edits never lose an owner line, converge by run 2, never duplicate a template section (no record, trusted, junk, 3.5.6-fixture record)', async () => {
    const real = fs.readFileSync(path.resolve(__dirname, '../../template_project/docs/AI_HANDOFF/RULES.md'), 'utf8');
    const synth = '# S\npre\n\n## One\nuno\n\n## Two\n```sh\necho two\n```\n\n## Three\ntres\n';
    const tpls = [real, synth];
    let seed = 12345;
    const rnd = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
    const headingCount = (text, h) => text.split('\n').filter((l) => l.trimEnd() === h).length;
    const legacy = await import('../fixtures/managedTemplateMerge.3.5.6.mjs');
    for (let trial = 0; trial < 600; trial += 1) {
      const tpl = tpls[trial % 2];
      let lines = tpl.split('\n');
      const heads = lines.map((l, i) => (l.startsWith('## ') ? i : -1)).filter((i) => i >= 0);
      const edits = 1 + rnd(4);
      for (let e = 0; e < edits; e += 1) {
        const at = rnd(lines.length);
        const kind = rnd(7);
        if (kind === 0) lines.splice(at, 0, rnd(2) ? '```bash' : '~~~'); // unclosed opener
        else if (kind === 1) { const h = lines[heads[rnd(heads.length)]]; lines.splice(at, 0, '```', h, '```'); } // quoted heading
        else if (kind === 2) { const h = heads[rnd(heads.length)]; let end = lines.findIndex((l, i) => i > h && l.startsWith('## ')); if (end < 0) end = lines.length; lines.splice(h, end - h); } // owner deleted a section
        else if (kind === 3) lines.splice(at, 0, `owner note ${trial}-${e}`);
        else if (kind === 4) lines.splice(at, 0, `## Owner only ${trial}-${e}`, 'mine');
        else if (kind === 5) lines.splice(at, 1, `${lines[at]} EDITED${e}`);
        else lines.splice(at, 0, '````', '```', '## fenced in four', '````');
        if (!lines.length) lines = [''];
      }
      const owner = lines.join('\n');
      // 0 no record, 1 trusted record, 2 junk record, 3 legacy record produced by the 3.5.6 fixture
      const mode = Math.floor(trial / 2) % 4;
      const rec0 = mode === 0 ? null
        : mode === 1 ? recordFor(tpl)
          : mode === 2 ? { '## One': 7 }
            : legacy.mergeManagedTemplate({ existing: owner, template: tpl, recorded: legacy.sectionHashes(tpl) }).sections;
      const outs = [];
      let text = owner;
      let rec = rec0;
      for (let i = 0; i < 3; i += 1) {
        const r = merge(text, tpl, rec);
        outs.push(r.content);
        text = r.content;
        rec = r.sections;
      }
      for (const l of owner.split('\n')) {
        if (l.trim() === '') continue;
        expect(outs[0].split('\n').some((o) => o === l), `trial ${trial} lost owner line ${JSON.stringify(l)}`).toBe(true);
      }
      const ctx = () => `mode ${mode}\nOWNER ${JSON.stringify(owner)}\nOUT0 ${JSON.stringify(outs[0])}\nOUT1 ${JSON.stringify(outs[1])}`;
      expect(outs[1], `trial ${trial} run 2 ${ctx()}`).toBe(outs[0]);
      expect(outs[2], `trial ${trial} run 3`).toBe(outs[0]);
      // No new duplicate section: a quoted heading may gain its real section (L1), but the merge
      // never creates a second parsed section of a name the owner file already parsed once.
      const ownerKeys = new Set(Object.keys(sectionHashes(owner)));
      for (const k of Object.keys(sectionHashes(outs[0]))) {
        if (/#\d+$/.test(k)) expect(ownerKeys.has(k), `trial ${trial} new duplicate ${k}`).toBe(true);
      }
      for (const h of tpl.split('\n').filter((l) => l.startsWith('## '))) {
        expect(headingCount(outs[0], h), `trial ${trial} grew ${h}`).toBeLessThanOrEqual(headingCount(owner, h) + 1);
      }
    }
  });

  it('fuzz: renamed headings (old, new, both, edited, quoted) converge and keep owner text', () => {
    const olds = ['## Old name', '## Z'];
    let seed = 99;
    const rnd = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
    for (let trial = 0; trial < 200; trial += 1) {
      const parts = ['# T\n'];
      if (rnd(2)) parts.push(`## Old name\n${rnd(2) ? 'body v1' : 'body MINE'}\n`);
      if (rnd(2)) parts.push('## New name\nbody v2\n');
      if (rnd(3) === 0) parts.push('```\n## Old name\n```\n');
      parts.push(`${olds[1]}\nzed\n`);
      const owner = parts.join('\n');
      const recs = [null, sectionHashes(R1), sectionHashes(R2)];
      let text = owner;
      let rec = recs[trial % 3];
      const outs = [];
      for (let i = 0; i < 3; i += 1) {
        const r = mergeR(text, rec);
        outs.push(r.content);
        text = r.content;
        rec = r.sections;
      }
      for (const l of owner.split('\n')) {
        if (l.trim() === '' || l === 'body v1' || l === '## Old name' || l === '## New name') continue;
        expect(outs[0].includes(l), `trial ${trial} lost ${l}`).toBe(true);
      }
      if (owner.includes('body MINE')) expect(outs[0]).toContain('body MINE');
      expect(outs[1], `trial ${trial}`).toBe(outs[0]);
      expect(outs[2], `trial ${trial}`).toBe(outs[0]);
    }
  });

  it('fuzz: CRLF and BOM owner files give the same merge as LF, converge by run 2 (300 seeded trials)', () => {
    const synth = '# S\npre\n\n## One\nuno\n\n## Two\n```sh\necho two\n```\n\n## Three\ntres\n';
    let seed = 777;
    const rnd = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
    for (let trial = 0; trial < 300; trial += 1) {
      const lines = synth.split('\n');
      for (let e = 0; e < 1 + rnd(3); e += 1) {
        const at = rnd(lines.length);
        const kind = rnd(4);
        if (kind === 0) lines.splice(at, 0, '```');
        else if (kind === 1) lines.splice(at, 0, '```', lines[2 + rnd(2) * 3] ?? '## One', '```');
        else if (kind === 2) lines.splice(at, 0, `note ${trial}`);
        else lines.splice(at, 0, '## Three');
      }
      const lf = lines.join('\n');
      const rec = trial % 2 ? null : sectionHashes(synth);
      const wrapped = `${trial % 3 === 0 ? '﻿' : ''}${lf.replace(/\n/g, '\r\n')}`;
      const a = merge(lf, synth, rec);
      const b = merge(wrapped, synth, rec);
      expect(b.content.replace(/^﻿/, '').replace(/\r\n/g, '\n'), `trial ${trial}`).toBe(a.content);
      if (a.changed) {
        expect(b.content.includes('\r\n')).toBe(true);
        expect(b.content.startsWith('﻿')).toBe(trial % 3 === 0);
      }
      const b2 = merge(b.content, synth, b.sections);
      expect(b2.changed, `trial ${trial} run 2`).toBe(false);
      expect(b2.content).toBe(b.content);
    }
  });

  it('shipped 3.5.6 merge ignores "@renamed" ack keys; downgrade then upgrade never duplicates', async () => {
    const old = await import('../fixtures/managedTemplateMerge.3.5.6.mjs'); // vendored v3.5.6 bytes, always runs
    const owner = R1.replace('body v1', 'body MINE');
    const r = mergeR(owner, sectionHashes(R1));
    expect(Object.keys(r.sections).some((k) => k.startsWith('@renamed '))).toBe(true);
    const withAck = old.mergeManagedTemplate({ existing: r.content, template: R2, recorded: r.sections });
    const without = old.mergeManagedTemplate({ existing: r.content, template: R2, recorded: Object.fromEntries(Object.entries(r.sections).filter(([k]) => !k.startsWith('@renamed '))) });
    expect(withAck.content).toBe(without.content);
    expect(withAck.notices).toEqual(without.notices);
    // downgrade (old merge, which may append the new heading) then upgrade: nothing owner-written is lost, no third copy
    const up = mergeR(withAck.content, { ...r.sections, ...withAck.sections });
    for (const l of owner.split('\n')) if (l.trim()) expect(up.content).toContain(l);
    expect(up.content.match(/^## New name$/gm)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(mergeR(up.content, up.sections).content).toBe(up.content);
  });

  it('held: unclosed fence + quoted heading + no record is not appended, one notice, no growth (record carried or lost)', () => {
    const owner = T1.replace('beta v1', 'beta v1\n```bash\n## New');
    for (const carry of [true, false]) {
      let text = owner;
      let rec = null;
      const notices = [];
      for (let i = 0; i < 3; i += 1) {
        const r = merge(text, T3, rec);
        notices.push(r.notices.filter((n) => n.held).length);
        expect(r.content, `carry=${carry} run ${i}`).toBe(owner);
        text = r.content;
        rec = carry ? r.sections : null;
        if (carry && i === 0) {
          expect(r.sections['## New']).toBeUndefined(); // not recorded as present
          expect(r.sections['@held ## New']).toBeDefined(); // acked instead
        }
      }
      expect(notices, `carry=${carry}`).toEqual(carry ? [1, 0, 0] : [1, 1, 1]);
    }
  });

  it('held: once the owner closes the fence the section is appended exactly once, then stable', () => {
    const owner = T1.replace('beta v1', 'beta v1\n```bash\n## New');
    const first = merge(owner, T3, null);
    const closed = first.content.replace('```bash\n## New', '```bash\n## New\n```');
    const outs = [];
    let text = closed;
    let rec = first.sections;
    for (let i = 0; i < 3; i += 1) {
      const r = merge(text, T3, rec);
      outs.push(r.content);
      text = r.content;
      rec = r.sections;
    }
    expect(outs[0]).toContain('real new section');
    expect(outs[0].match(/real new section/g)).toHaveLength(1);
    expect(outs[1]).toBe(outs[0]);
    expect(outs[2]).toBe(outs[0]);
  });

  it('shipped 3.5.6 merge ignores "@held" ack keys', async () => {
    const old = await import('../fixtures/managedTemplateMerge.3.5.6.mjs');
    const owner = T1.replace('beta v1', 'beta v1\n```bash\n## New');
    const r = merge(owner, T3, null);
    expect(Object.keys(r.sections).some((k) => k.startsWith('@held '))).toBe(true);
    const strip = Object.fromEntries(Object.entries(r.sections).filter(([k]) => !k.startsWith('@held ')));
    const a = old.mergeManagedTemplate({ existing: owner, template: T3, recorded: r.sections });
    const b = old.mergeManagedTemplate({ existing: owner, template: T3, recorded: strip });
    expect(a.content).toBe(b.content);
    expect(a.notices).toEqual(b.notices);
  });

  it('L2 mechanism (synthetic rename): no record but old text matches a listed fromHashes body updates in place', () => {
    const ren = [{ from: '## Old name', to: '## New name', fromHashes: [sectionHashes(R1)['## Old name']] }];
    const r = mergeManagedTemplate({ existing: R1, template: R2, recorded: null, renames: ren });
    expect(r.content).toBe(R2);
  });

  it('real RULES.md with an unclosed ```bash inserted after the first ## heading never grows', () => {
    const tpl = fs.readFileSync(path.resolve(process.cwd(), 'template_project/docs/AI_HANDOFF/RULES.md'), 'utf8');
    const i = tpl.indexOf('\n## ') + 1;
    const eol = tpl.indexOf('\n', i) + 1;
    const owner = `${tpl.slice(0, eol)}\`\`\`bash\nmy note\n${tpl.slice(eol)}`;
    let text = owner;
    let rec = sectionHashes(tpl);
    const results = [];
    for (let k = 0; k < 3; k += 1) {
      const r = merge(text, tpl, rec);
      results.push(r);
      text = r.content;
      rec = r.sections;
    }
    expect(results[1].changed).toBe(false);
    expect(results[2].changed).toBe(false);
    expect(results[2].content).toBe(results[0].content);
  });

  it('owner edits of the real RULES.md (~~~ opener, last section, preamble) never grow', () => {
    const tpl = fs.readFileSync(path.resolve(process.cwd(), 'template_project/docs/AI_HANDOFF/RULES.md'), 'utf8');
    const firstH = tpl.indexOf('\n## ') + 1;
    const lastH = tpl.lastIndexOf('\n## ') + 1;
    const afterLine = (pos) => tpl.indexOf('\n', pos) + 1;
    const variants = {
      tilde: `${tpl.slice(0, afterLine(firstH))}~~~\nmy note\n${tpl.slice(afterLine(firstH))}`,
      lastSection: `${tpl.slice(0, afterLine(lastH))}\`\`\`\nmy note\n${tpl.slice(afterLine(lastH))}`,
      preamble: `\`\`\`\nmy note\n${tpl}`,
    };
    for (const [name, owner] of Object.entries(variants)) {
      let text = owner;
      let rec = sectionHashes(tpl);
      const outs = [];
      for (let k = 0; k < 3; k += 1) {
        const r = merge(text, tpl, rec);
        outs.push(r);
        text = r.content;
        rec = r.sections;
      }
      expect(outs[1].changed, name).toBe(false);
      expect(outs[2].changed, name).toBe(false);
      expect(outs[2].content, name).toBe(outs[0].content);
    }
  });

  it('template-added section with its own code block does not multiply after an owner unclosed fence', () => {
    const owner = '# R\n\n## A\n```\nmine\n';
    const tpl = '# R\n\n## A\na\n\n## N\n```\nx\n```\n';
    const outs = threeRuns(owner, tpl, sectionHashes('# R\n\n## A\na\n'));
    expect(outs[0].match(/^## N$/gm)).toHaveLength(1);
    expect(outs[1]).toBe(outs[0]);
    expect(outs[2]).toBe(outs[0]);
  });

  it('same with the fence left unclosed: runs 2 and 3 equal run 1, no growth', () => {
    const owner = T1.replace('beta v1', 'beta v1\n```\n## New');
    const outs = threeRuns(owner, T3, sectionHashes(T1));
    expect(outs[1]).toBe(outs[0]);
    expect(outs[2]).toBe(outs[0]);
    expect(outs[2].match(/^## New$/gm).length).toBeLessThanOrEqual(1);
  });

  it('never rewrites or removes a heading-shaped section after an unclosed fence', () => {
    const oldT = '# Title\n\n## B\nbeta\n\n## C\ngamma v1\n';
    const newT = '# Title\n\n## B\nbeta\n\n## C\ngamma v2\n';
    const owner = '# Title\n\n## B\nbeta\n```\ncode\n## C\ngamma v1\n';
    const outs = threeRuns(owner, newT, sectionHashes(oldT));
    expect(outs[0]).toBe(owner);
    expect(outs[2]).toBe(owner);
    const removed = threeRuns(owner, '# Title\n\n## B\nbeta\n', sectionHashes(oldT));
    expect(removed[0]).toBe(owner);
    expect(removed[2]).toBe(owner);
  });

  it('a ```` fence wrapping ``` hides a ## line inside from section parsing', () => {
    const wrapped = '# T\n\n## A\n````\n```\n## fake\n```\n````\n\n## B\nx\n';
    expect(Object.keys(sectionHashes(wrapped))).toEqual(['', '## A', '## B']);
  });

  it('section-less templates follow the whole-file rule', () => {
    const r = merge('mine\n', 'tpl v2\n', sectionHashes('tpl v1\n'));
    expect(r.content).toBe('mine\n');
    expect(r.changed).toBe(false);
    expect(r.notices).toHaveLength(1);
    const ok = merge('tpl v1\n', 'tpl v2\n', sectionHashes('tpl v1\n'));
    expect(ok.content).toBe('tpl v2\n');
  });
});
