// 3.5.3 gap tests: the "[source changed since noted - verify]" marker through the
// real reinject-context hook and route-task, plus the co-change line through the
// real PostToolUse edit-hint runner in a temp git repo.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { captureAnchors } from '../../template_project/.claude/ukit/runtime/memory-validity.mjs';
import { STALE_MARKER } from '../../template_project/.claude/ukit/runtime/memory-recall.mjs';
import { runHook } from '../../template_project/.claude/hooks/edit-hint.mjs';

const TPL = path.join(process.cwd(), 'template_project', '.claude');
const REINJECT = path.join(TPL, 'hooks', 'reinject-context.sh');
const PROJECT_ID = 'prj_aaaaaaaaaaaaaaaa';
const FRESH = 'mem_111111111111';
const STALE = 'mem_222222222222';

let root;
let home;
let prevHome;
const abs = (rel) => path.join(root, rel);
const put = async (rel, text) => {
  await fs.mkdir(path.dirname(abs(rel)), { recursive: true });
  await fs.writeFile(abs(rel), text);
};
const record = (id, text) => ({
  id, type: 'project_rule', scope: 'repo', text, provenance: 'manual', source_fingerprint: null,
  confidence: 1, created_by: 'test', created_at: Date.now() - 1000, valid_until: null, status: 'active',
  project_id: PROJECT_ID, meta: {},
});
const docOf = (r) => ({ id: `record:${r.id}`, type: r.type, provenance: r.provenance, text: r.text });

async function seedProject() {
  const real = await fs.realpath(root);
  await fs.mkdir(path.join(home, '.ukit', 'storage', 'projects'), { recursive: true });
  await fs.writeFile(path.join(home, '.ukit', 'storage', 'projects', 'registry.json'), JSON.stringify({
    schemaVersion: 1,
    projects: { [PROJECT_ID]: { roots: [real], gitCommonDirs: [], aliases: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } },
    aliasIndex: {},
  }));
  await put('package.json', JSON.stringify({ name: 'demo-project' }));
  await put('.ukit/storage/config.json', JSON.stringify({ memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 400 } }));
  await put('src/fresh.js', 'fresh v1\n');
  await put('src/stale.js', 'stale v1\n');
  const recs = [
    record(FRESH, 'zebrafish cache rule: src/fresh.js owns the zebrafish cache'),
    record(STALE, 'zebrafish queue rule: src/stale.js owns the zebrafish queue'),
  ];
  await put('.ukit/storage/memory/v2/records.json', JSON.stringify({ schemaVersion: 2, records: recs }));
  await captureAnchors(root, recs.map(docOf));
  await put('src/stale.js', 'stale v2 - edited after the note\n');
  return recs;
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-marker-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-marker-home-'));
  prevHome = process.env.HOME;
  process.env.HOME = home;
});
afterEach(async () => {
  if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

const linesWith = (text, needle) => String(text).split('\n').filter((l) => l.includes(needle));

describe('stale marker through the real hook scripts', () => {
  it('route-task previous-context marks only the note whose file changed', async () => {
    await seedProject();
    const { routeTask } = await import(path.join(TPL, 'ukit', 'index', 'route-task.mjs'));
    const result = await routeTask(
      { rootDir: root, promptText: 'explain the zebrafish rule', adapter: 'claude', commandNamespace: '.claude' },
      { deadlineMs: 20_000 },
    );
    const line = result.previousContext?.line ?? '';
    expect(line).toContain('zebrafish cache rule');
    expect(line).toContain('zebrafish queue rule');
    expect(line.split(STALE_MARKER).length - 1).toBe(1);
    const segs = line.split(' | ');
    expect(segs.find((s) => s.includes('zebrafish queue rule'))).toContain(STALE_MARKER);
    expect(segs.find((s) => s.includes('zebrafish cache rule'))).not.toContain(STALE_MARKER);
  });

  it('reinject-context marks only the changed note, and kill switch removes it', async () => {
    await seedProject();
    await put('.claude/ukit/skill-router-state.json', JSON.stringify({
      ts: Date.now(),
      routingContext: { taskType: 'non-trivial', promptText: 'zebrafish rule', lastExplicitUserPromptText: 'zebrafish rule' },
      routeSummary: { line: 'task=non-trivial' },
    }));
    const run = (extra = {}) => execFileSync(REINJECT, [], {
      cwd: root, input: '', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: root, ...extra },
    });
    const out = run();
    expect(out).toContain('zebrafish queue rule');
    const segs = linesWith(out, 'Previous context').join(' ').split(' | ');
    expect(segs.find((s) => s.includes('zebrafish queue rule'))).toContain(STALE_MARKER);
    expect(segs.find((s) => s.includes('zebrafish cache rule'))).not.toContain(STALE_MARKER);
    expect(out.split(STALE_MARKER).length - 1).toBe(1);

    const off = run({ UKIT_MEMORY_VALIDITY: '0' });
    expect(off).toContain('zebrafish queue rule');
    expect(off).not.toContain(STALE_MARKER);
  });
});

describe('co-change line through the real edit-hint runner (temp git repo)', () => {
  const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' });
  const payload = (file) => ({
    hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: 's1', cwd: root,
    tool_input: { file_path: abs(file) }, tool_response: { success: true },
  });

  async function seedRepo(config) {
    git('init', '-q');
    for (let i = 0; i < 3; i += 1) {
      await put('src/core.js', `core ${i}\n`);
      await put('src/helper.js', `helper ${i}\n`);
      git('add', '.');
      expect(git('commit', '-q', '-m', `c${i}`).status).toBe(0);
    }
    await put('package.json', JSON.stringify({ name: 'demo-project' }));
    await put('.ukit/storage/config.json', JSON.stringify(config));
    await put('.claude/ukit/skill-router-state.json', JSON.stringify({ taskInstanceId: 't1' }));
    const files = ['src/core.js', 'src/helper.js', 'package.json'].map((p) => ({ path: p, size: 10 }));
    const { buildEditGraph, writeEditGraph } = await import(path.join(TPL, 'ukit', 'index', 'edit-graph.mjs'));
    await writeEditGraph(root, await buildEditGraph({ rootDir: root, files }));
  }

  it('prints "often changed together:" only when memory.editHints.coChange is true', async () => {
    await seedRepo({ memory: { editHints: { coChange: true } } });
    const on = await runHook({ payload: payload('src/core.js'), projectRoot: root, env: {} });
    const ctx = JSON.parse(on.stdout).hookSpecificOutput.additionalContext;
    expect(ctx.split('\n').filter((l) => l.startsWith('often changed together:'))).toEqual(['often changed together: src/helper.js']);
  });

  it('prints no co-change line with the default config', async () => {
    await seedRepo({});
    const off = await runHook({ payload: payload('src/core.js'), projectRoot: root, env: {} });
    expect(`${off.stdout}`).not.toContain('often changed together');
  });
});
