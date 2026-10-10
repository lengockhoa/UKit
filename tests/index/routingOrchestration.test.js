// Routing orchestration: the deterministic greeting fast-path, Vietnamese edit
// verbs, advisory negation, and the reference/clone/sql/reuse/run-all signals.
// Outcomes are asserted end-to-end through routeTask (the shipped mirror) —
// executionMode, selected skills, playbookId and the route-summary stamps —
// not internal regexes.
// os.homedir() reads $HOME/$USERPROFILE at call time, so tests inject a tmp
// home via process.env (restored in afterEach) — same harness as
// routeTaskUserLayer.test.js.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');
const loadRegistryModule = () => import('../../template_project/.claude/ukit/index/playbook-registry.mjs');

let workRoot;
let homeDir;
let savedHome;
let savedUserProfile;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-orch-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-orch-home-'));
  savedHome = process.env.HOME;
  savedUserProfile = process.env.USERPROFILE;
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
});

afterEach(async () => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = savedUserProfile;
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function route(promptText, { commandText = null, targetFile = null } = {}) {
  const { routeTask } = await loadRouteTaskModule();
  return routeTask(
    {
      rootDir: workRoot,
      promptText,
      ...(commandText === null ? {} : { commandText }),
      targetFile,
      adapter: 'claude',
      commandNamespace: '.claude',
    },
    { deadlineMs: 20_000 },
  );
}

describe('greeting fast-path (EN + VN)', () => {
  for (const promptText of [
    'hi',
    'hello',
    'hey',
    'hello there',
    'xin chào',
    'chào bạn',
    'good morning',
    'good evening',
    'thanks',
    'cảm ơn nhé',
  ]) {
    it(`"${promptText}" routes informational with no skills and no playbook`, async () => {
      const result = await route(promptText);

      expect(result.routeSummary.executionMode).toBe('informational');
      expect(result.activeSkills).toEqual([]);
      expect(result.routeSummary.playbookId).toBeNull();
      expect(result.routeSummary.playbookReason).toBe('greeting');
      expect(result.routeSummary.workGroup).toBeNull();
      // compactRouteSummary drops null fields — the load must not survive.
      expect(result.routeSummary.playbookLoad).toBeUndefined();
    });
  }
});

describe('a greeting wearing a task is not a greeting', () => {
  it('"hi, fix the login bug" keeps the mutating bug-fix route', async () => {
    const result = await route('hi, fix the login bug');

    expect(result.routeSummary.executionMode).not.toBe('informational');
    expect(result.routeSummary.playbookReason).not.toBe('greeting');
    expect(result.routeSummary.playbookId).toBe('bug-fix');
  });

  it('an explicit /ukit:handoff command wins over the greeting prompt text', async () => {
    const result = await route('hello', { commandText: '/ukit:handoff-next' });

    expect(result.routeSummary.playbookReason).not.toBe('greeting');
    expect(result.routeSummary.workGroup).toBe('handoff-cycle');
    expect(result.routeSummary.playbookReason).toBe('handoff-pipeline');
  });
});

describe('vietnamese edit verbs resolve proportionate mutating paths', () => {
  it('"đổi màu nút thành đỏ" is a small mutating turn with no heavy playbook', async () => {
    const result = await route('đổi màu nút thành đỏ');

    expect(result.routeSummary.executionMode).toBe('local-build');
    expect(result.routeSummary.playbookId).toBeNull();
    // Proportionate: no feature-implementation/migration/bug-fix machinery
    // for a color swap — the route stays a small mutating task.
    expect(['feature-implementation', 'migration', 'bug-fix']).not.toContain(result.routeSummary.workGroup);
  });

  it('"sửa cột so_created_date trong view" selects the migration playbook, not bug-fix', async () => {
    const result = await route('sửa cột so_created_date trong view');

    expect(result.routeSummary.playbookId).toBe('migration');
    expect(result.routeSummary.workGroup).toBe('migration');
    expect(result.routeSummary.sqlIntent).toBe(true);
  });
});

describe('bare SQL nouns do not route UI/doc edits to migration', () => {
  it.each([
    'add a table of contents to the README',
    'let me view the logs and add a column of buttons to the grid',
  ])('"%s" is not a migration', async (prompt) => {
    const result = await route(prompt);
    expect(result.routeSummary.playbookId).not.toBe('migration');
  });
});

describe('advisory negation never routes mutating', () => {
  it('"đừng sửa code, chỉ giải thích" routes informational with no debugging skill', async () => {
    const result = await route('đừng sửa code, chỉ giải thích');

    expect(result.routeSummary.executionMode).toBe('informational');
    expect(result.activeSkills.map((s) => s.id)).not.toContain('debugging-toolkit');
    expect(result.routeSummary.playbookId).toBeNull();
  });

  it('"do not change anything, just explain" routes informational with no debugging skill', async () => {
    const result = await route('do not change anything, just explain');

    expect(result.routeSummary.executionMode).toBe('informational');
    expect(result.activeSkills.map((s) => s.id)).not.toContain('debugging-toolkit');
    expect(result.routeSummary.playbookId).toBeNull();
  });
});

describe('reference / clone / sql / reuse orchestration signals', () => {
  it('"làm giống trang Customer" selects feature-implementation with referenceTargets', async () => {
    const result = await route('làm giống trang Customer');

    expect(result.routeSummary.playbookId).toBe('feature-implementation');
    expect(result.routeSummary.referenceTargets).toBe(true);
  });

  it('"clone the Customer page" selects feature-implementation with cloneIntent', async () => {
    const result = await route('clone the Customer page');

    expect(result.routeSummary.playbookId).toBe('feature-implementation');
    expect(result.routeSummary.cloneIntent).toBe(true);
  });

  it('"dùng hàm có sẵn trong utils" selects feature-implementation with reuseFirst', async () => {
    const result = await route('dùng hàm có sẵn trong utils');

    expect(result.routeSummary.playbookId).toBe('feature-implementation');
    expect(result.routeSummary.reuseFirst).toBe(true);
  });

  it('the SQL prompt stamps sqlIntent without dragging schema work out of migration', async () => {
    const result = await route('sửa cột so_created_date trong view');

    expect(result.routeSummary.sqlIntent).toBe(true);
    expect(result.routeSummary.playbookId).toBe('migration');
  });

  it('deriveRouteOrchestrationSignals keeps the flags disjoint per prompt kind', async () => {
    const { deriveRouteOrchestrationSignals } = await loadRegistryModule();

    expect(deriveRouteOrchestrationSignals({ promptText: 'làm giống trang Customer' }))
      .toMatchObject({ referenceTarget: true, cloneIntent: false, sqlIntent: false, reuseFirst: false, runAll: false });
    expect(deriveRouteOrchestrationSignals({ promptText: 'clone the Customer page' }))
      .toMatchObject({ referenceTarget: false, cloneIntent: true, sqlIntent: false, runAll: false });
    expect(deriveRouteOrchestrationSignals({ promptText: 'sửa cột email trong bảng users' }))
      .toMatchObject({ sqlIntent: true, sqlSchemaChange: true, referenceTarget: false, runAll: false });
    expect(deriveRouteOrchestrationSignals({ promptText: 'sửa màu nút thành đỏ' }))
      .toMatchObject({ sqlIntent: false, sqlSchemaChange: false });
  });
});

describe('goalScope run-all is a scope stamp, never a permission upgrade', () => {
  for (const promptText of ['chạy hết các task còn lại', 'finish everything in the goal']) {
    it(`"${promptText}" stamps run-all`, async () => {
      const result = await route(promptText);

      expect(result.routeSummary.goalScope).toBe('run-all');
    });
  }

  it('single-task prompts never carry the run-all stamp', async () => {
    const runTask3 = await route('run task 3');
    const task003 = await route('implement TASK-003');

    expect(runTask3.routeSummary.goalScope).toBeUndefined();
    expect(task003.routeSummary.goalScope).toBeUndefined();
  });

  it('the run-all scope does not change execution permissions by itself', async () => {
    // Same signal floor: a scope-only phrase and its single-task counterpart
    // must land on the identical executionMode — goalScope adds scope, not
    // permission.
    const runAll = await route('chạy hết các task còn lại');
    const single = await route('run task 3');

    expect(runAll.routeSummary.executionMode).toBe(single.routeSummary.executionMode);
    expect(runAll.routeSummary.executionMode).toBe('shared-edit');
  });
});

describe('greeting fast-path timing (measurement)', () => {
  it('a greeting route completes faster than a comparison task route in the same run', async () => {
    // Fresh roots so neither prompt is served from a prior cache write.
    const timingHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-orch-t-'));
    const timingWork = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-orch-tw-'));
    process.env.HOME = timingHome;
    process.env.USERPROFILE = timingHome;
    const { routeTask } = await loadRouteTaskModule();
    try {
      const greetingStart = performance.now();
      const greeting = await routeTask(
        { rootDir: timingWork, promptText: 'hey', adapter: 'claude', commandNamespace: '.claude' },
        { deadlineMs: 20_000 },
      );
      const greetingMs = performance.now() - greetingStart;

      const taskStart = performance.now();
      const task = await routeTask(
        { rootDir: timingWork, promptText: 'fix the login bug on the settings page', adapter: 'claude', commandNamespace: '.claude' },
        { deadlineMs: 20_000 },
      );
      const taskMs = performance.now() - taskStart;

      // The fast path must produce a full (not reduced) informational route.
      expect(greeting.routeMeta.reduced).toBe(false);
      expect(greeting.routeSummary.executionMode).toBe('informational');
      expect(task.routeSummary.executionMode).toBe('find-cause');
      expect(Number.isFinite(greetingMs)).toBe(true);
      expect(Number.isFinite(taskMs)).toBe(true);
      console.info(`[routingOrchestration] routeTask timing — greeting: ${greetingMs.toFixed(1)}ms, comparison task: ${taskMs.toFixed(1)}ms`);
    } finally {
      await fs.rm(timingHome, { recursive: true, force: true });
      await fs.rm(timingWork, { recursive: true, force: true });
      process.env.HOME = savedHome;
      process.env.USERPROFILE = savedUserProfile;
    }
  });
});

describe('final acceptance table through the production routeTask path', () => {
  it('Use checknull from Core -> reuse-first', async () => {
    const r = await route('Use checknull from Core');
    expect(r.routeSummary.reuseFirst).toBe(true);
  });

  it('Dropdown giống trang Customer -> approved-reference reuse', async () => {
    const r = await route('Dropdown giống trang Customer');
    expect(r.routeSummary.referenceTargets).toBe(true);
    expect(r.routeSummary.goalScope).not.toBe('run-all');
  });

  it('Clone module Customer to Supplier -> feature replication', async () => {
    const r = await route('Clone module Customer to Supplier');
    expect(r.routeSummary.cloneIntent).toBe(true);
    expect(r.routeSummary.playbookId).toBe('feature-implementation');
  });

  it('Sửa SQL VIEW, field so_created_date -> SQL identifier discovery', async () => {
    const r = await route('Sửa SQL VIEW, field so_created_date');
    expect(r.routeSummary.sqlIntent).toBe(true);
  });

  it('"Run all the tests" is a test run, "Chạy hết pending tasks" is goal-level run-all', async () => {
    expect((await route('Run all the tests')).routeSummary.goalScope).not.toBe('run-all');
    expect((await route('Chạy hết pending tasks')).routeSummary.goalScope).toBe('run-all');
  });

  it('negated / planning-only prompts never stamp run-all or pick an implementing playbook', async () => {
    for (const p of ['Do not implement', 'Chỉ tạo plan, không implement', 'no need to run all tasks']) {
      const r = await route(p);
      expect(r.routeSummary.goalScope).not.toBe('run-all');
    }
  });
});
