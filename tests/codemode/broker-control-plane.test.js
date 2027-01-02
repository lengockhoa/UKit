// Control-plane paths are read-only to nested writes (one case per path family); ordinary paths stay writable.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBroker, isControlPlanePath } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { cleanTemp, call, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const PROTECTED = [
  '.claude/settings.json', '.claude/settings.local.json', '.claude/hooks/pre.sh', '.claude/ukit/runtime/x.mjs', '.claude/ukit/codemode/broker.mjs',
  '.claude/agents/reviewer.md', '.claude/skills/x/SKILL.md', '.claude/commands/go.md', '.mcp.json', '.codex/config.toml', '.codex/rules/default.rules',
  '.omp/agents/a.md', '.omp/settings.json', 'CLAUDE.md', 'AGENTS.md', 'claude.md', 'Agents.MD', '.git/config', '.git/hooks/pre-commit', '.github/workflows/ci.yml',
  '.ukit/storage/config.json',
  'PROJECT_IMPORTANT.md', 'project_important.md', 'CLAUDE.local.md', 'claude.local.md', '.claude/CLAUDE.md', '.claude/rules/style.md', '.claude/rules/sub/deep.md', '.claude/rules', 'AGENTS.override.md', 'src/CLAUDE.md', 'pkg/AGENTS.md', 'docs/CLAUDE.local.md',
];
const ALLOWED = ['src/a.txt', 'docs/CLAUDE.md.bak', 'notes/AGENTS.md.txt', 'notes/PROJECT_IMPORTANT.md', '.claude/rulesets.md', '.github/CODEOWNERS', '.claude/notes.txt', 'gitignore.txt', 'CLAUDE.md.txt'];

describe('control-plane path matcher', () => {
  it.each(PROTECTED)('%s is protected', (f) => { expect(isControlPlanePath(f)).toBe(true); });
  it.each(ALLOWED)('%s is not protected', (f) => { expect(isControlPlanePath(f)).toBe(false); });
  it('matches case-insensitively and with Windows separators', () => {
    for (const f of ['.CLAUDE\\Settings.json', '.Claude\\UKit\\x.mjs', '.GIT\\config', '.Github\\Workflows\\ci.yml', '.MCP.JSON', '.\\CLAUDE.md', '.Codex\\config.toml']) expect(isControlPlanePath(f), f).toBe(true);
  });
});

describe('broker refuses nested writes to control-plane paths', () => {
  const mk = (p) => createBroker({ projectRoot: p.root, session: { sessionId: 's1' }, env: p.env, config: { writes: true } });
  it.each(['.claude/ukit/x.mjs', '.claude/agents/a.md', '.mcp.json', '.codex/config.toml', '.omp/x.json', 'CLAUDE.md', 'PROJECT_IMPORTANT.md', 'CLAUDE.local.md', '.claude/rules/r.md', 'AGENTS.override.md', 'agents.md', '.github/workflows/ci.yml', '.git/config'])('denies a write to %s', async (f) => {
    const p = mkProject({ '.keep': '' });
    const r = (await mk(p).dispatch([call('writeFile', { path: f, content: 'x' })]))[0];
    expect(r.ok).toBe(false);
    expect(r.error.category).toBe('permission-denied');
    expect(fs.existsSync(path.join(p.root, f))).toBe(false);
  });
  it('still writes an ordinary file and still reads a control-plane file', async () => {
    const p = mkProject({ 'CLAUDE.md': 'rules' });
    const b = mk(p);
    expect((await b.dispatch([call('writeFile', { path: 'src.txt', content: 'x' })]))[0].ok).toBe(true);
    expect((await b.dispatch([call('read', { path: 'CLAUDE.md' })]))[0].ok).toBe(true);
  });
});
