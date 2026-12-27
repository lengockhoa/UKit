// Bug hunt 5.2.93 lane 9: a blocking review verdict written with a reason or in bold must not drop out of the panel.
import { describe, expect, it } from 'vitest';
import { aggregatePanelVerdicts } from '../../template_project/.claude/ukit/index/review-panel-aggregate.mjs';

describe('aggregatePanelVerdicts', () => {
  it.each([
    'CHANGES-REQUESTED — the lock is never released',
    'CHANGES_REQUESTED (2 important)',
    'CRITICAL-BLOCK: data loss',
    '**CHANGES-REQUESTED**',
  ])('counts "VERDICT: %s" as blocking', (line) => {
    const res = aggregatePanelVerdicts([`PANEL_MEMBER: code\nVERDICT: ${line}\n`, 'PANEL_MEMBER: smart\nVERDICT: APPROVED\n']);
    expect(res.verdict).toBe('changes_requested');
    expect(res.unparsed).toEqual([]);
  });
});
