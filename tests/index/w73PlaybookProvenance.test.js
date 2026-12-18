// Wave 7 (N=3): V5-06 inventory of playbook sources, destinations and entry points through the registry that backs the
// Claude Code / omp router and the Codex route-task entry. Temp dirs only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadRegistry } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import * as pkg from '../../src/index/playbookRegistry.js';

const root = path.resolve(import.meta.dirname, '../..');
const BUILTIN = path.join(root, 'template_user/playbooks');
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w73-prov-')); dirs.push(d); return d; };
const put = (dir, name, text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
const doc = (id) => `---\nid: ${id}\nlanes: [find-cause]\n---\nsteps for ${id}\n`;

describe('registry inventory of playbook sources and entry points', () => {
  // V5-06 #42
  it('every record names its source tier and the actual file it was read from', async () => {
    const proj = tmp(); const home = tmp();
    put(path.join(proj, '.ukit/playbooks'), 'team.md', doc('team'));
    put(path.join(home, '.ukit/playbooks'), 'mine.md', doc('mine'));
    const recs = await loadRegistry({ projectRoot: proj, homeDir: home, builtinDir: BUILTIN });
    const by = Object.fromEntries(recs.map((r) => [r.playbookId, r]));
    expect(by.team).toMatchObject({ source: 'project', file: path.join(proj, '.ukit/playbooks/team.md') });
    expect(by.mine).toMatchObject({ source: 'user', file: path.join(home, '.ukit/playbooks/mine.md') });
    expect(by['bug-fix']).toMatchObject({ source: 'builtin', file: path.join(BUILTIN, 'bug-fix.md') });
  });

  // V5-06 #43
  it('a user-owned override of a managed playbook is identified as user while the other managed ones stay builtin', async () => {
    const home = tmp();
    put(path.join(home, '.ukit/playbooks'), 'bug-fix.md', doc('bug-fix'));
    const recs = await loadRegistry({ projectRoot: null, homeDir: home, builtinDir: BUILTIN });
    expect(recs.find((r) => r.playbookId === 'bug-fix').source).toBe('user');
    expect(recs.find((r) => r.playbookId === 'refactor').source).toBe('builtin');
    expect(recs.filter((r) => r.playbookId === 'bug-fix')).toHaveLength(1);
  });

  // V5-06 #43
  it('a repository-local playbook is identified as project, and a project that has none yields no project record', async () => {
    const proj = tmp(); const empty = tmp();
    put(path.join(proj, '.ukit/playbooks'), 'local.md', doc('local'));
    expect((await loadRegistry({ projectRoot: proj, homeDir: null, builtinDir: BUILTIN })).filter((r) => r.source === 'project').map((r) => r.playbookId)).toEqual(['local']);
    expect((await loadRegistry({ projectRoot: empty, homeDir: null, builtinDir: BUILTIN })).some((r) => r.source === 'project')).toBe(false);
  });

  // V5-06 #42
  it('a malformed playbook stays in the inventory flagged invalid with its file and reason instead of vanishing', async () => {
    const proj = tmp();
    put(path.join(proj, '.ukit/playbooks'), 'broken.md', 'no frontmatter at all\n');
    const rec = (await loadRegistry({ projectRoot: proj, homeDir: null, builtinDir: BUILTIN })).find((r) => r.file.endsWith('broken.md'));
    expect(rec).toMatchObject({ playbookId: null, frontmatterValid: false, source: 'project', reason: 'malformed-frontmatter' });
  });

  // V5-06 #42
  it('the installed mirror and the package twin inventory the same records for the same tiers', async () => {
    const proj = tmp(); const home = tmp();
    put(path.join(proj, '.ukit/playbooks'), 'team.md', doc('team'));
    put(path.join(home, '.ukit/playbooks'), 'bug-fix.md', doc('bug-fix'));
    const args = { projectRoot: proj, homeDir: home, builtinDir: BUILTIN };
    const a = await loadRegistry(args);
    const b = await pkg.loadRegistry(args);
    expect(b.map((r) => [r.playbookId, r.source, r.file])).toEqual(a.map((r) => [r.playbookId, r.source, r.file]));
    expect(a.length).toBeGreaterThan(5);
  });

  // V5-06 #42
  it('files that are not markdown playbooks are not inventoried', async () => {
    const proj = tmp();
    put(path.join(proj, '.ukit/playbooks'), 'notes.txt', doc('notes'));
    put(path.join(proj, '.ukit/playbooks'), 'real.md', doc('real'));
    const ids = (await loadRegistry({ projectRoot: proj, homeDir: null, builtinDir: BUILTIN })).filter((r) => r.source === 'project').map((r) => r.playbookId);
    expect(ids).toEqual(['real']);
  });
});
