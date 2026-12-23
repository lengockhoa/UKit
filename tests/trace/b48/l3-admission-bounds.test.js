// @test-size medium
// The host, provider, task and resource bounds a worker start is admitted under: the stored runs of the real Claude Code
// (docs/release/evidence/v5-b48-l3-admission-bounds.json) and the shipped hook on each host's own settings. Cases: 9
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots, setup as baseSetup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { resolveEffectiveCap } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { observedHostLimit } from '../../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const R = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-admission-bounds.json', import.meta.url), 'utf8'));
const [A, B] = ['toolu_a', 'toolu_b'];
const start = (s, id) => s.starts.find((d) => d.toolUseId === id); const end = (s, id) => s.ends.find((d) => d.toolUseId === id);

let c; const put = (rel, text) => { const f = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const ask = async (id, harness) => { const r = await runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, ...(harness ? { ukit_harness: harness } : {}), tool_input: { description: id, prompt: `look at ${id}`, run_in_background: true } } }); return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.permissionDecisionReason || '' : ''; };
const started = (id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id)?.data;

describe('admission bounds', { timeout: 60000 }, () => {
  beforeEach(async () => { c = await baseSetup(); vi.stubEnv('HOME', c.projectRoot); vi.stubEnv('CODEX_HOME', path.join(c.projectRoot, 'cx')); vi.stubEnv('PI_CODING_AGENT_DIR', path.join(c.projectRoot, 'omp')); vi.stubEnv('CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS', ''); });
  afterEach(() => { vi.unstubAllEnvs(); cleanRoots(); });

  it('V5-04:042 real host, no lower bound: both workers start under the cap of eight', () => {
    for (const s of Object.values(R.scenes)) expect(s).toMatchObject({ install: 0, exit: 0, version: expect.stringMatching(/^2\./), asked: 2 });
    const s = R.scenes.open; for (const id of [A, B]) { expect(start(s, id)).toMatchObject({ engine: 'claude', cap: 8, capBound: 'max' }); expect(start(s, id).hostLimit).toBeUndefined(); expect(end(s, id)?.reason).toBeUndefined(); }
  });
  it('V5-04:042 host bound: the limit set in the settings of the real Claude Code is read at admission and stops the second worker', () => {
    const s = R.scenes.host; expect(start(s, A)).toMatchObject({ cap: 1, capBound: 'host:claude', hostLimit: { limit: 1, source: 'env' } });
    expect(end(s, B)).toMatchObject({ status: 'killed', reason: 'over-cap' }); expect(s.answers[B]).toMatchObject({ error: true, text: expect.stringContaining('(claude host limit)') }); expect(s.answers[A].error).toBe(false);
  });
  it('V5-04:042 provider bound: a worker the provider refused with 429 closes that route for the next start', () => {
    const s = R.scenes.provider; expect(s.refusedByProvider).toBeGreaterThan(0); const tier = start(s, A).tier; expect(tier).toBeTruthy();
    expect(s.route).toContainEqual({ kind: 'route.unavailable', tier, reason: 'capacity', until: expect.any(Number) });
    expect(start(s, B)).toMatchObject({ routeFallback: { from: tier, reason: 'capacity' } });
  });
  it('V5-04:042 task bound: two workers of one task that write the same file are serialized', () => {
    const s = R.scenes.task; expect(start(s, A).files).toEqual(['src/shared.js']); expect(end(s, B)).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: A, file: 'src/shared.js' }); expect(s.answers[B].error).toBe(true);
  });
  it('V5-04:042 resource bound: the measured free memory below the authorized limit keeps it to one worker', () => {
    const s = R.scenes.resource; const e = end(s, B); expect(e).toMatchObject({ status: 'killed', reason: 'memory-pressure', criticalFreeMb: 1e9 }); expect(e.availableMb).toBeGreaterThan(0); expect(s.answers[B].text).toContain(`${e.availableMb} MB available`);
  });
  it('V5-04:042 Claude Code: the environment limit lowers the cap, never raises it, and an unusable value is ignored', async () => {
    vi.stubEnv('CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS', '2'); expect([await ask('a'), await ask('b')]).toEqual(['', '']); expect(await ask('c')).toBe('2 subagents already running for this task (claude host limit); wait for one to finish or run it inline.');
    expect(started('a')).toMatchObject({ cap: 2, capBound: 'host:claude', hostLimit: { limit: 2, source: 'env' } });
    expect(resolveEffectiveCap({}, 'claude', { limit: 20 })).toEqual({ cap: 8, bound: 'max' }); expect(resolveEffectiveCap({ orchestration: { maxConcurrentSubagents: 3 } }, 'claude', { limit: 5 })).toEqual({ cap: 3, bound: 'config' });
    for (const v of ['0', '-1', 'many', '2.5', '']) expect(observedHostLimit('claude', { env: { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: v } }), v).toBeNull();
  });
  it('V5-04:042 Codex: its own thread limit is read from the project config first, then from the user config, and only from [agents]', async () => {
    put('cx/config.toml', 'model = "m"\n[agents]\nmax_threads = 1 # few\n[tools]\nmax_threads = 7\n'); expect(await ask('a', 'codex')).toBe(''); expect(await ask('b', 'codex')).toContain('(codex host limit)'); expect(started('a')).toMatchObject({ cap: 1, capBound: 'host:codex', hostLimit: { limit: 1, source: 'user-config' } });
    const limit = () => observedHostLimit('codex', { projectRoot: c.projectRoot });
    put('.codex/config.toml', 'agents.max_concurrent_threads_per_session = 3\n'); expect(limit()).toEqual({ limit: 3, source: 'project-config' });
    put('.codex/config.toml', '[tools]\nmax_threads = 5\n'); expect(limit()).toEqual({ limit: 1, source: 'user-config' });
    put('cx/config.toml', '# max_threads = 2\n[other.agents]\nmax_threads = 4\n'); expect(limit()).toBeNull();
  });
  it('V5-04:042 omp: its own limit is recorded, and because omp queues the rest itself no worker is refused for it', async () => {
    put('omp/config.yml', 'theme: x\ntask:\n  # few\n  maxConcurrency: 1\nother:\n  maxConcurrency: 9\n'); expect([await ask('a', 'omp'), await ask('b', 'omp')]).toEqual(['', '']);
    expect(started('b')).toMatchObject({ cap: 8, capBound: 'max', hostLimit: { limit: 1, source: 'user-config' } });
    put('.omp/config.yml', 'task:\n  maxConcurrency: 4\n'); expect(observedHostLimit('omp', { projectRoot: c.projectRoot })).toEqual({ limit: 4, source: 'project-config', queues: true });
    put('.omp/config.yml', 'other:\n  maxConcurrency: 9\n'); expect(observedHostLimit('omp', { projectRoot: c.projectRoot })).toMatchObject({ limit: 1 });
  });
  it('V5-04:042 the lower of the owner-declared and the observed host limit controls, and an unreadable setting leaves the cap as it was', () => {
    const cfg = { orchestration: { hostSubagentLimits: { claude: 3 } } }; const cap = (n) => resolveEffectiveCap(cfg, 'claude', n && { limit: n });
    expect([cap(2), cap(5), cap(null)]).toEqual([{ cap: 2, bound: 'host:claude' }, { cap: 3, bound: 'host:claude' }, { cap: 3, bound: 'host:claude' }]);
    fs.mkdirSync(path.join(c.projectRoot, 'cx/config.toml'), { recursive: true }); expect(observedHostLimit('codex', { projectRoot: c.projectRoot })).toBeNull(); expect(observedHostLimit('unknown')).toBeNull(); expect(resolveEffectiveCap({}, 'codex', null)).toEqual({ cap: 8, bound: 'max' });
  });
});
