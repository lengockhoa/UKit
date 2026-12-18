// @test-size small
// V5-06 wave 10: managed deduplication - the section merge never duplicates a managed section, keeps owner edits and
// ownership protections, and decides from recorded state bound to the template given. Pure in-process.
import { describe, expect, it } from 'vitest';
import { mergeManagedTemplate, recordFor, sectionHashes, renamesFor } from '../../src/core/managedTemplateMerge.js';

const TPL = '# T\n\nintro\n\n## Alpha\n\nalpha body\n\n## Beta\n\nbeta body\n';
const count = (text, needle) => text.split(needle).length - 1;

describe('V5-06 managed deduplication', () => {
  // V5-06 #141
  it('a template merged onto its own copy is unchanged and repeating the merge never grows the file', () => {
    const a = mergeManagedTemplate({ existing: TPL, template: TPL, recorded: recordFor(TPL) });
    expect(a.changed).toBe(false);
    const grown = mergeManagedTemplate({ existing: '# T\n\nintro\n', template: TPL, recorded: null });
    const again = mergeManagedTemplate({ existing: grown.content, template: TPL, recorded: grown.sections });
    expect(again.changed).toBe(false);
    expect(count(again.content, '## Alpha')).toBe(1);
    expect(count(again.content, '## Beta')).toBe(1);
  });

  // V5-06 #150
  it('an owner edited managed section is kept verbatim and a notice is only raised once the template moved', () => {
    const rec = recordFor(TPL);
    const edited = TPL.replace('alpha body', 'MY CUSTOM ALPHA');
    const same = mergeManagedTemplate({ existing: edited, template: TPL, recorded: rec });
    expect(same.content).toContain('MY CUSTOM ALPHA');
    expect(same.notices).toEqual([]);
    const moved = mergeManagedTemplate({ existing: edited, template: TPL.replace('alpha body', 'alpha body v2'), recorded: rec });
    expect(moved.content).toContain('MY CUSTOM ALPHA');
    expect(moved.content).not.toContain('v2');
    expect(moved.notices).toEqual([{ heading: '## Alpha' }]);
  });

  // V5-06 #159
  it('an untouched section follows the template while the owner only sections stay in place', () => {
    const rec = recordFor(TPL);
    const existing = `${TPL}\n## Mine\n\nowner notes\n`;
    const tpl2 = TPL.replace('beta body', 'beta body v2');
    const r = mergeManagedTemplate({ existing, template: tpl2, recorded: rec });
    expect(r.content).toContain('beta body v2');
    expect(r.content).toContain('## Mine\n\nowner notes');
    expect(count(r.content, '## Beta')).toBe(1);
  });

  // V5-06 #152
  it('a section the owner deleted stays deleted because recorded state says it was already offered', () => {
    const rec = recordFor(TPL);
    const existing = '# T\n\nintro\n\n## Alpha\n\nalpha body\n';
    const r = mergeManagedTemplate({ existing, template: TPL, recorded: rec });
    expect(r.changed).toBe(false);
    expect(r.content).not.toContain('## Beta');
  });

  // V5-06 #152
  it('without a trusted record a missing template section is appended exactly once', () => {
    const existing = '# T\n\nintro\n\n## Alpha\n\nalpha body\n';
    const first = mergeManagedTemplate({ existing, template: TPL, recorded: null });
    expect(first.changed).toBe(true);
    expect(count(first.content, '## Beta')).toBe(1);
    const second = mergeManagedTemplate({ existing: first.content, template: TPL, recorded: first.sections });
    expect(second.changed).toBe(false);
  });

  // V5-06 #154
  it('the decision is bound to the template given: the stored hash map reflects exactly that template', () => {
    const r = mergeManagedTemplate({ existing: TPL, template: TPL, recorded: recordFor(TPL) });
    expect(r.sections).toEqual(recordFor(TPL));
    const other = TPL.replace('beta body', 'other');
    expect(mergeManagedTemplate({ existing: TPL, template: other, recorded: recordFor(TPL) }).sections).toEqual(recordFor(other));
    expect(recordFor(TPL)).not.toEqual(recordFor(other));
  });

  // V5-06 #158
  it('unchanged content hashes identically so an earlier finding is reusable and a change alters only its section', () => {
    const a = sectionHashes(TPL); const b = sectionHashes(TPL.replace('beta body', 'x'));
    expect(sectionHashes(TPL)).toEqual(a);
    expect(a['## Alpha']).toBe(b['## Alpha']);
    expect(a['## Beta']).not.toBe(b['## Beta']);
  });

  // V5-06 #159
  it('requirement scope references in section text survive a merge byte for byte', () => {
    const t = '# T\n\n## Rules\n\nSee V5-06 #159 and `src/a.js`.\n';
    const r = mergeManagedTemplate({ existing: t.replace('#159', '#160'), template: t, recorded: recordFor(t) });
    expect(r.content).toContain('V5-06 #160');
    expect(r.content).toContain('`src/a.js`');
  });

  // V5-06 #150
  it('BOM and CRLF of the owner file are preserved when a section is added', () => {
    const existing = '﻿# T\r\n\r\n## Alpha\r\n\r\nalpha body\r\n';
    const r = mergeManagedTemplate({ existing, template: TPL, recorded: null });
    expect(r.content.startsWith('﻿')).toBe(true);
    expect(r.content).toContain('## Beta\r\n');
    expect(r.content.replace(/\r\n/g, '')).not.toContain('\n');
  });

  // V5-06 #150
  it('a heading quoted inside a code fence is not a section and never blocks the real section', () => {
    const existing = '# T\n\n## Alpha\n\n```\n## Beta\n```\n';
    const r = mergeManagedTemplate({ existing, template: TPL, recorded: null });
    expect(count(r.content, '## Beta\n\nbeta body')).toBe(1);
  });

  // V5-06 #159
  it('no shipped heading rename is registered for an unknown file', () => {
    expect(renamesFor('docs/nothing.md')).toEqual([]);
  });
});
