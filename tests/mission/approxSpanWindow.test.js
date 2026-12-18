import { describe, it, expect } from 'vitest';
import { approxSpan } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

const text = 'Intro line here. Build the export button for reports. It must support CSV format output. Unrelated closing remark.';
const slice = (sp) => text.slice(sp.start, sp.end);

describe('approxSpan multi-sentence window', () => {
  it('maps a two-sentence rewording to both sentences', () => {
    const sp = approxSpan(text, 'Build export button reports supporting CSV format output');
    expect(sp.kind).toBe('approx');
    expect(slice(sp)).toContain('Build the export button');
    expect(slice(sp)).toContain('CSV format output.');
  });
  it('keeps a single winning sentence as one sentence', () => {
    const sp = approxSpan(text, 'Build the export button for reports');
    expect(slice(sp).trim()).toBe('Build the export button for reports.');
  });
  it('returns no span for unrelated requirement', () => {
    expect(approxSpan(text, 'Deploy database migration pipeline tonight')).toBeUndefined();
  });
  it('recovers an inflected rewording deterministically', () => {
    const sp = approxSpan(text, 'Building exports button for reports');
    expect(sp.kind).toBe('approx');
    expect(slice(sp).trim()).toBe('Build the export button for reports.');
  });
  it('stays unproven for an unrelated rewording', () => {
    expect(approxSpan(text, 'Exporting database migration pipelines tonight')).toBeUndefined();
  });
});
