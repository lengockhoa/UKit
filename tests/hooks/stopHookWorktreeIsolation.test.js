import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Micro-fix #7 — in a linked Git worktree the host keeps CLAUDE_PROJECT_DIR on the
// PRIMARY checkout, so the Stop hook used to enforce the primary's RUN.md cursor on
// an independent worktree session. The handoff lane must follow the git-verified
// worktree root (payload.cwd is only a candidate, never trusted on its own), while
// the primary checkout keeps its exact enforcement.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const RUN_MD_FN = (id) => `Command: handoff-fullstack\nRunId: ${id}\nGoal: g\nPhase: I3\nCursor: c1\nNext: do step 2\n`;


// Cursor ownership is proven by a durable binding + the session's route sidecar, never by the cursor text alone.
const OWNER = 'sess-owner';
const RUN_ID = `handoff-${'e'.repeat(64)}`;
function bindOwner(root, runtimeDir) {
  const script = `import(${JSON.stringify(path.join(runtimeDir, 'handoff-provenance.mjs'))}).then(async (m) => {
    await m.bindHandoffRun({ projectRoot: ${JSON.stringify(root)}, runId: ${JSON.stringify(RUN_ID)}, sessionId: ${JSON.stringify(OWNER)}, taskInstanceId: 'task-owned', routeGeneration: 'gen-owned' });
  })`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`bindOwner: ${r.stderr}`);
  const dir = path.join(root, '.ukit', 'storage', 'cache', 'route-state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${OWNER}.json`), JSON.stringify({ sessionId: OWNER, taskInstanceId: 'task-owned', routeGeneration: 'gen-owned', handoffRunId: RUN_ID }));
}

let sandbox;
let primary;
let worktree;
let foreign;
let sess = 0;

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};

function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'README.md'), 'x\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
}

function stop(cwd, extra = {}) {
  const payload = { hook_event_name: 'Stop', session_id: OWNER, cwd, ...extra };
  const spawnCwd = typeof cwd === 'string' && fs.existsSync(cwd) ? cwd : primary;
  const r = spawnSync(process.execPath, [path.join(primary, '.claude', 'ukit', 'runtime', 'stop-coordinator.mjs'), '--evaluate-stop'], {
    cwd: spawnCwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: primary },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 20_000,
  });
  const line = String(r.stdout || '').split('\n').map((s) => s.trim()).find(Boolean);
  return line ? JSON.parse(line) : null;
}

beforeEach(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-wt-')));
  primary = path.join(sandbox, 'primary');
  initRepo(primary);
  const dir = path.join(primary, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-intent.mjs', 'handoff-provenance.mjs']) {
    fs.copyFileSync(path.join(RUNTIME, f), path.join(dir, f));
  }
  fs.writeFileSync(path.join(dir, 'execution-ledger.mjs'), '', 'utf8');
  fs.mkdirSync(path.join(primary, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(primary, 'docs', 'AI_HANDOFF', 'RUN.md'), RUN_MD_FN(RUN_ID), 'utf8');
  bindOwner(primary, dir);
  // Linked worktree + an unrelated repo; neither has a handoff cursor. RUN.md and the
  // runtime stay untracked/ignored in primary so the worktree checkout is clean.
  worktree = path.join(sandbox, 'wt-hotfix');
  git(primary, 'worktree', 'add', '-q', '-b', 'hotfix/x', worktree);
  foreign = path.join(sandbox, 'foreign');
  initRepo(foreign);
});
afterEach(() => fs.rmSync(sandbox, { recursive: true, force: true }));

describe('stop hook: worktree isolation of the handoff cursor', () => {
  it('primary checkout still blocked by its own RUN.md (cwd = root)', () => {
    const out = stop(primary);
    expect(out.decision).toBe('block');
    expect(out.policyOwner).toBe('handoff-cursor');
    expect(out.reason).toContain('do step 2');
  });

  it('primary checkout still blocked from a subdirectory cwd', () => {
    fs.mkdirSync(path.join(primary, 'docs', 'sub'), { recursive: true });
    expect(stop(path.join(primary, 'docs', 'sub')).decision).toBe('block');
  });

  it('independent worktree without a handoff is NOT blocked by the primary RUN.md', () => {
    expect(stop(worktree)).toBeNull();
  });

  it('worktree subdirectory is scoped to the worktree as well', () => {
    fs.mkdirSync(path.join(worktree, 'sub'), { recursive: true });
    expect(stop(path.join(worktree, 'sub'))).toBeNull();
  });

  it('a worktree with its own non-terminal RUN.md is enforced from ITS cursor', () => {
    fs.mkdirSync(path.join(worktree, 'docs', 'AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(path.join(worktree, 'docs', 'AI_HANDOFF', 'RUN.md'), RUN_MD_FN(RUN_ID).replace('do step 2', 'worktree step'), 'utf8');
    const out = stop(worktree);
    expect(out.decision).toBe('block');
    expect(out.reason).toContain('worktree step');
  });

  it('an arbitrary cwd (unrelated repo / plain dir) cannot bypass the primary gate', () => {
    expect(stop(foreign).decision).toBe('block');
    expect(stop(sandbox).decision).toBe('block');
    expect(stop(path.join(sandbox, 'does-not-exist')).decision).toBe('block');
  });

  it('a non-string payload cwd is ignored', () => {
    expect(stop({ not: 'a string' }).decision).toBe('block');
  });

  it('SessionStart resume hook: primary announces its cursor, the worktree does not', () => {
    const hooks = path.join(primary, '.claude', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    for (const f of ['handoff-resume.sh']) fs.copyFileSync(path.join(ROOT, 'template_project', '.claude', 'hooks', f), path.join(hooks, f));
    fs.mkdirSync(path.join(primary, '.claude', 'ukit', 'runtime'), { recursive: true });
    fs.copyFileSync(path.join(RUNTIME, 'hook-input.sh'), path.join(primary, '.claude', 'ukit', 'runtime', 'hook-input.sh'));
    const resume = (cwd) => spawnSync('bash', [path.join(hooks, 'handoff-resume.sh')], {
      cwd,
      env: { ...process.env, CLAUDE_PROJECT_DIR: primary },
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: OWNER, cwd }),
      encoding: 'utf8',
      timeout: 20_000,
    }).stdout;
    expect(resume(primary)).toContain('unfinished handoff-fullstack run');
    expect(resume(worktree)).not.toContain('unfinished handoff-fullstack run');
  });

  it('never modifies the primary RUN.md', () => {
    stop(worktree);
    expect(fs.readFileSync(path.join(primary, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8')).toBe(RUN_MD_FN(RUN_ID));
  });
});
