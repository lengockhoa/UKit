// uiux auto-activation: route-catalog routing (prompt + file evidence, EN/VI, backend-only silence)
// and the post-edit safety net in edit-hint.mjs (Claude JSON + omp plain text; once per task).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ROUTE_CATALOG } from '../../src/index/routeCatalog.js';
import { ROUTE_CATALOG as MIRROR } from '../../template_project/.claude/ukit/index/route-catalog.mjs';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';
import { runHook } from '../../template_project/.claude/hooks/edit-hint.mjs';

const entry = ROUTE_CATALOG.find((e) => e.id === 'uiux');
const fires = (type, text) => entry.signals.filter((s) => s.type === type).some((s) => { s.regex.lastIndex = 0; return s.regex.test(text); });

describe('uiux route-catalog entry', () => {
  it('replaces frontend-design and is mirrored', () => {
    expect(ROUTE_CATALOG.some((e) => e.id === 'frontend-design')).toBe(false);
    expect(MIRROR.find((e) => e.id === 'uiux')?.path).toBe('.claude/skills/uiux/SKILL.md');
  });

  it.each([
    'add a settings page for notification preferences',
    'build a dashboard for orders',
    'users cant find the export button on mobile',
    'add an approval step to the agent run view',
    'make it look professional',
    'improve keyboard navigation in the data table',
    'lam dep giao dien trang cai dat',
    'Add a filter toolbar to the existing customers table',
    'Improve the current design without changing business functionality',
    'Consolidate duplicated CSS and components',
    'Add a reusable avatar component',
    'Improve the AI assistant workspace: streaming responses, stop/retry, citations to the document, and clear tool-activity states.',
    'Add a stop button to the chat panel',
    'Show tool-activity states in the conversation view',
    'Add stop/retry to the assistant workspace',
  ])('prompt fires: %s', (p) => expect(fires('prompt', p)).toBe(true));

  it.each([
    'add a migration for orders table',
    'fix the cron retry in worker.ts',
    'create materialized view for sales',
    'add ts interface for the api response',
    'send push notification from backend',
    'add rate limit to endpoint',
    'design the database schema for invoices',
    'Add a --json flag to the export CLI command',
    'Add a database migration for the invoices table',
    'add streaming to the OpenAI API client',
    'retry the webhook delivery',
    'add citations field to the API response',
    'add streaming responses to the assistant service',
    'Add a retry with backoff to the orders worker',
  ])('backend prompt stays silent: %s', (p) => expect(fires('prompt', p)).toBe(false));

  // Release-review regression: a UI element next to a backend word is still UI work.
  it.each([
    'add a toast notification when the export endpoint finishes',
    'add a loading skeleton while the api request is pending',
    'add a dark theme toggle that persists via the api',
    'show API errors in the form inline under each field',
    'add a dropdown to filter the query results table',
    'build an admin panel to manage database users',
    'add pagination controls to the orders table component, 50 per page',
  ])('mixed UI + API prompt keeps uiux: %s', async (p) => {
    await skill('uiux'); await skill('backend-api'); await skill('debugging-toolkit');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: p, commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).toContain('uiux');
  });

  // Release-review regression: generic UI words inside backend/CLI/build/docs prompts must not route uiux.
  it.each([
    'add a menu subcommand to the CLI',
    'add pagination to the orders endpoint, 50 items per page',
    'the form-data multipart upload endpoint returns 500',
    'write docs for the onboarding flow API',
    'fix the page cache eviction in the redis layer',
    'add a CSS minification step to the webpack build',
    'add a page field to the pagination API response',
    'add a component field to the database schema',
    'refactor the plugin component loader in the DI container',
    'fix the theme config loader crash in node',
  ])('non-UI prompt with a generic UI word does not route uiux: %s', async (p) => {
    await skill('uiux'); await skill('backend-api'); await skill('docs-quality'); await skill('debugging-toolkit');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: p, commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).not.toContain('uiux');
  });

  // 3.9.1 host-run regression: an explicit opt-out of UI work must not route uiux (real claude -p NEG run).
  it.each([
    'Add a small Node script scripts/check-env.mjs that reads .env.example and prints which keys are missing from process.env; no UI changes.',
    'Fix the export job, backend only, do not touch the UI',
    'sua loi gui email, khong doi giao dien',
  ])('explicit UI opt-out does not route uiux: %s', async (p) => {
    await skill('uiux'); await skill('backend-api'); await skill('debugging-toolkit');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: p, commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).not.toContain('uiux');
  });

  it.each([
    'Redesign the settings page layout; no backend changes',
    'Polish the dashboard visuals, no UI library additions — keep the responsive layout',
  ])('opt-out of something else keeps uiux: %s', async (p) => {
    await skill('uiux'); await skill('backend-api'); await skill('debugging-toolkit');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: p, commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).toContain('uiux');
  });

  it.each(['src/components/Table.vue', 'app/routes/settings.tsx', 'styles/main.scss', 'tailwind.config.ts', 'src/ui/Button.stories.tsx', 'DESIGN.md'])(
    'UI file fires: %s', (f) => expect(fires('file', f)).toBe(true));

  it.each(['server/api/orders.ts', 'db/migrations/001.sql', 'worker/cron.py', 'Dockerfile'])(
    'backend file stays silent: %s', (f) => expect(fires('file', f)).toBe(false));
});

let tmp;
const skill = async (id) => {
  await fs.mkdir(path.join(tmp, '.claude/skills', id), { recursive: true });
  await fs.writeFile(path.join(tmp, '.claude/skills', id, 'SKILL.md'), `# ${id}\n`);
};
beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'uiux-act-')); });
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('route-task activation', () => {
  it('vague prompt + UI target file loads uiux (file evidence, not keywords)', async () => {
    await skill('uiux'); await skill('backend-api');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: 'fix the overlap reported by QA', targetFile: 'src/components/OrderTable.vue', commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).toContain('uiux');
  });

  it('backend-only prompt + backend file does not load uiux', async () => {
    await skill('uiux'); await skill('backend-api'); await skill('postgres');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: 'add a migration for the orders table and an endpoint to list them', targetFile: 'server/api/orders.ts', commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).not.toContain('uiux');
  });

  it.each([
    ['Fix failing AdminHome test and add coverage', 'src/pages/AdminHome.js', ['testing-quality']],
    ['Package this React app into Docker with a Dockerfile', 'src/components/App.jsx', ['docker-packaging']],
  ])('non-visual domain prompt keeps its domain skill slot: %s', async (prompt, target, want) => {
    for (const id of ['uiux', 'frontend', 'debugging-toolkit', 'testing-quality', 'docker-packaging']) await skill(id);
    const ids = (await deriveTaskRoute({ rootDir: tmp, promptText: prompt, targetFile: target, commandNamespace: '.codex' })).activeSkills.map((s) => s.id);
    for (const w of want) expect(ids).toContain(w);
    expect(ids).not.toContain('uiux');
  });

  it('design intent keeps uiux even with a test/docker word', async () => {
    for (const id of ['uiux', 'testing-quality']) await skill(id);
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: 'fix the dashboard layout and add a test for it', targetFile: 'src/pages/Dashboard.vue', commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).toContain('uiux');
  });

  it('imperative "Design …" prompt with "should" and no target file is an order, not informational (A/B scenario G)', async () => {
    await skill('uiux'); await skill('delivery');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: 'Design a modern public landing page for our invoicing product for Vietnamese SMEs. It should feel trustworthy and premium, and load fast.', commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).toContain('uiux');
    expect(r.routingContext.executionMode).not.toBe('informational'); // 3.8.x: informational -> hook persisted activeSkills []
  });

  it.each(['Should I redesign the settings page?', 'Why does the dashboard design feel cluttered?'])('question about design stays informational: %s', async (p) => {
    await skill('uiux');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: p, commandNamespace: '.codex' });
    expect(r.routingContext.executionMode).toBe('informational');
  });

  it('mixed UI + backend prompt loads uiux', async () => {
    await skill('uiux'); await skill('backend-api');
    const r = await deriveTaskRoute({ rootDir: tmp, promptText: 'add an export endpoint and an export button on the orders page', commandNamespace: '.codex' });
    expect(r.activeSkills.map((s) => s.id)).toContain('uiux');
  });
});

describe('edit-hint uiux safety net', () => {
  const edit = (file, extra = {}) => runHook({
    payload: { hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: 's1', cwd: tmp, tool_input: { file_path: path.join(tmp, file) }, tool_response: { success: true }, ...extra },
    projectRoot: tmp, env: {}, deadlineMs: 5000,
  });
  const setup = async (activeSkills = []) => {
    await skill('uiux');
    await fs.mkdir(path.join(tmp, '.claude/ukit'), { recursive: true });
    await fs.writeFile(path.join(tmp, '.claude/ukit/skill-router-state.json'), JSON.stringify({ taskInstanceId: 't1', activeSkills }));
  };

  it('first UI-file edit emits one Claude advisory; second edit in the same task is silent', async () => {
    await setup();
    const a = await edit('src/components/A.vue');
    const ctx = JSON.parse(a.stdout).hookSpecificOutput.additionalContext;
    expect(ctx).toContain('[ukit uiux] src/components/A.vue');
    expect(ctx).toContain('uiux.mjs route');
    const b = await edit('src/components/B.vue');
    expect(b.stdout).not.toContain('[ukit uiux]');
  });

  it('omp gets plain text', async () => {
    await setup();
    const a = await edit('src/pages/Home.tsx', { ukit_harness: 'omp' });
    expect(a.stdout.startsWith('[ukit uiux]')).toBe(true);
  });

  it('silent for backend files, when uiux already routed, or when the skill is not installed', async () => {
    await setup();
    expect((await edit('server/api/orders.ts')).stdout).not.toContain('[ukit uiux]');
    await setup([{ id: 'uiux' }]);
    expect((await edit('src/components/C.vue')).stdout).not.toContain('[ukit uiux]');
    await fs.rm(path.join(tmp, '.claude/skills/uiux'), { recursive: true });
    await fs.writeFile(path.join(tmp, '.claude/ukit/skill-router-state.json'), JSON.stringify({ taskInstanceId: 't2', activeSkills: [] }));
    expect((await edit('src/components/D.vue')).stdout).not.toContain('[ukit uiux]');
  });
});

describe('edit-hint per-file debt line', () => {
  const edit = (file, extra = {}) => runHook({
    payload: { hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: 's9', cwd: tmp, tool_input: { file_path: path.join(tmp, file) }, tool_response: { success: true }, ...extra },
    projectRoot: tmp, env: {}, deadlineMs: 5000,
  });
  const setup = async (activeSkills = []) => {
    await skill('uiux');
    await fs.mkdir(path.join(tmp, '.claude/ukit'), { recursive: true });
    await fs.writeFile(path.join(tmp, '.claude/ukit/skill-router-state.json'), JSON.stringify({ taskInstanceId: 'td', activeSkills }));
  };
  const put = async (rel, body) => { await fs.mkdir(path.dirname(path.join(tmp, rel)), { recursive: true }); await fs.writeFile(path.join(tmp, rel), body); };
  const ctx = (r) => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  const DIRTY = '<template/>\n<style>\n.a{color:#ff0000}\n.b{background:#00f}\n.c{margin:0 !important}\n</style>\n';

  it('emits a compact debt line with line numbers', async () => {
    await setup(); await put('src/components/A.vue', DIRTY);
    const c = ctx(await edit('src/components/A.vue'));
    expect(c).toMatch(/\[ukit uiux\] src\/components\/A\.vue: 2 raw colour\(s\) L3,L4 · 1 !important L5 — prefer semantic tokens from project tokens/);
  });
  it('fires even when uiux was already routed (no activation advisory)', async () => {
    await setup([{ id: 'uiux' }]); await put('src/components/B.vue', DIRTY);
    const c = ctx(await edit('src/components/B.vue')); expect(c).toContain('raw colour(s)'); expect(c).not.toContain('uiux.mjs route');
  });
  it('names the first token file when known', async () => {
    await setup([{ id: 'uiux' }]); await put('src/components/T.vue', DIRTY);
    await put('.ukit/storage/uiux/discovery.json', JSON.stringify({ fingerprint: 'x', context: { tokenFiles: ['src/styles/tokens.css'] } }));
    expect(ctx(await edit('src/components/T.vue'))).toContain('prefer semantic tokens from src/styles/tokens.css');
  });
  it('silent for backend files, clean UI files, and when the skill is absent', async () => {
    await setup([{ id: 'uiux' }]); await put('server/api/o.ts', 'const c = "#ff0000"'); await put('src/components/Clean.vue', '<template><b/></template>');
    expect((await edit('server/api/o.ts')).stdout).not.toContain('[ukit uiux]');
    expect((await edit('src/components/Clean.vue')).stdout).not.toContain('raw colour');
    await put('src/components/NoSkill.vue', DIRTY); await fs.rm(path.join(tmp, '.claude/skills/uiux'), { recursive: true });
    expect((await edit('src/components/NoSkill.vue')).stdout).not.toContain('raw colour');
  });
  it('once per file per task, but a different file still gets its own line', async () => {
    await setup([{ id: 'uiux' }]); await put('src/components/O.vue', DIRTY); await put('src/components/P.vue', DIRTY);
    expect(ctx(await edit('src/components/O.vue'))).toContain('O.vue: 2 raw');
    expect((await edit('src/components/O.vue')).stdout).not.toContain('raw colour');
    expect(ctx(await edit('src/components/P.vue'))).toContain('P.vue: 2 raw');
  });
});

describe('uiux first-steps block', () => {
  it('lives on the catalog entry, compact, and only on uiux', () => {
    expect(entry.firstSteps.length).toBeLessThanOrEqual(700);
    expect(entry.firstSteps).toMatch(/uiux\.mjs route/);
    expect(entry.firstSteps).toMatch(/visual checks/);
    expect(ROUTE_CATALOG.filter((e) => e.firstSteps).map((e) => e.id)).toEqual(['uiux']);
  });
});
