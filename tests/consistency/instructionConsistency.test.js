import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Instruction consistency regression tests for the handoff RULES state machine
// and its rendered mirrors. Wording assertions below are CONTRACT tests: they pin
// the agreed wording so a silent drift (e.g. reintroducing `Phase: done` on clear
// or lowercase `archive/` as the active cycle target) fails loudly.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const TEMPLATE_RULES = 'template_project/docs/AI_HANDOFF/RULES.md';
const ROOT_RULES = 'docs/AI_HANDOFF/RULES.md';
const CORE = 'template_project/instructions/core.md';
const TEMPLATE_CLAUDE = 'template_project/CLAUDE.md';
const TEMPLATE_AGENTS = 'template_project/AGENTS.md';

// Extract the body of a `- ` bullet or section for a given heading/rule marker.
const sectionAfter = (text, heading) => {
  const start = text.indexOf(heading);
  if (start === -1) return '';
  const rest = text.slice(start + heading.length);
  const next = rest.search(/\n## /);
  return next === -1 ? rest : rest.slice(0, next);
};

describe('CONTRACT: root and template RULES mirror stay identical', () => {
  it('docs/AI_HANDOFF/RULES.md equals template_project/docs/AI_HANDOFF/RULES.md', () => {
    expect(read(ROOT_RULES)).toBe(read(TEMPLATE_RULES));
  });
});

describe('CONTRACT: RULES clear/archive/resume wording (uppercase ARCHIVE, Paused)', () => {
  const rules = read(TEMPLATE_RULES);

  it('active completed history is ARCHIVE/, legacy archive/ is read-only provenance', () => {
    expect(rules).toContain('`ARCHIVE/`');
    expect(rules).toMatch(/legacy[^\n]*`archive\/`/);
  });

  it('clear is pause/cancel, never completion, and never sets Phase: done while work is open', () => {
    const clear = sectionAfter(rules, '## Clear Handoff');
    expect(clear).toMatch(/Paused: yes/);
    expect(clear).toMatch(/không phải completion|not completion/);
    expect(clear).toMatch(/Không giả `Phase: done`/);
    expect(clear).not.toMatch(/`RUN\.md` → `Phase: done` hoặc xóa/);
  });

  it('archive only completed cycles into ARCHIVE/cycle-NN/', () => {
    const clear = sectionAfter(rules, '## Clear Handoff');
    expect(clear).toMatch(/ARCHIVE\/cycle-NN\//);
    expect(clear).not.toMatch(/archive\/cycle-NNN\.md/);
  });

  it('fullstack Phase 0 does not auto-import HISTORY/ARCHIVE, docs/TASKS.md or unrelated WIP', () => {
    expect(rules).toMatch(/Không tự nhập HISTORY\/ARCHIVE/);
  });

  it('failed local tasks are not mapped to external blocked (UNATTENDED-03 alignment)', () => {
    expect(rules).toMatch(/local failure không phải external blocked/);
  });
});

describe('CONTRACT: removed contradictions stay removed (RULES + core + mirrors)', () => {
  const rules = read(TEMPLATE_RULES);
  const core = read(CORE);

  it('dirty tree never blanket-commits or unstages unrelated owner changes', () => {
    expect(rules).not.toMatch(/Working tree bẩn \| commit checkpoint rồi chạy tiếp/);
    expect(rules).toMatch(/KHÔNG blanket-commit/);
  });

  it('FAIL no longer maps straight to blocked; blocked is external blocker or owner-decision conflict only', () => {
    expect(rules).not.toMatch(/\[FAIL\]──▶ blocked$/m);
    expect(rules).toMatch(/\[FAIL\]──▶ in_progress/);
    expect(rules).toMatch(/requirement conflict thật cần owner quyết định/);
  });

  it('quiet-period scans frozen scope only, not historical or out-of-scope backlog', () => {
    expect(rules).toMatch(/\*\*frozen scope\*\* \(ScopePlans\/ScopeQueue trong RUN\) rỗng/);
    expect(rules).toMatch(/Lịch sử HISTORY\/ARCHIVE và backlog ngoài scope không nằm trong quiet scan/);
  });

  it('SessionStart resume is no longer unconditional: gated on Paused: no and session ownership', () => {
    expect(rules).not.toMatch(/tự inject lệnh chạy tiếp — nên compact/);
    expect(rules).toMatch(/chỉ inject lệnh chạy tiếp khi `Phase:` ≠ `done`\/`blocked`, `Paused: no`/);
    expect(core).toMatch(/resume chỉ tiếp tục frozen scope khi `Paused: no`/);
    expect(core).not.toMatch(/resume tự động mọi task chưa xong/);
  });

  it('run liveness is conditional on Paused and ownership; Stop never blocks (v4)', () => {
    expect(rules).toMatch(/với `Paused: no` và session thuộc ownership/);
    expect(rules).toMatch(/UKit v4 không chặn Stop|Không còn Stop gate \(UKit v4\)/);
    expect(rules).not.toMatch(/Stop hook từ chối\n  stop kèm `Next:` step\. Breaker/);
    expect(core).not.toMatch(/Phase: ` ≠ `done`\/`blocked` = run còn sống — Stop gate từ chối stop, trả về `Next:`\. Chỉ/);
  });
});

describe('CONTRACT: core.md HAND-02 and UNATTENDED-03 align with RULES', () => {
  const core = read(CORE);

  it('HAND-02 names completed-only ARCHIVE/cycle-NN/ and Paused: yes on clear', () => {
    const hand02 = sectionAfter(core, '<!-- RULE: HAND-02 -->');
    expect(hand02).toContain('ARCHIVE/cycle-NN/');
    expect(hand02).toContain('Paused: yes');
    expect(hand02).not.toContain('archive `archive/cycle-NN/`');
    expect(hand02).not.toMatch(/`Phase: done` →?\s*$/m);
  });

  it('UNATTENDED-03 names a genuine requirement conflict as the only non-external blocker', () => {
    const u03 = sectionAfter(core, '<!-- RULE: UNATTENDED-03 -->');
    expect(u03).toMatch(/genuine requirement conflict/);
    expect(u03).toMatch(/Test failures, lint errors, review findings, plan findings/);
    expect(u03).toMatch(/continue independent scope tasks/);
  });
});

describe('CONTRACT: rendered template mirrors reflect core.md and carry no repo-only release policy', () => {
  it('template CLAUDE.md and AGENTS.md contain the HAND-02 Paused wording', () => {
    expect(read(TEMPLATE_CLAUDE)).toContain('Paused: yes');
    expect(read(TEMPLATE_AGENTS)).toContain('Paused: yes');
  });

  it('template CLAUDE.md and AGENTS.md contain UNATTENDED-03 requirement-conflict wording', () => {
    expect(read(TEMPLATE_CLAUDE)).toContain('genuine requirement conflict');
    expect(read(TEMPLATE_AGENTS)).toContain('genuine requirement conflict');
  });

  it('repo-only Release Policy never ships into template mirrors', () => {
    for (const p of [TEMPLATE_CLAUDE, TEMPLATE_AGENTS, CORE]) {
      const text = read(p);
      expect(text).not.toMatch(/## Release Policy/);
      expect(text).not.toMatch(/npm publish/);
    }
  });
});
