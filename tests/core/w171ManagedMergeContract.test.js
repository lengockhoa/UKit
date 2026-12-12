// @test-size small
import { describe, expect, it } from 'vitest';
import { mergeManagedTemplate, recordFor } from '../../src/core/managedTemplateMerge.js';

const TPL = '# T\n\nintro\n\n## Alpha\n\nalpha body\n\n## Beta\n\nbeta body\n';
const OWNER = '# T\n\nintro\n\n## Alpha\n\nalpha body\n';
const deepFreeze = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') deepFreeze(v); }); return Object.freeze(o); };

describe('V5-06 managed merge records trigger, input representation, return value and side effects', () => {
  // V5-06 #152
  it('V5-06 #152 trigger, input representation, return value and side effects of a merge are all observable', () => {
    // trigger: an unrecorded owner file missing a template section
    const rec = deepFreeze({ ...recordFor(OWNER) });
    const snapshot = JSON.stringify(rec);
    // input representation: BOM + CRLF owner file
    const existing = `﻿${OWNER.replace(/\n/g, '\r\n')}`;
    const r = mergeManagedTemplate({ existing, template: TPL, recorded: null });
    // return value: content, changed, sections (record of the template) and notices
    expect(Object.keys(r).sort()).toEqual(expect.arrayContaining(['changed', 'content', 'notices', 'sections']));
    expect(r.changed).toBe(true);
    expect(r.notices).toEqual([]);
    expect(r.sections).toEqual(recordFor(TPL));
    // side effect: the appended section is present once, in the owner's representation (BOM kept, CRLF kept)
    expect(r.content.startsWith('﻿')).toBe(true);
    expect(r.content).toBe(`﻿${TPL.replace(/\n/g, '\r\n')}`);
    // side effect on inputs: a frozen recorded map is never mutated (would throw in strict mode) and keeps its value
    const again = mergeManagedTemplate({ existing: r.content, template: TPL, recorded: r.sections });
    expect(again.changed).toBe(false);
    expect(again.content).toBe(r.content);
    mergeManagedTemplate({ existing, template: TPL, recorded: rec });
    expect(JSON.stringify(rec)).toBe(snapshot);
  });
});
