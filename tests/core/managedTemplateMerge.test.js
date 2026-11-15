import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { mergeManagedTemplate, sectionHashes } from '../../src/core/managedTemplateMerge.js';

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

  it('documented limit: a ## line quoted in a closed fence blocks the same-named template section, stably', () => {
    const owner = T1.replace('beta v1', 'beta v1\n```\n## New\n```');
    const outs = threeRuns(owner, T3, sectionHashes(T1));
    expect(outs[0]).toBe(owner);
    expect(outs[0]).not.toContain('real new section');
    expect(outs[1]).toBe(outs[0]);
    expect(outs[2]).toBe(outs[0]);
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
