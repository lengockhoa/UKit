import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// TASK-012 — unattended completion-loop guidance in template_project/instructions/core.md
// rendered into CLAUDE.md/AGENTS.md via `yarn docs:render` (SPEC §9, FR-008).

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CORE = resolve(repoRoot, 'template_project/instructions/core.md');
const CLAUDE = resolve(repoRoot, 'template_project/CLAUDE.md');
const AGENTS = resolve(repoRoot, 'template_project/AGENTS.md');

const read = (path) => readFileSync(path, 'utf8');

const SECTION_HEADER = '## Unattended Completion Loop';
const RULE_MARKERS = [
  '<!-- RULE: UNATTENDED-01 -->',
  '<!-- RULE: UNATTENDED-02 -->',
  '<!-- RULE: UNATTENDED-03 -->',
  '<!-- RULE: UNATTENDED-04 -->',
];

describe('TASK-012 unattended completion loop', () => {
  it('core.md contains the section header and all four UNATTENDED-0N markers', () => {
    const core = read(CORE);
    expect(core).toContain(SECTION_HEADER);
    for (const marker of RULE_MARKERS) {
      expect(core, `missing marker ${marker}`).toContain(marker);
    }
  });

  it('rendered CLAUDE.md and AGENTS.md contain the section header', () => {
    expect(read(CLAUDE)).toContain(SECTION_HEADER);
    expect(read(AGENTS)).toContain(SECTION_HEADER);
  });

  it('section text includes the retry caps, state machine, and deny rule', () => {
    const core = read(CORE);
    const start = core.indexOf(SECTION_HEADER);
    expect(start, 'section header missing').toBeGreaterThanOrEqual(0);
    const end = core.indexOf('\n## ', start + SECTION_HEADER.length);
    const section = (end === -1 ? core.slice(start) : core.slice(start, end))
      .replace(/\s+/g, ' '); // SPEC §9 wraps inline code across lines

    expect(section).toContain('maxAttemptsPerFailure: 2');
    expect(section).toContain('maxRecoveryStrategies: 2');
    for (const state of ['UNDERSTAND', 'PLAN', 'IMPLEMENT', 'VERIFY', 'FIX', 'REVERIFY', 'COMPLETE']) {
      expect(section, `missing state ${state}`).toContain(state);
    }
    expect(section).toContain('BLOCKED only on true external blockers');
    expect(section).toContain('never becomes a question');
    expect(section).toContain('safer alternative');
  });

  it('section sits between ## Adaptive Autonomy and ## 3-Tier Model Routing', () => {
    const core = read(CORE);
    const adaptive = core.indexOf('## Adaptive Autonomy');
    const section = core.indexOf(SECTION_HEADER);
    const routing = core.indexOf('## 3-Tier Model Routing');
    expect(adaptive).toBeGreaterThanOrEqual(0);
    expect(routing).toBeGreaterThanOrEqual(0);
    expect(section).toBeGreaterThan(adaptive);
    expect(section).toBeLessThan(routing);
  });
});
