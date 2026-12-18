import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

import { classifyAdvisorRequest, buildRouteSummary, deriveTaskRoute } from '../../src/index/taskRouting.js';
import * as routeTask from '../../template_project/.claude/ukit/index/route-task.mjs';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const HOOK_CORE = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'skill-router-core.mjs');
const ROUTE_CATALOG = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const ROUTE_TASK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const SKILL_NAMES = fsSync.readdirSync(path.join(PROJECT_ROOT, 'template_project', '.claude', 'skills'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

// Shared fixture table: [prompt, expected]. Every copy of the classifier must agree.
const CASES = [
  // EN positives
  ['build a plan from this advisor document docs/x.md', 'advisor'],
  ['the advisor sent a spec, turn it into a plan', 'advisor'],
  ['plan this task', 'advisor'],
  ['hand this roadmap to handoff-create', 'advisor'],
  ['use this reference roadmap as the basis', 'reference'],
  ['make a plan based on this spec', 'reference'],
  ['replan from the advisor feedback', 'replan'],
  ['re-plan the roadmap after review', 'replan'],
  // VN positives (with diacritics)
  ['lập kế hoạch theo tài liệu tư vấn advisor', 'advisor'],
  ['cố vấn gửi roadmap, chuyển cho handoff-create', 'advisor'],
  ['dựa trên tài liệu tham khảo này lên kế hoạch', 'reference'],
  ['lập lại kế hoạch theo góp ý', 'replan'],
  ['lên lại kế hoạch theo cố vấn', 'replan'],
  // VN positives (no diacritics)
  ['tu van lap ke hoach advisor', 'advisor'],
  ['tai lieu tham khao nay, lap ke hoach giup', 'reference'],
  // near-misses
  ['fix advisory lock timeout', null],
  ['edit hang-advisory.sh', null],
  ['rename the legal advisor label', null],
  ['the legal advisor label is misaligned on the plan page', null],
  ['hang-advisory.sh keeps timing out in the plan stage', null],
  ['replan the SQL index', null],
  ['we plan to ship on Friday', null],
  ['fix the reference error in the parser', null],
  ['fix the advisor plan loader crash', null],
  ['sửa lỗi nút tư vấn trên trang chủ', null],
  ['lập kế hoạch sprint tuần sau', null],
  // realistic advisor hand-offs (FIX-B defect 1): plan-making verbs and the
  // handoff-create command are not implementation orders
  ['đây là ý kiến của advisor, hãy tạo plan', 'advisor'],
  ['brainstormed spec with advisor, please plan it', 'advisor'],
  ['/ukit:handoff-create docs/plans/roadmap.md theo ý kiến advisor', 'advisor'],
  ['/ukit:handoff-fullstack đây là spec tôi đã thống nhất với advisor', 'advisor'],
  ['plan this task for me: add dark mode', 'advisor'],
  ['lập kế hoạch cho task thêm dark mode', 'advisor'],
  // "có vấn đề" (has a problem) is not "cố vấn" (advisor) (FIX-B defect 3)
  ['Kế hoạch này có vấn đề gì không?', null],
  ['Test trong spec có vấn đề, sửa giúp tôi', null],
  ['tài liệu README có vấn đề về format, chỉnh lại', null],
  ['tai lieu README co van de ve format, chinh lai', null],
  // implementation orders that merely mention plan/spec/doc/advisor (FIX-B defect 4)
  ['implement the plan from the spec in docs/SPEC.md', null],
  ['Implement the login page using the design doc as reference', null],
  ['Update the reference docs for the REST API', null],
  ['add retry to the advisor service and update docs', null],
  // other "plan this" phrasings (round-2 review)
  ['lên kế hoạch cho task thêm dark mode', 'advisor'],
  ['hãy lập kế hoạch cho việc thêm dark mode', 'advisor'],
  ['plan this feature: add dark mode', 'advisor'],
  // empty
  ['', null],
];

// Implementation orders that only the catalog signal ties to advisor-plan: the
// planning-only skill must not load (round-2 review defect 1).
const IMPLEMENT_ORDERS = [
  'implement the advisor plan in docs/plan.md',
  'advisor says the plan is fine, run the tests',
];

describe('classifyAdvisorRequest', () => {
  it.each(CASES)('classifies %j -> %s', (prompt, expected) => {
    expect(classifyAdvisorRequest({ promptText: prompt })).toBe(expected);
  });

  it('never throws on missing, empty, or non-string input', () => {
    expect(classifyAdvisorRequest()).toBeNull();
    expect(classifyAdvisorRequest({})).toBeNull();
    expect(classifyAdvisorRequest({ promptText: '', commandText: '' })).toBeNull();
    expect(classifyAdvisorRequest({ promptText: null, commandText: undefined })).toBeNull();
  });

  it('reads commandText as well as promptText', () => {
    expect(classifyAdvisorRequest({ promptText: '', commandText: 'replan from the advisor feedback' })).toBe('replan');
  });

  it('adds advisorIntent to the route summary only when classified', () => {
    const hit = buildRouteSummary({ routingContext: { promptText: 'plan this task' } });
    const miss = buildRouteSummary({ routingContext: { promptText: 'fix advisory lock timeout' } });
    expect(hit.advisorIntent).toBe('advisor');
    expect(miss).not.toHaveProperty('advisorIntent');
  });
});

describe('classifyAdvisorRequest copy parity', () => {
  const tmpDirs = [];

  // A fresh project per prompt: the hook debounces identical-fingerprint routes.
  async function makeProject() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-advisor-intent-'));
    tmpDirs.push(dir);
    await fs.mkdir(path.join(dir, '.claude', 'skills', 'delivery'), { recursive: true });
    await fs.writeFile(path.join(dir, '.claude', 'skills', 'delivery', 'SKILL.md'), '# delivery\n', 'utf8');
    await fs.mkdir(path.join(dir, '.claude', 'ukit', 'index'), { recursive: true });
    await fs.copyFile(ROUTE_CATALOG, path.join(dir, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
    await fs.copyFile(path.join(path.dirname(ROUTE_CATALOG), 'lane-signals.mjs'), path.join(dir, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
    return dir;
  }

  afterEach(async () => {
    await Promise.all(tmpDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  function extractBlock(source) {
    const match = source.match(/\/\/ <advisor-intent:begin>[\s\S]*?\/\/ <advisor-intent:end>/);
    expect(match, 'advisor-intent marker block missing').not.toBeNull();
    return match[0].split('\n').map((line) => line.trim()).filter(Boolean).join('\n').replace(/export function/, 'function');
  }

  it('route-task.mjs matches the src classifier on every fixture', () => {
    for (const [prompt, expected] of CASES) {
      expect(routeTask.classifyAdvisorRequest({ promptText: prompt }), prompt).toBe(expected);
    }
  });

  it('the shipped module and the hook copy are textually identical', async () => {
    // src/index/taskRouting.js re-exports the shipped route-task.mjs classifier (single source);
    // the remaining twin is the hook's inline copy.
    const [mjs, sh] = await Promise.all([ROUTE_TASK, HOOK_CORE].map((file) => fs.readFile(file, 'utf8')));
    expect(extractBlock(sh)).toBe(extractBlock(mjs));
  });

  it('skill-router.sh records the same advisorIntent in route state', async () => {
    // One positive per kind plus a near-miss keeps the spawn cost bounded.
    const spawned = CASES.filter(([prompt]) => [
      'build a plan from this advisor document docs/x.md',
      'use this reference roadmap as the basis',
      'lập lại kế hoạch theo góp ý',
      'tu van lap ke hoach advisor',
      'fix advisory lock timeout',
      'replan the SQL index',
    ].includes(prompt));
    expect(spawned.length).toBe(6);
    for (const [prompt, expected] of spawned) {
      const dir = await makeProject();
      execFileSync(HOOK, [], {
        cwd: dir,
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
        input: JSON.stringify({ prompt }),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const state = JSON.parse(await fs.readFile(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
      expect(state.routingContext?.advisorIntent ?? null, prompt).toBe(expected);
    }
  }, 60000);
});

// FIX-B defect 1: a classified advisor hand-off always loads advisor-plan, in the
// first of the two active-skill slots, through every routing copy.
describe('advisor-plan force-include', () => {
  const tmpDirs = [];
  const HANDOFFS = [
    'đây là ý kiến của advisor, hãy tạo plan',
    'brainstormed spec with advisor, please plan it',
    '/ukit:handoff-create docs/plans/roadmap.md theo ý kiến advisor',
    '/ukit:handoff-fullstack đây là spec tôi đã thống nhất với advisor',
  ];

  async function makeProject() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-advisor-force-'));
    tmpDirs.push(dir);
    // Every shipped skill dir, so the advisor hand-off competes with the real catalog.
    for (const skill of SKILL_NAMES) {
      await fs.mkdir(path.join(dir, '.claude', 'skills', skill), { recursive: true });
      await fs.writeFile(path.join(dir, '.claude', 'skills', skill, 'SKILL.md'), `# ${skill}\n`, 'utf8');
    }
    await fs.mkdir(path.join(dir, '.claude', 'ukit', 'index'), { recursive: true });
    await fs.copyFile(ROUTE_CATALOG, path.join(dir, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
    await fs.copyFile(path.join(path.dirname(ROUTE_CATALOG), 'lane-signals.mjs'), path.join(dir, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
    return dir;
  }

  afterEach(async () => {
    await Promise.all(tmpDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  it.each(HANDOFFS)('src deriveTaskRoute activates advisor-plan first for %j', async (prompt) => {
    const dir = await makeProject();
    const route = await deriveTaskRoute({ rootDir: dir, promptText: prompt, homeDir: dir });
    const ids = route.activeSkills.map((skill) => skill.id);
    expect(ids[0]).toBe('advisor-plan');
    expect(ids.length).toBeLessThanOrEqual(2);
  });

  it.each(HANDOFFS)('route-task.mjs routeTask activates advisor-plan first for %j', async (prompt) => {
    const dir = await makeProject();
    const previousHome = process.env.HOME;
    process.env.HOME = dir;
    try {
      const state = await routeTask.routeTask({ rootDir: dir, promptText: prompt, commandNamespace: '.claude' });
      const ids = state.activeSkills.map((skill) => skill.id);
      expect(ids[0]).toBe('advisor-plan');
      expect(ids.length).toBeLessThanOrEqual(2);
    } finally {
      process.env.HOME = previousHome;
    }
  }, 30000);

  it('keeps a second slot for the best-scoring other route and never exceeds two', async () => {
    const dir = await makeProject();
    const route = await deriveTaskRoute({
      rootDir: dir,
      promptText: 'Turn this advisor roadmap document into a plan and update the docs and readme',
      homeDir: dir,
    });
    const ids = route.activeSkills.map((skill) => skill.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe('advisor-plan');
  });

  it('does not force advisor-plan for a near-miss', async () => {
    const dir = await makeProject();
    const route = await deriveTaskRoute({ rootDir: dir, promptText: 'Update the reference docs for the REST API', homeDir: dir });
    expect(route.activeSkills.map((skill) => skill.id)).not.toContain('advisor-plan');
  });

  it('skill-router.sh persists advisor-plan as an active skill for realistic hand-offs', async () => {
    for (const prompt of HANDOFFS) {
      const dir = await makeProject();
      execFileSync(HOOK, [], {
        cwd: dir,
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
        input: JSON.stringify({ prompt }),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const state = JSON.parse(await fs.readFile(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
      const ids = state.activeSkills.map((skill) => skill.id);
      expect(ids[0], prompt).toBe('advisor-plan');
      expect(ids.length, prompt).toBeLessThanOrEqual(2);
    }
  }, 90000);

  it('skill-router.sh does not force advisor-plan for a near-miss', async () => {
    const dir = await makeProject();
    execFileSync(HOOK, [], {
      cwd: dir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
      input: JSON.stringify({ prompt: 'Update the reference docs for the REST API' }),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const state = JSON.parse(await fs.readFile(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect((state.activeSkills ?? []).map((skill) => skill.id)).not.toContain('advisor-plan');
  }, 30000);

  it.each(IMPLEMENT_ORDERS)('src router never loads advisor-plan for the implementation order %j', async (prompt) => {
    const dir = await makeProject();
    const route = await deriveTaskRoute({ rootDir: dir, promptText: prompt, homeDir: dir });
    expect(route.activeSkills.map((skill) => skill.id)).not.toContain('advisor-plan');
  }, 30000);

  it.each(IMPLEMENT_ORDERS)('route-task.mjs never loads advisor-plan for the implementation order %j', async (prompt) => {
    const dir = await makeProject();
    const previousHome = process.env.HOME;
    process.env.HOME = dir;
    try {
      const state = await routeTask.routeTask({ rootDir: dir, promptText: prompt, commandNamespace: '.claude' });
      expect(state.activeSkills.map((skill) => skill.id)).not.toContain('advisor-plan');
    } finally {
      process.env.HOME = previousHome;
    }
  }, 30000);

  it('skill-router.sh never loads advisor-plan for implementation orders', async () => {
    for (const prompt of IMPLEMENT_ORDERS) {
      const dir = await makeProject();
      execFileSync(HOOK, [], {
        cwd: dir,
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
        input: JSON.stringify({ prompt }),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const state = JSON.parse(await fs.readFile(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
      expect((state.activeSkills ?? []).map((skill) => skill.id), prompt).not.toContain('advisor-plan');
    }
  }, 60000);
});
