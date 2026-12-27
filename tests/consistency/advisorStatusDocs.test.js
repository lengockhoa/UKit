import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C94 (advisor-plan) living-state docs must name what shipped: the WORKLOG entry,
// the CODE_MAP symbols, and linked release history preserved outside current STATUS
// while the queued backlog stays listed. Prose docs, so the pin is on the markers.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('C94 advisor-plan living docs', () => {
  it('WORKLOG has a C94 advisor-plan entry', () => {
    // older entries move to docs/archive/WORKLOG-<month>.md
    const kept = fs.readdirSync(path.join(root, 'docs/archive')).filter((f) => /^WORKLOG-.*\.md$/.test(f)).map((f) => `docs/archive/${f}`);
    const text = ['docs/WORKLOG.md', ...kept].map(read).join('\n');
    expect(text).toMatch(/^## 20\d{2}-\d{2}-\d{2} — .*C94/m);
    expect(text).toContain('advisor-plan');
  });

  it('CODE_MAP names the advisor-plan skill and both new symbols', () => {
    const text = read('docs/CODE_MAP.md');
    for (const marker of ['advisor-plan', 'createScopeVerdict', 'classifyAdvisorRequest']) {
      expect(text, `CODE_MAP missing ${marker}`).toContain(marker);
    }
  });

  it('STATUS links preserved release history and keeps the queued backlog listed', () => {
    const text = read('docs/STATUS.md');
    expect(text).toContain('analysis/HANDOFF-POST-3467-TRACE.md');
    const history = read('docs/analysis/HANDOFF-POST-3467-TRACE.md');
    expect(history).toMatch(/3\.4\.14[^\n]*(?:prepared|shipped)/i);
    expect(text).toContain('SO-008');
    expect(text).toContain('SO-009');
    expect(text).toMatch(/GO[- ]?(?:criteria )?measurement|GO criteria/i);
  });

  it('STATUS does not claim 3.4.13 as the current/in-flight version', () => {
    const text = read('docs/STATUS.md');
    const freshness = text.split('## Archive pointer')[0];
    // Pin is "not stuck on 3.4.13", not "still 3.4.14": STATUS moves forward with each release.
    expect(freshness).toMatch(/Updated by:[^\n]*v3\.4\.(?:1[4-9]|[2-9]\d)/);
    expect(freshness).not.toMatch(/Updated by:\s*v3\.4\.13/);
    expect(text).not.toMatch(/currently? (?:on |at )?(?:v)?3\.4\.13/i);
  });
});
