import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

const AGENT_NAMES = [
  'bug-debugger',
  'code-reviewer',
  'feature-implementer',
  'handoff-planner',
  'ukit-small-task-maintainer',
  'ukit-vision-analyst',
];

// Small local frontmatter parser — reuses the repo's only runtime dependency (yaml@^2.8.2)
// instead of adding a new YAML-frontmatter package.
function readFrontmatter(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    throw new Error(`no frontmatter block found in ${filePath}`);
  }
  const frontmatter = YAML.parse(match[1]) || {};
  const body = raw.slice(match[0].length);
  return { frontmatter, body, raw };
}

const claudeAgentsDir = abs('template_project/.claude/agents');
const ompAgentsDir = abs('template_project/.omp/agents');

describe('all six omp agents exist with required frontmatter', () => {
  it('template_project/.omp/agents/ contains exactly the 6 expected files', () => {
    const entries = fs.existsSync(ompAgentsDir)
      ? fs.readdirSync(ompAgentsDir).filter((f) => f.endsWith('.md')).sort()
      : [];
    expect(entries).toEqual(AGENT_NAMES.map((n) => `${n}.md`).sort());
  });

  it('each ported agent parses to frontmatter with a non-empty name and description', () => {
    for (const name of AGENT_NAMES) {
      const { frontmatter } = readFrontmatter(path.join(ompAgentsDir, `${name}.md`));
      expect(typeof frontmatter.name).toBe('string');
      expect(frontmatter.name.length).toBeGreaterThan(0);
      expect(typeof frontmatter.description).toBe('string');
      expect(frontmatter.description.length).toBeGreaterThan(0);
    }
  });

  it('the six omp name values deep-equal the six names read from template_project/.claude/agents/*.md', () => {
    const claudeNames = AGENT_NAMES.map(
      (name) => readFrontmatter(path.join(claudeAgentsDir, `${name}.md`)).frontmatter.name
    ).sort();
    const ompNames = AGENT_NAMES.map(
      (name) => readFrontmatter(path.join(ompAgentsDir, `${name}.md`)).frontmatter.name
    ).sort();
    expect(ompNames).toEqual(claudeNames);
  });
});

describe('tier mapping matches the Claude Code model', () => {
  const expectedTier = {
    'bug-debugger': '@default',
    'feature-implementer': '@default',
    'code-reviewer': '@slow',
    'handoff-planner': '@slow',
    'ukit-small-task-maintainer': '@smol',
    'ukit-vision-analyst': '@vision',
  };

  for (const [name, tier] of Object.entries(expectedTier)) {
    it(`${name} maps to model ${tier}`, () => {
      const { frontmatter } = readFrontmatter(path.join(ompAgentsDir, `${name}.md`));
      expect(frontmatter.model).toBe(tier);
    });
  }
});

describe('differential analysis covers every agent and every axis', () => {
  const analysisPath = abs('docs/research/2026-08-22_omp-agent-parity.md');

  it('the analysis file exists', () => {
    expect(fs.existsSync(analysisPath)).toBe(true);
  });

  it('mentions all 6 agent names and every required axis label', () => {
    const text = fs.readFileSync(analysisPath, 'utf8');
    for (const name of AGENT_NAMES) {
      expect(text.includes(name)).toBe(true);
    }
    for (const axis of ['tier', 'tools', 'read-only', 'blocking', 'dual mode', 'output contract']) {
      expect(text.includes(axis)).toBe(true);
    }
  });
});

describe('edge: aliasing / omitted-tool — write grants include ast_edit', () => {
  const writeAgents = [
    'bug-debugger',
    'feature-implementer',
    'handoff-planner',
    'ukit-small-task-maintainer',
  ];

  for (const name of writeAgents) {
    it(`${name} tools contain both edit and ast_edit`, () => {
      const { frontmatter } = readFrontmatter(path.join(ompAgentsDir, `${name}.md`));
      expect(frontmatter.tools).toContain('edit');
      expect(frontmatter.tools).toContain('ast_edit');
    });
  }
});

describe('edge: privilege escalation — read-only agents get no write tool at all', () => {
  const readOnlyAgents = ['code-reviewer', 'ukit-vision-analyst'];
  const writeTools = ['edit', 'write', 'ast_edit', 'apply_patch'];

  for (const name of readOnlyAgents) {
    it(`${name} tools have zero intersection with [edit, write, ast_edit, apply_patch]`, () => {
      const { frontmatter } = readFrontmatter(path.join(ompAgentsDir, `${name}.md`));
      const intersection = (frontmatter.tools || []).filter((t) => writeTools.includes(t));
      expect(intersection).toEqual([]);
    });
  }
});

describe('edge: capability-lane pinning — ukit-vision-analyst is never repointed at a cost tier', () => {
  const filePath = path.join(ompAgentsDir, 'ukit-vision-analyst.md');

  it('frontmatter model is exactly "@vision"', () => {
    const { frontmatter } = readFrontmatter(filePath);
    expect(frontmatter.model).toBe('@vision');
  });

  it('body does not reference any cost-tier role (old aliases or native roles)', () => {
    const { body } = readFrontmatter(filePath);
    for (const role of ['@code', '@smart', '@lite', '@smol', '@default', '@slow']) {
      expect(body.includes(role)).toBe(false);
    }
  });

  it('carries the Claude Code warning verbatim', () => {
    const { raw } = readFrontmatter(filePath);
    expect(raw.includes('real gateway model name, NOT an alias')).toBe(true);
    expect(raw.includes('do NOT "fix" this to sonnet/opus')).toBe(true);
  });
});

describe('edge: sidecar posture — only the small-task maintainer is non-blocking', () => {
  it('ukit-small-task-maintainer.md has blocking: false', () => {
    const { frontmatter } = readFrontmatter(path.join(ompAgentsDir, 'ukit-small-task-maintainer.md'));
    expect(frontmatter.blocking).toBe(false);
  });

  const others = AGENT_NAMES.filter((n) => n !== 'ukit-small-task-maintainer');
  for (const name of others) {
    it(`${name}.md does not contain the string "blocking: false"`, () => {
      const { raw } = readFrontmatter(path.join(ompAgentsDir, `${name}.md`));
      expect(raw.includes('blocking: false')).toBe(false);
    });
  }
});

describe('edge: body fidelity — dual-mode and verdict contracts survive the port', () => {
  for (const name of ['bug-debugger', 'feature-implementer']) {
    it(`${name} body contains both "Daily/ad-hoc" and "docs/AI_HANDOFF/"`, () => {
      const { body } = readFrontmatter(path.join(ompAgentsDir, `${name}.md`));
      expect(body.includes('Daily/ad-hoc')).toBe(true);
      expect(body.includes('docs/AI_HANDOFF/')).toBe(true);
    });
  }

  it('code-reviewer body keeps all four verdict strings and REVIEW_TARGET_TYPE', () => {
    const { body } = readFrontmatter(path.join(ompAgentsDir, 'code-reviewer.md'));
    for (const verdict of ['APPROVED', 'APPROVED-WITH-MINOR', 'CHANGES-REQUESTED', 'CRITICAL']) {
      expect(body.includes(verdict)).toBe(true);
    }
    expect(body.includes('REVIEW_TARGET_TYPE')).toBe(true);
  });
});

describe('edge: vendor-name substitution — no ported agent hardcodes a vendor model where a role alias belongs', () => {
  const vendorNames = ['sonnet', 'opus', 'haiku', 'claude-sonnet-5', 'claude-opus-5', 'claude-haiku-4-5'];

  it('every frontmatter model is a bare @role alias, never a vendor model name', () => {
    for (const name of AGENT_NAMES) {
      const { frontmatter } = readFrontmatter(path.join(ompAgentsDir, `${name}.md`));
      expect(frontmatter.model).toMatch(/^@(smol|default|slow|vision)$/);
      for (const vendor of vendorNames) {
        expect(frontmatter.model).not.toBe(vendor);
      }
    }
  });

  const configPath = abs('template_project/.omp/config.yml');
  const configExists = fs.existsSync(configPath);

  (configExists ? it : it.skip)(
    'resolving each model through modelRoles in template_project/.omp/config.yml yields a unic-* name for all six (skipped: template_project/.omp/config.yml does not exist yet — TASK-003 not run in this worktree)',
    () => {
      // Neutralize the {{compact.autoCompactWindow}} placeholder before parsing: raw, it parses
      // as a nested flow mapping whose inner map becomes a KEY, and the yaml lib warns
      // "Keys with collection values will be stringified" on every run. modelRoles is unaffected.
      const config = YAML.parse(fs.readFileSync(configPath, 'utf8').replace(/\{\{[^}]+\}\}/g, '0'));
      const modelRoles = config.modelRoles || {};
      const aliasKey = { '@smol': 'smol', '@default': 'default', '@slow': 'slow', '@vision': 'vision' };

      for (const name of AGENT_NAMES) {
        const { frontmatter } = readFrontmatter(path.join(ompAgentsDir, `${name}.md`));
        const key = aliasKey[frontmatter.model];
        const resolved = modelRoles[key];
        expect(resolved).toMatch(/^unic-/);
      }

      const { frontmatter } = readFrontmatter(path.join(ompAgentsDir, 'ukit-vision-analyst.md'));
      expect(modelRoles[aliasKey[frontmatter.model]]).toBe('unic-vision');
    }
  );
});
