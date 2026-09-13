import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

// Canonical solution-discipline anchors pinned by PLAN.md §3 / roadmap §5.1. TASK-004 and
// TASK-005 share the same vocabulary; do not paraphrase these substrings.
const RUBRIC_ANCHORS = [
  'same semantics',
  'standard library',
  'validation, security, accessibility',
  'root cause',
  'speculative',
];

// The no-brevity rule is the whole point of the rubric: a shorter diff is not a quality win.
const NO_BREVITY_RULE = 'Never grade brevity or line count as a quality win';

// Sidecar diff mode is advisory by contract; it must stay non-blocking (roadmap §5.2).
const SIDECAR_OUTCOME = 'STATUS: clean | issues-found';
const SIDECAR_POSTURE = ['advisory', 'non-blocking'];

const VERDICTS = ['APPROVED', 'APPROVED-WITH-MINOR', 'CHANGES-REQUESTED', 'CRITICAL'];

const claudeTemplate = abs('templates/.claude/agents/code-reviewer.md');
const claudeActive = abs('.claude/agents/code-reviewer.md');
const ompMirror = abs('templates/.omp/agents/code-reviewer.md');

function read(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

// Body = everything after the closing frontmatter delimiter. Mirrors ompAgentParity's local
// frontmatter parser (reuses the repo's only runtime dep, yaml@^2.8.2).
function readFrontmatter(filePath) {
  const raw = read(filePath);
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) throw new Error(`no frontmatter block found in ${filePath}`);
  return { frontmatter: YAML.parse(match[1]) || {}, body: raw.slice(match[0].length), raw };
}

describe('test 1 — happy: all 5 solution-discipline questions land in the Claude template', () => {
  const { body } = readFrontmatter(claudeTemplate);

  it('Review order gains a "Solution fit" step', () => {
    expect(body).toContain('Solution fit');
  });

  for (const anchor of RUBRIC_ANCHORS) {
    it(`reviewer body contains the rubric anchor "${anchor}"`, () => {
      expect(body.includes(anchor), `missing anchor: ${anchor}`).toBe(true);
    });
  }

  it('names the duplicate-helper question', () => {
    expect(/duplicat/i.test(body)).toBe(true);
  });

  it('requires findings to cite a construct, not prose length', () => {
    expect(body).toMatch(/cite (?:the )?(?:construct|symbol|`?file:line`?)/i);
  });
});

describe('test 2 — happy (mirror integrity): active twin is byte-identical to the template', () => {
  it('templates/.claude/agents/code-reviewer.md byte-equals .claude/agents/code-reviewer.md', () => {
    expect(fs.readFileSync(claudeActive).equals(fs.readFileSync(claudeTemplate))).toBe(true);
  });
});

describe('test 3 — edge (omp fidelity): omp copy gains the rubric and keeps every contract', () => {
  const { frontmatter, body } = readFrontmatter(ompMirror);

  it('omp body contains all 5 rubric anchors', () => {
    for (const anchor of RUBRIC_ANCHORS) {
      expect(body.includes(anchor), `missing anchor: ${anchor}`).toBe(true);
    }
  });

  it('omp body keeps all four verdict strings', () => {
    for (const verdict of VERDICTS) {
      expect(body.includes(verdict), `missing verdict: ${verdict}`).toBe(true);
    }
  });

  it('omp body keeps REVIEW_TARGET_TYPE', () => {
    expect(body.includes('REVIEW_TARGET_TYPE')).toBe(true);
  });

  it('omp body keeps the no-brevity rule', () => {
    expect(body.includes(NO_BREVITY_RULE)).toBe(true);
  });

  it('omp frontmatter tools is unchanged (read-only)', () => {
    expect(frontmatter.tools).toEqual(['read', 'grep', 'glob', 'bash']);
  });

  it('omp frontmatter model is unchanged', () => {
    expect(frontmatter.model).toBe('@smart');
  });
});

describe('test 4 — edge (no LOC grading): brevity is never a quality win and the sidecar stays advisory', () => {
  for (const [label, filePath] of [
    ['Claude template', claudeTemplate],
    ['omp mirror', ompMirror],
  ]) {
    const { body } = readFrontmatter(filePath);

    it(`${label} states "${NO_BREVITY_RULE}"`, () => {
      expect(body.includes(NO_BREVITY_RULE)).toBe(true);
    });

    it(`${label} keeps the sidecar outcome contract`, () => {
      expect(body.includes(SIDECAR_OUTCOME)).toBe(true);
    });

    it(`${label} keeps the sidecar advisory/non-blocking posture`, () => {
      for (const word of SIDECAR_POSTURE) {
        expect(body.includes(word), `missing posture word: ${word}`).toBe(true);
      }
      expect(body).toMatch(/never edits anything/);
    });
  }
});

describe('test 5 — regression: severity ladder and model isolation survive', () => {
  const { body } = readFrontmatter(claudeTemplate);

  it('keeps the model-isolation requirement', () => {
    expect(body.includes('differ from the executor')).toBe(true);
  });

  it('keeps the 4-step severity ladder wording', () => {
    for (const label of ['CRITICAL', 'CHANGES-REQUESTED', 'APPROVED-WITH-MINOR', 'APPROVED']) {
      expect(body.includes(`- **${label}** —`), `missing ladder step: ${label}`).toBe(true);
    }
  });

  it('keeps the same-model refusal rule', () => {
    expect(body).toMatch(/reviewer model must differ from executor/);
  });
});
