import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// advisor-plan is a planning-only skill: it turns an advisor/reference document
// into a LEDGER + bounded tasks + deliberate-future queue. The skill is prose, so
// these tests pin the structural markers a create session reads (the same posture
// as tests/consistency/handoffCreateQueueing.test.js). The manifest/route-catalog
// entry is asserted elsewhere (tests/index/routeCatalog.test.js).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKILL_DIR = 'template_project/.claude/skills/advisor-plan';
const read = (rel) => fs.readFileSync(path.join(root, SKILL_DIR, rel), 'utf8');

describe('advisor-plan skill', () => {
  it('has frontmatter name + "Use when" description and phases A-D', () => {
    const skill = read('SKILL.md');
    const fm = skill.match(/^---\n([\s\S]*?)\n---/);
    expect(fm).not.toBeNull();
    expect(fm[1]).toMatch(/^name:\s*advisor-plan\s*$/m);
    expect(fm[1]).toMatch(/^description:\s*Use when\b/m);
    expect(fm[1]).toMatch(/advisor/i);
    expect(fm[1]).toMatch(/reference/i);
    expect(fm[1]).toMatch(/replan/i);
    expect(fm[1]).toMatch(/tư vấn|kế hoạch/i);
    for (const phase of ['A', 'B', 'C', 'D']) {
      expect(skill).toMatch(new RegExp(`^##+ Phase ${phase}\\b`, 'm'));
    }
    expect(skill).toContain('[REFERENCE.md](./REFERENCE.md)');
  });

  it('REFERENCE.md ledger template carries dispositions and the coverage footer', () => {
    const ref = read('REFERENCE.md');
    expect(ref).toContain('| R-ID | Source | Requirement | Disposition | Alternatives | Task | Test/Acceptance |');
    for (const d of ['feasible', 'adapted', 'deferred', 'blocker']) {
      expect(ref).toContain(d);
    }
    expect(ref).toContain('Coverage: N/N rows dispositioned');
    expect(ref).toMatch(/disposition coverage is not implementation coverage/i);
    for (const line of ['QueueIntent: deliberate-future', 'QueueOrder:', 'QueueDrain: separate-backlog', 'QueueSource:']) {
      expect(ref).toContain(line);
    }
    expect(ref).toMatch(/800 lines/);
  });

  it('is honest about Codex and never claims Codex model switching', () => {
    const skill = read('SKILL.md');
    expect(skill).toMatch(/Codex[^\n]*no pre-tool hooks/i);
    expect(skill).toMatch(/instruction-mediated/i);
    expect(skill).not.toMatch(/switch.*codex model/i);
    expect(skill).toMatch(/@smol/);
    expect(skill).toMatch(/@default/);
    expect(skill).toMatch(/@slow/);
  });

  it('forbids GREEN escalation and names executable-instruction files', () => {
    const skill = read('SKILL.md');
    expect(skill).toMatch(/never (implement|escalate)[^\n]*(create|plan)/i);
    expect(skill).toMatch(/docs and tests only|docs\/tests only/i);
    expect(skill).toMatch(/GREEN/);
    for (const exe of ['SKILL.md', 'commands', 'agents', 'AGENTS.md']) {
      expect(skill).toContain(exe);
    }
    expect(skill).toMatch(/executable instructions/i);
    expect(skill).toContain(
      'handoff-create starts a handoff; it is not the lane for absorbing a 27-requirement advisor roadmap mid-run.',
    );
  });

  it('requires feasibility evidence, candidate plans with a rubric, TDD cases and the queue threshold', () => {
    const skill = read('SKILL.md');
    const ref = read('REFERENCE.md');
    const fm = skill.match(/^---\n([\s\S]*?)\n---/)[1];
    expect(fm).toMatch(/any (task|plan)|bất kỳ/i);
    expect(skill).toMatch(/\*\*Feasibility evidence\*\*/);
    expect(skill).toMatch(/git log/);
    expect(skill).toMatch(/git diff/);
    expect(skill).toMatch(/git status/);
    expect(skill).toMatch(/query-index|resolve-context/);
    expect(skill).toMatch(/file:line or commit/i);
    expect(skill).toMatch(/\*\*Candidate plans\*\*/);
    expect(skill).toMatch(/2-3 candidate/i);
    expect(skill).toMatch(/rubric/i);
    expect(skill).toMatch(/happy[^\n]*edge[^\n]*error/i);
    expect(skill).toMatch(/never just "tests pass"/i);
    expect(skill).toMatch(/at most 10 tasks[^\n]*all active/i);
    expect(skill).toMatch(/more than 10[^\n]*queued blueprints/i);
    expect(ref).toMatch(/^## Candidate plan rubric/m);
    expect(ref).toMatch(/^## Feasibility evidence/m);
    expect(skill.split('\n').length).toBeLessThanOrEqual(110);
  });

  it('REFERENCE.md research rules: sanitized queries and untrusted sources', () => {
    const ref = read('REFERENCE.md');
    expect(ref).toMatch(/sanitized quer/i);
    expect(ref).toMatch(/keywords only/i);
    expect(ref).toMatch(/untrusted/i);
    expect(ref).toMatch(/never (become|run|execute)[^\n]*command/i);
    expect(ref).toMatch(/searchGitHub/);
    expect(ref).toMatch(/WebSearch/);
    expect(ref).toMatch(/`gh`/);
    expect(ref).toMatch(/no external research/i);
  });
});
