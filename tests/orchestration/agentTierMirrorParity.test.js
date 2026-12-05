// Round 4: the three-tier binding lives in agent frontmatter on two engines. Claude Code binds a model
// alias + `effort`; OMP binds a model role + `thinking-level`. The two must describe the same tier/effort for
// every agent (so neither engine silently drifts), in the shipped template and in the dogfood .omp copy.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), '..', '..');
const TIER_BY_CLAUDE_MODEL = { haiku: 'lite', sonnet: 'code', opus: 'smart' };
const TIER_BY_OMP_ROLE = { '@smol': 'lite', '@default': 'code', '@slow': 'smart' };
// Capability lanes are not cost tiers (documented in the agents themselves).
const CAPABILITY_LANES = new Set(['ukit-vision-analyst']);

function frontmatter(file) {
  const text = fs.readFileSync(file, 'utf8');
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const field = (key) => block.match(new RegExp(`^${key}:\\s*("?)([^"#\\n]*?)\\1\\s*(?:#.*)?$`, 'm'))?.[2]?.trim() ?? null;
  return { name: field('name'), model: field('model'), effort: field('effort'), thinking: field('thinking-level') };
}
const agents = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.md')).sort()
  .map((f) => ({ file: f, ...frontmatter(path.join(ROOT, dir, f)) }));

const claude = agents('template_project/.claude/agents');

describe('agent tier/effort bindings agree across Claude Code and OMP', () => {
  it('every Claude agent has an OMP counterpart (template and dogfood)', () => {
    const names = claude.map((a) => a.file);
    expect(agents('template_project/.omp/agents').map((a) => a.file)).toEqual(names);
    expect(agents('.omp/agents').map((a) => a.file)).toEqual(names);
  });

  for (const dir of ['template_project/.omp/agents', '.omp/agents']) {
    it(`${dir}: same tier and same effort as the Claude agent`, () => {
      const omp = agents(dir);
      for (const c of claude) {
        const o = omp.find((a) => a.file === c.file);
        if (CAPABILITY_LANES.has(c.name)) {
          expect(c.model, c.name).toBe('unic-vision');
          expect(o.model, c.name).toBe('@vision');
          continue;
        }
        expect(TIER_BY_CLAUDE_MODEL[c.model], `${c.name} claude model ${c.model}`).toBeDefined();
        expect(TIER_BY_OMP_ROLE[o.model], `${c.name} omp role ${o.model}`).toBe(TIER_BY_CLAUDE_MODEL[c.model]);
        expect(o.thinking, c.name).toBe(c.effort);
      }
    });
  }

  it('every orchestration lane defaults to Medium (support tier Low); High is a dispatch-time override only', () => {
    const byName = Object.fromEntries(claude.map((a) => [a.name, a]));
    expect([byName['feature-implementer'].model, byName['feature-implementer'].effort]).toEqual(['sonnet', 'medium']);
    expect([byName['bug-debugger'].model, byName['bug-debugger'].effort]).toEqual(['sonnet', 'medium']);
    expect([byName['code-reviewer'].model, byName['code-reviewer'].effort]).toEqual(['opus', 'medium']);
    expect([byName['handoff-planner'].model, byName['handoff-planner'].effort]).toEqual(['opus', 'medium']);
    expect([byName['ukit-small-task-maintainer'].model, byName['ukit-small-task-maintainer'].effort]).toEqual(['haiku', 'low']);
    expect([byName['ukit-deep-reasoner'].model, byName['ukit-deep-reasoner'].effort]).toEqual(['opus', 'medium']);
    // No agent ships High as a static default: High needs complexity/failure evidence and is requested
    // per dispatch (Agent tool `effort` / OMP task effort), never baked into the role.
    expect(claude.filter((a) => a.effort === 'high')).toEqual([]);
  });
});
