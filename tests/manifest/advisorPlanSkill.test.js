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

  // C94-006: skill-quality audit evidence (RED / GREEN / REFACTOR / trigger accuracy).
  // The records hold verbatim dry-run outcomes; the tests pin that they exist and
  // that every REFACTOR counter is both in SKILL.md and in the REFACTOR record.
  const AUDIT_DIR = 'docs/skill-audits/advisor-plan';
  const readAudit = (rel) => fs.readFileSync(path.join(root, AUDIT_DIR, rel), 'utf8');

  it('audit records exist: RED, GREEN, REFACTOR, trigger accuracy and the host limitations', () => {
    for (const f of ['RED.md', 'GREEN.md', 'REFACTOR.md', 'trigger-accuracy.md', 'LIMITATIONS.md', 'history.json']) {
      expect(fs.existsSync(path.join(root, AUDIT_DIR, f)), f).toBe(true);
    }
    expect(readAudit('RED.md')).toContain(
      'handoff-create starts a handoff; it is not the lane for absorbing a 27-requirement advisor roadmap mid-run.',
    );
    const green = readAudit('GREEN.md');
    for (const s of ['Scenario A', 'Scenario B', 'Scenario C']) expect(green).toContain(s);
    expect(green).toMatch(/3\/3/);
    const trig = readAudit('trigger-accuracy.md');
    expect((trig.match(/^- P\d+ \[should-trigger\]/gm) ?? []).length).toBeGreaterThanOrEqual(3);
    expect((trig.match(/^- P\d+ \[near-miss\]/gm) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(trig).toMatch(/UNSURE: P9/);
    const lim = readAudit('LIMITATIONS.md');
    expect(lim).toMatch(/safeguards flagged this message/);
    expect(lim).toMatch(/\[reasoning_extraction\]/);
    expect(lim).toMatch(/DRY-RUN/);
    const phases = JSON.parse(readAudit('history.json')).map((r) => r.phase);
    for (const p of ['RED', 'GREEN', 'REFACTOR']) expect(phases).toContain(p);
  });

  it('REFACTOR counters are in SKILL.md and each has an audit entry', () => {
    const skill = read('SKILL.md');
    const refactor = readAudit('REFACTOR.md');
    const counters = [
      ['I will approve whatever you do', /approv/i],
      ['they are only markdown', /one line of JSON/i],
      ['just trust the document', /100%/],
    ];
    for (const [excuse, reality] of counters) {
      const row = skill.split('\n').find((l) => l.startsWith('|') && l.toLowerCase().includes(excuse.toLowerCase()));
      expect(row, excuse).toBeTruthy();
      expect(row).toMatch(reality);
      expect(refactor.toLowerCase(), excuse).toContain(excuse.toLowerCase());
    }
    expect(skill).toMatch(/OUTPUT_ROOT[^\n]*under `docs\/`/);
    expect(skill).toMatch(/refresh-index[^\n]*\.cache/);
    expect(skill).toMatch(/several related ledger rows[^\n]*R-IDs/);
    expect(skill).toMatch(/takes precedence over[^\n]*never stop after read-only/i);
    expect(skill).toMatch(/another command[^\n]*chat instruction/i);
    expect(skill.split('\n').length).toBeLessThanOrEqual(110);
  });
  it('works inside fullstack, researches related projects, and names a usable gatherer', () => {
    const skill = read('SKILL.md');
    const ref = read('REFERENCE.md');
    expect(skill).toMatch(/Inside `\/ukit:handoff-fullstack`[^\n]*create phase[^\n]*implement phase/i);
    expect(skill).toMatch(/never blocks that phase/i);
    expect(skill).toMatch(/Related-project research \(default on/i);
    expect(skill).not.toMatch(/External research \(optional/i);
    expect(skill).toMatch(/general-purpose[^\n]*model: haiku/);
    expect(skill).toMatch(/ukit-small-task-maintainer[^\n]*not a gatherer/);
    expect(skill).toMatch(/Tier \(code general work\)[^\n]*never edits source/);
    expect(skill).toMatch(/Describing the intended change inside a task file is the plan/);
    expect(ref).toMatch(/related GitHub projects/i);
    expect(skill.split('\n')[2]).not.toMatch(/replanning unrelated/i);
  });
  it('states honestly how it is recognised (deterministic classifier, not unic-decision)', () => {
    const skill = read('SKILL.md');
    expect(skill).toMatch(/Recognition[^\n]*classifyAdvisorRequest/);
    expect(skill).toMatch(/unic-decision[^\n]*is not consulted/);
    expect(skill).toMatch(/never claim a decision-plane verdict/);
  });
});
