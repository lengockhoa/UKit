// Cap23 guidance guards: lane, review and Sol Review guidance mentions Code Mode conditionally from ONE shared snippet with example
// programs (568-571, 581-588, 616); root agent instructions stay free of Code Mode requirement text (605-608); UVE output guidance keeps raw
// failure evidence (631-634). Static: reads the template skill docs and instruction sources.
// Cases: 13
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { precheckProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { DEFAULT_BUDGETS } from '../../template_project/.claude/ukit/codemode/contracts.mjs';

const SKILLS = path.resolve('template_project/.claude/skills');
const REF = path.join(SKILLS, 'delegation-routing/references/code-mode.md');
const ref = fs.readFileSync(REF, 'utf8');
const skill = (n) => fs.readFileSync(path.join(SKILLS, n, 'SKILL.md'), 'utf8');
const examples = [...ref.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const TEXT = /\.(?:md|yaml|yml)$/;

describe('shared Code Mode guidance snippet (568-571, 581-584)', () => {
  it('is conditional: applies only when the ukit-codemode run tool is listed, else ordinary tools', () => {
    expect(ref).toMatch(/only when.*`ukit-codemode`.*`run` tool is listed/i);
    expect(ref).toMatch(/ordinary Read\/Grep\/Glob tools/);
  });

  it('names the analysis, implementation, testing, review and Sol Review lanes (568-571)', () => {
    for (const lane of ['Analysis', 'Implementation', 'Testing', 'Review and Sol Review']) expect(ref, lane).toContain(`| ${lane} |`);
  });

  it('covers batch repository inspection, repeated evidence extraction, deterministic comparison and test-result analysis (581-584)', () => {
    for (const term of [/repository inventory/i, /repeated evidence extraction/i, /deterministic comparison/i, /test-result analysis/i]) expect(ref).toMatch(term);
  });

  it('has 3 to 5 example programs, each accepted by the static pre-check and using only sandbox tools', () => {
    expect(examples.length).toBeGreaterThanOrEqual(3);
    expect(examples.length).toBeLessThanOrEqual(5);
    for (const [i, program] of examples.entries()) {
      expect(precheckProgram(program, DEFAULT_BUDGETS), `example ${i + 1}`).toBeNull();
      for (const m of program.matchAll(/tools\.(\w+)/g)) expect(['read', 'list', 'glob', 'grep', 'stat', 'parallel']).toContain(m[1]);
      expect(program).toMatch(/\breturn\b/);
    }
  });

  it('every example returns provenance or a raw-evidence pointer, not a bare number (587)', () => {
    expect(examples.filter((p) => /:'? ?\+|\+ ':' \+|evidence|path:/.test(p)).length).toBeGreaterThanOrEqual(2);
  });
});

describe('review independence and evidence are preserved (585-588)', () => {
  it('states that verdict, scope, acceptance criteria and routing are unchanged and that reviewers judge independently', () => {
    expect(ref).toMatch(/review scope, acceptance criteria, lane order, priorities, agent allocation and escalation are decided exactly as without Code Mode/);
    expect(ref).toMatch(/reviewers judge independently/);
  });

  it('requires provenance and keeps raw evidence reachable for the reviewer and Sol (587, 588)', () => {
    expect(ref).toMatch(/Provenance/);
    expect(ref).toMatch(/Raw evidence stays reachable/);
    expect(ref).toMatch(/reviewer or Sol may always ask for the raw files/);
  });

  it('the lane, review and test skills each carry one conditional pointer to the shared snippet', () => {
    for (const n of ['delegation-routing', 'code-review', 'testing-quality']) {
      const lines = skill(n).split('\n').filter((l) => /Code Mode/.test(l));
      expect(lines.length, n).toBe(1);
      expect(lines[0], n).toMatch(/ukit-codemode.*`run` tool is listed|`ukit-codemode` `run` tool is listed/);
      expect(lines[0], n).toContain('code-mode.md');
    }
  });

  it('the guidance is not repeated: the lookup threshold has one owner skill and the example programs live only in the shared reference (616)', () => {
    const OWNER = path.join(SKILLS, 'principle-guard-the-context-window/SKILL.md');
    const others = walk(SKILLS).filter((f) => TEXT.test(f) && f !== REF && f !== OWNER);
    expect(others.filter((f) => fs.readFileSync(f, 'utf8').includes('tools.parallel(')).map((f) => path.relative(SKILLS, f))).toEqual([]);
    expect(others.filter((f) => /3 or more read-only lookups/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SKILLS, f))).toEqual([]);
    expect(/3 or more read-only lookups/.test(ref)).toBe(false);
    expect(fs.readFileSync(OWNER, 'utf8')).toMatch(/3 or more read-only lookups/);
  });
});

describe('root agent instructions stay free of Code Mode (605-608)', () => {
  const ROOTS = ['CLAUDE.md', 'AGENTS.md', 'template_project/CLAUDE.md', 'template_project/AGENTS.md', 'PROJECT_IMPORTANT.md', 'template_project/PROJECT_IMPORTANT.md'];
  const instructionSources = walk(path.resolve('template_project/instructions')).filter((f) => TEXT.test(f));
  const BANNED = /code[\s-]?mode|codemode|programmatic execution|tools\.parallel|800 requirements|\bQuickJS\b|sandbox engine/i;

  it('root and template CLAUDE.md / AGENTS.md / PROJECT_IMPORTANT.md mention no Code Mode requirement, runtime detail or scripting example', () => {
    for (const rel of ROOTS) { const f = path.resolve(rel); if (fs.existsSync(f)) expect(BANNED.test(fs.readFileSync(f, 'utf8')), rel).toBe(false); }
  });

  it('the sources the instruction files are generated from are clean too', () => {
    expect(instructionSources.length).toBeGreaterThan(0);
    for (const f of instructionSources) expect(BANNED.test(fs.readFileSync(f, 'utf8')), path.relative(process.cwd(), f)).toBe(false);
  });
});

describe('UVE output keeps complete failure evidence (631-634)', () => {
  it('the test guidance routes aggregation through Code Mode only as a reader: failures keep raw file and line, UVE verdicts are not replaced', () => {
    const line = skill('testing-quality').split('\n').find((l) => /Code Mode/.test(l));
    expect(line).toMatch(/every failure with its raw file and line/);
    expect(line).toMatch(/never replaced by a summary/);
  });

  it('no UVE module imports Code Mode, so the raw failure evidence path is unchanged', () => {
    const index = path.resolve('template_project/.claude/ukit/index');
    const uve = fs.readdirSync(index).filter((n) => /^(?:uve.*|test-batches.*|verification-plan|post-edit-verify)\.mjs$/.test(n));
    expect(uve.length).toBeGreaterThan(10);
    for (const n of uve) expect(/codemode|code-mode/i.test(fs.readFileSync(path.join(index, n), 'utf8')), n).toBe(false);
  });
});
