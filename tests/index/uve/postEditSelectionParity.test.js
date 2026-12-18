import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { selectTestsForEdit } from '../../../template_project/.claude/ukit/index/post-edit-verify.mjs';
import { selectTestsViaUve, deriveVerificationPlan } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';
import { makeProject, BASIC } from '../../helpers/uveFixture.mjs';

const projects = [];
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_POST_EDIT_SELECTION_MS };
beforeEach(() => { process.env.UKIT_NATIVE = '0'; });
afterEach(() => {
  while (projects.length) projects.pop().cleanup();
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_POST_EDIT_SELECTION_MS', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

function writeIndex(p) {
  const idx = p.index();
  const dir = path.join(p.root, '.cache', 'index');
  fs.mkdirSync(dir, { recursive: true });
  const at = idx.meta.generatedAt;
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(idx.meta));
  fs.writeFileSync(path.join(dir, 'imports.json'), JSON.stringify({ generatedAt: at, schemaVersion: 1, items: idx.imports }));
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ items: idx.files }));
  fs.writeFileSync(path.join(dir, 'tests-map.json'), JSON.stringify({ items: [] }));
}
const proj = (withIndex = true) => {
  const p = makeProject({ ...BASIC, 'package.json': JSON.stringify({ name: 'x', scripts: { test: 'vitest run' } }) });
  projects.push(p);
  if (withIndex) writeIndex(p);
  return p;
};

describe('post-edit-verify test selection is the verification-plan selection', () => {
  it.each(['src/leaf.js', 'src/mid.js', 'src/other.js'])('same selected set for an edit of %s', async (file) => {
    const p = proj();
    const post = await selectTestsForEdit(p.root, file);
    const direct = await selectTestsViaUve({ rootDir: p.root, changed: [file] });
    expect(post.ok).toBe(true);
    expect(post.tests).toEqual(direct.tests);
    expect(post.authority).toBe(direct.authority);
    const plan = await deriveVerificationPlan({ rootDir: p.root, targetFile: file, taskType: 'simple', contextResult: { primaryTargets: [file], relatedTests: [] } });
    expect(plan.reasons).toContain(`uve:${post.authority}`);
    for (const t of post.tests.slice(0, 2)) expect(plan.commands.concat(plan.fallbackCommands).join(' ')).toContain(t);
  });

  it('no index: degrades with a reason, no throw', async () => {
    const p = proj(false);
    const post = await selectTestsForEdit(p.root, 'src/leaf.js');
    expect(post).toMatchObject({ ok: false, tests: [], authority: 'conservative-fallback', reason: 'index-unavailable' });
  });
});

describe('post-edit-verify selection budget', () => {
  const vpPath = fileURLToPath(new URL('../../../template_project/.claude/ukit/index/verification-plan.mjs', import.meta.url));
  afterEach(() => { vi.doUnmock(vpPath); vi.resetModules(); });

  it('selection slower than UKIT_POST_EDIT_SELECTION_MS degrades to conservative-fallback with selection-timeout-<ms>', async () => {
    let seenTimeout = null;
    vi.resetModules();
    // Selection that never settles: only the budget timer can end the race.
    vi.doMock(vpPath, () => ({ selectTestsViaUve: ({ timeoutMs }) => { seenTimeout = timeoutMs; return new Promise(() => {}); } }));
    const { selectTestsForEdit: fresh } = await import('../../../template_project/.claude/ukit/index/post-edit-verify.mjs');
    process.env.UKIT_POST_EDIT_SELECTION_MS = '300';
    const t0 = Date.now();
    const post = await fresh('/nonexistent-root', 'src/leaf.js');
    const ms = Date.now() - t0;
    expect(post).toEqual({ ok: false, tests: [], authority: 'conservative-fallback', reason: 'selection-timeout-300ms' });
    expect(seenTimeout).toBe(250); // inner native deadline = max(250, budget - 500)
    expect(ms).toBeGreaterThanOrEqual(250);
    expect(ms).toBeLessThan(2500); // the 300 ms budget, not the 2500 ms default
  });
});
