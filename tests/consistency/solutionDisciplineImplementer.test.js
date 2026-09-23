import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

// Canonical ladder anchors pinned by PLAN.md §3 and shared with TASK-003/005.
const LADDER_ANCHORS = [
  'smallest solution that fully meets',
  'same semantics',
  'Never drop validation, security, accessibility',
  'No speculative abstraction',
];

// The daily-mode test rule that Ponytail must NOT be used to weaken (roadmap §3).
const DAILY_TEST_RULE = 'Tests only when touched code already has coverage';

const claudeTemplate = abs('template_project/.claude/agents/feature-implementer.md');
const claudeActive = abs('.claude/agents/feature-implementer.md');
const ompMirror = abs('template_project/.omp/agents/feature-implementer.md');

function read(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

// Body = everything after the closing frontmatter delimiter. Mirrors ompAgentParity's
// local frontmatter parser (reuses the repo's only runtime dep, yaml@^2.8.2).
function readFrontmatter(filePath) {
  const raw = read(filePath);
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) throw new Error(`no frontmatter block found in ${filePath}`);
  return { frontmatter: YAML.parse(match[1]) || {}, body: raw.slice(match[0].length), raw };
}

// Slice a `### N. Title` section out of the workflow body, up to the next `###`/`##`.
function section(body, heading) {
  const start = body.indexOf(heading);
  expect(start, `missing section: ${heading}`).toBeGreaterThanOrEqual(0);
  const rest = body.slice(start + heading.length);
  const next = rest.search(/\n#{2,3} /);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('test 1 — happy: ladder anchors land in the Claude template Plan/Implement steps', () => {
  const body = readFrontmatter(claudeTemplate).body;
  const plan = section(body, '### 2. Plan Approach');
  const implement = section(body, '### 4. Implement');
  const planAndImplement = `${plan}\n${implement}`;

  for (const anchor of LADDER_ANCHORS) {
    it(`Plan Approach + Implement contains "${anchor}"`, () => {
      expect(planAndImplement.includes(anchor)).toBe(true);
    });
  }

  it('the ladder bullet lives in Plan Approach', () => {
    expect(plan.includes('smallest solution that fully meets')).toBe(true);
    expect(plan.includes('same semantics')).toBe(true);
  });

  it('Implement gains the do-not-weaken guard line', () => {
    expect(implement.includes('smallest solution')).toBe(true);
    expect(implement.includes('guard')).toBe(true);
  });
});

describe('test 2 — happy (mirror integrity): active twin is byte-identical to the template', () => {
  it('template_project/.claude/agents/feature-implementer.md byte-equals .claude/agents/feature-implementer.md', () => {
    expect(fs.readFileSync(claudeActive).equals(fs.readFileSync(claudeTemplate))).toBe(true);
  });
});

describe('test 3 — edge (omp parity): omp copy keeps harness contracts AND gains the ladder', () => {
  const { frontmatter, body } = readFrontmatter(ompMirror);

  it('omp body contains all four ladder anchors', () => {
    for (const anchor of LADDER_ANCHORS) {
      expect(body.includes(anchor), `missing anchor: ${anchor}`).toBe(true);
    }
  });

  it('omp body keeps the dual-mode contracts', () => {
    expect(body.includes('Daily/ad-hoc')).toBe(true);
    expect(body.includes('docs/AI_HANDOFF/')).toBe(true);
  });

  it('omp frontmatter model is exactly "@default"', () => {
    expect(frontmatter.model).toBe('@default');
  });

  it('omp tools array is unchanged', () => {
    expect(frontmatter.tools).toEqual([
      'read',
      'edit',
      'write',
      'ast_edit',
      'grep',
      'glob',
      'bash',
    ]);
  });
});

describe('test 4 — edge (no test-policy weakening): daily-mode rule survives verbatim', () => {
  for (const [label, filePath] of [
    ['Claude template', claudeTemplate],
    ['omp mirror', ompMirror],
  ]) {
    it(`${label} still states "${DAILY_TEST_RULE}"`, () => {
      expect(readFrontmatter(filePath).body.includes(DAILY_TEST_RULE)).toBe(true);
    });
  }
});

describe('test 5 — edge (worker-standalone): omp body is self-contained, not pointer-only', () => {
  const { body } = readFrontmatter(ompMirror);

  for (const anchor of LADDER_ANCHORS) {
    it(`ladder anchor "${anchor}" appears in the omp BODY (frontmatter excluded)`, () => {
      expect(body.includes(anchor)).toBe(true);
    });
  }
});
