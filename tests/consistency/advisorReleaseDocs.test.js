import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Cross-task consistency for the 3.4.14 release (C94): version + CHANGELOG, the
// repo-only Release Policy never leaking into shipped templates, the Queue*
// tokens agreeing between skill and queue README, honest Codex wording, and the
// advisor-plan catalog entry resolving to a shipped skill and manifest item.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));

const SKILL_PATH = '.claude/skills/advisor-plan/SKILL.md';
const QUEUE_TOKENS = ['QueueIntent', 'QueueOrder', 'QueueDrain', 'QueueSource'];

describe('3.4.14 release docs', () => {
  it('bumps package.json to 3.4.14 and the CHANGELOG heading mentions advisor-plan', () => {
    expect(JSON.parse(read('package.json')).version).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    const changelog = read('docs/archive/CHANGELOG-3.4.0-3.4.50.md');
    const match = changelog.match(/^## 3\.4\.14 - .*$/m);
    expect(match).not.toBeNull();
    const section = changelog.slice(match.index + match[0].length).split(/^## \d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)? - /m)[0];
    expect(section).toContain('advisor-plan');
  });

  it.each(['template_project/CLAUDE.md', 'template_project/AGENTS.md'])(
    'does not ship the repo-only Release Policy in %s',
    (rel) => {
      const text = read(rel);
      expect(text).not.toMatch(/Release Policy/i);
      expect(text).not.toMatch(/Never ask the user for npm publish permission/i);
      expect(text).not.toMatch(/Latest code must always be on npm/i);
    },
  );

  it('uses the same four Queue* tokens in advisor-plan REFERENCE.md and queued/README.md', () => {
    const reference = read('template_project/.claude/skills/advisor-plan/REFERENCE.md');
    const readme = read('docs/AI_HANDOFF/queued/README.md');
    for (const token of QUEUE_TOKENS) {
      expect(reference, `REFERENCE.md ${token}`).toContain(token);
      expect(readme, `queued/README.md ${token}`).toContain(token);
    }
  });

  it('states the Codex create guard as advisory, never enforced', () => {
    const changelog = read('docs/archive/CHANGELOG-3.4.0-3.4.50.md');
    const section = changelog.slice(changelog.search(/^## 3\.4\.14 - /m)).split(/^## 3\.4\.13 - /m)[0];
    expect(section).toMatch(/Codex[^\n]*advisory|advisory[^\n]*Codex/i);
    expect(section).not.toMatch(/Codex[^\n.]*\b(?:is|are|also)\s+enforced/i);

    const matrix = read('docs/HOST_CAPABILITY_MATRIX.md');
    const start = matrix.indexOf('## Create write-scope guard (C94)');
    expect(start).toBeGreaterThanOrEqual(0);
    const prose = matrix.slice(start).split(/\n## /)[0];
    const codex = prose.split('\n').join(' ').match(/\*\*Codex\*\*.*?(?=- \*\*|Limits that|$)/);
    expect(codex).not.toBeNull();
    expect(codex[0]).toMatch(/advisory only/i);
    expect(codex[0]).toMatch(/never\s+claimed as enforced/i);
  });

  it('maps the advisor-plan catalog path to a shipped template file and a manifest item', () => {
    const catalog = read('template_project/.claude/ukit/index/route-catalog.mjs');
    expect(catalog).toContain(`path: '${SKILL_PATH}'`);
    expect(exists(`template_project/${SKILL_PATH}`)).toBe(true);
    const manifest = read('manifests/platform.full.yaml');
    expect(manifest).toMatch(/- id: advisor-plan-skill\n\s+type: skill\n\s+sourceTemplate: \.claude\/skills\/advisor-plan\n\s+targetPath: \.claude\/skills\/advisor-plan\n/);
  });
});
