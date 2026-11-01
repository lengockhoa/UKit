// Replays the ORDER of events captured from a real OMP v18.10.4 run through the actual extension
// entry point (default export → pi.on handlers): main session_start → before_subagent_spawn →
// worker session_start (header.parentSession). The host is simulated, so this proves the extension's
// decisions for these inputs and the isolation of main/worker state — NOT live model correctness
// (that needs a real host run; see the fixture's _provenance for what is verbatim vs derived).
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import hook, { isSubagentSession } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const FIXTURE = JSON.parse(fs.readFileSync(path.resolve('tests/fixtures/omp/observed-lifecycle.json'), 'utf8'));
const LITE = { provider: 'unic', id: 'unic-lite' };
const CODE = { provider: 'unic', id: 'unic-code' };
const SMART = { provider: 'unic', id: 'unic-smart' };
const REGISTRY = { getAvailable: () => [LITE, CODE, SMART] };
const CONFIG = 'modelRoles:\n  smol: unic-lite\n  default: unic-code\n  slow: unic-smart\n\ntools:\n  approvalMode: yolo\n';
const AGENT = '---\nname: feature-implementer\nmodel: "@default"\nthinking-level: medium\n---\nbody\n';

let root;
let previousProjectDir;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-replay-'));
  fs.mkdirSync(path.join(root, '.omp', 'agents'), { recursive: true });
  fs.writeFileSync(path.join(root, '.omp', 'config.yml'), CONFIG);
  fs.writeFileSync(path.join(root, '.omp', 'agents', 'feature-implementer.md'), AGENT);
  previousProjectDir = process.env.CLAUDE_PROJECT_DIR;
  process.env.CLAUDE_PROJECT_DIR = root;
});
afterEach(() => {
  if (previousProjectDir === undefined) delete process.env.CLAUDE_PROJECT_DIR; else process.env.CLAUDE_PROJECT_DIR = previousProjectDir;
  fs.rmSync(root, { recursive: true, force: true });
});

const recordPath = () => path.join(root, '.ukit/storage/cache/session-main-model.json');
const record = () => JSON.parse(fs.readFileSync(recordPath(), 'utf8'));
const idOf = (full) => full.split('/').pop();

/** One simulated host: each session has its own manager + active model; `pi` is shared (one bridge). */
function makeHost() {
  const handlers = {};
  const execCalls = [];
  const modelCalls = [];
  const pi = {
    on: (name, fn) => { handlers[name] = fn; },
    exec: async (command, args) => {
      execCalls.push({ command, args });
      return { code: 0, stdout: JSON.stringify({ results: [] }), stderr: '', killed: false };
    },
    sendMessage: () => {},
    logger: { warn: () => {} },
  };
  hook(pi);
  const session = (entry) => {
    const startModel = entry.entriesAtSessionStart.find((e) => e.model)?.model;
    const state = { model: [LITE, CODE, SMART].find((m) => m.id === idOf(startModel ?? 'unic-code')) };
    return {
      state,
      context: {
        get model() { return state.model; },
        modelRegistry: REGISTRY,
        cwd: root,
        sessionManager: {
          getHeader: () => entry.header,
          getEntries: () => entry.entriesAtSessionStart,
          getSessionId: () => entry.header.id,
          getSessionFile: () => entry.sessionFile ?? null,
        },
      },
    };
  };
  return { pi, handlers, execCalls, modelCalls, session };
}

describe('observed OMP lifecycle replay (main → spawn → worker session_start)', () => {
  it('main stays on Tier 3, the worker is pinned to Tier 2 and its session_start never promotes it', async () => {
    const host = makeHost();
    const main = host.session(FIXTURE.main);
    const worker = host.session(FIXTURE.worker);
    let current = main;
    host.pi.setModel = vi.fn(async (model) => { host.modelCalls.push({ session: current === main ? 'main' : 'worker', model: model.id }); current.state.model = model; return true; });

    // 1. main session_start on the default role → promoted to the slow role, recorded as the MAIN model.
    await host.handlers.session_start({ type: 'session_start' }, main.context);
    expect(main.state.model).toBe(SMART);
    expect(host.modelCalls).toEqual([{ session: 'main', model: 'unic-smart' }]);
    const mainRecord = record();
    expect(mainRecord).toMatchObject({ harness: 'omp', model: 'unic-smart', role: 'slow', selected: true });

    // 2. before_subagent_spawn: the @default worker inherits the ACTIVE (smart) model → pinned to modelRoles.default.
    const spawn = await host.handlers.before_subagent_spawn(
      { type: 'before_subagent_spawn', agent: FIXTURE.spawn.event.agent, invocationKind: 'task', patterns: FIXTURE.spawn.event.spawnPatterns },
      main.context,
    );
    expect(spawn).toMatchObject({ model: 'unic/unic-code' });
    expect(main.state.model).toBe(SMART); // pinning is a spawn decision, never a main-session switch

    // 3. the host creates the worker session on the pinned model (header.parentSession set); its
    //    session_start fires (observed 6 ms later, before the first assistant message).
    current = worker;
    expect(isSubagentSession(worker.context)).toBe(true);
    expect(isSubagentSession(main.context)).toBe(false);
    await host.handlers.session_start({ type: 'session_start' }, worker.context);

    // worker: no promotion, still Tier 2; main: record untouched, still Tier 3.
    expect(worker.state.model).toBe(CODE);
    expect(host.modelCalls).toEqual([{ session: 'main', model: 'unic-smart' }]); // no second setModel
    expect(main.state.model).toBe(SMART);
    expect(record()).toEqual(mainRecord); // child init did not overwrite the main-session record
    expect(fs.readFileSync(path.join(root, '.omp', 'config.yml'), 'utf8')).toBe(CONFIG); // no global/project model config write
  });

  it('pre-fix behaviour is what the capture shows: without the guard the worker would be promoted', async () => {
    // Guard-removal control: a worker context WITHOUT the host-written parentSession is
    // indistinguishable from a fresh main session and IS promoted — the header is the only
    // discriminator the host gives, which is why the guard keys on it and nothing else.
    const host = makeHost();
    host.pi.setModel = vi.fn(async () => true);
    const worker = host.session({ ...FIXTURE.worker, header: { ...FIXTURE.worker.header, parentSession: undefined } });
    await host.handlers.session_start({ type: 'session_start' }, worker.context);
    expect(host.pi.setModel).toHaveBeenCalledTimes(1);
  });

  it('a legitimately resumed main session and an explicit user model are respected', async () => {
    const host = makeHost();
    host.pi.setModel = vi.fn(async () => true);
    const resumed = host.session({ ...FIXTURE.main, entriesAtSessionStart: [{ type: 'model_change' }, { type: 'message' }] });
    await host.handlers.session_start({ type: 'session_start' }, resumed.context);
    expect(host.pi.setModel).not.toHaveBeenCalled();
    expect(record()).toMatchObject({ selected: false, reason: 'resumed-session' });

    const explicit = host.session({ ...FIXTURE.main, entriesAtSessionStart: [{ type: 'model_change', model: 'unic/unic-lite' }] });
    await host.handlers.session_start({ type: 'session_start' }, explicit.context);
    expect(host.pi.setModel).not.toHaveBeenCalled();
    expect(record()).toMatchObject({ selected: false, reason: 'active-model-not-default-role' });
  });

  it('every hook payload the bridge builds carries the harness stamp, and a worker payload carries the subagent flag', async () => {
    const host = makeHost();
    host.pi.setModel = vi.fn(async () => true);
    const worker = host.session(FIXTURE.worker);
    const main = host.session(FIXTURE.main);
    await host.handlers.session_start({ type: 'session_start' }, worker.context);
    await host.handlers.session_start({ type: 'session_start' }, main.context);
    const payloads = host.execCalls.map((call) => {
      const arg = call.args[1];
      return JSON.parse(arg.startsWith('@') ? fs.readFileSync(arg.slice(1), 'utf8') : arg);
    });
    expect(payloads).toHaveLength(2);
    expect(payloads.every((p) => p.ukit_harness === 'omp')).toBe(true);
    expect(payloads[0]).toMatchObject({ session_id: FIXTURE.worker.header.id, ukit_subagent_session: true });
    expect(payloads[1].ukit_subagent_session).toBeUndefined();
  });
});

describe('effort truthfulness for the observed run', () => {
  it('the extension never claims an observed effort: the request is the agent frontmatter, resolution is the host progress event', async () => {
    // Requested: agent frontmatter thinking-level (medium). Resolved: progress.resolvedModel suffix
    // (':medium'). Observed provider-side effort is not available to extensions at all, and the
    // spawn pin carries only {model, note} — it never rewrites the thinking level.
    expect(AGENT).toMatch(/thinking-level: medium/);
    expect(FIXTURE.spawn.progressResolved.resolvedModel.endsWith(':medium')).toBe(true);
    const host = makeHost();
    const main = host.session(FIXTURE.main);
    fs.mkdirSync(path.join(root, '.ukit/storage/cache'), { recursive: true });
    fs.writeFileSync(recordPath(), JSON.stringify({ harness: 'omp', model: 'unic-smart', selected: true, session: FIXTURE.main.header.id }));
    const result = await host.handlers.before_subagent_spawn({ agent: 'feature-implementer', invocationKind: 'task', patterns: FIXTURE.spawn.event.spawnPatterns }, { ...main.context, model: SMART });
    expect(Object.keys(result).sort()).toEqual(['model', 'note']);
  });
});

// ── Owner isolation boundaries (single-slot record; same-session ownership only) ────────────
// Host-source facts these tests encode (omp 18.10.4 embedded bundle):
// - emitBeforeSubagentSpawn passes {type, agent, invocationKind, modelRole, patterns, spawnKey}
//   and honors a handler return {model, note} as modelOverride/modelRoute (block → preflight throw);
// - setModel appends model_change with its role argument and persists only with {persist:true};
// - extension events include session_start/session_switch/session_branch; there is NO
//   model_select extension event, so the active model at the next observation is the only host
//   signal of an explicit post-promotion user switch.
describe("record ownership: same-session observations only, child never writes, foreign records ignored", () => {
  const seedRecord = (over = {}) => {
    fs.mkdirSync(path.join(root, ".ukit/storage/cache"), { recursive: true });
    const rec = { harness: "omp", ts: "2026-10-18T17:28:43.915Z", model: "unic-smart", selected: true, role: "slow", reason: "fresh-session-default-role", ...over };
    fs.writeFileSync(recordPath(), JSON.stringify(rec) + "\n");
    return rec;
  };
  it("two mains: the resumed B preserves the live A record and gets NO pin; the owner A still pins", async () => {
    seedRecord({ session: "main-a" });
    const host = makeHost();
    host.pi.setModel = vi.fn(async () => true);
    const b = host.session({ header: { id: "main-b" }, entriesAtSessionStart: [{ type: "message" }] });
    await host.handlers.session_start({ type: "session_start" }, b.context);
    expect(host.pi.setModel).not.toHaveBeenCalled();
    expect(record()).toMatchObject({ selected: true, session: "main-a" }); // preserved, not erased
    const spawnB = await host.handlers.before_subagent_spawn(
      { type: "before_subagent_spawn", agent: "feature-implementer", invocationKind: "task", patterns: ["unic/unic-smart:medium"] },
      b.context,
    );
    expect(spawnB).toBeUndefined(); // foreign record: no inherited pin, no write
    expect(record()).toMatchObject({ selected: true, session: "main-a" });
    const a = host.session({ header: { id: "main-a" }, entriesAtSessionStart: [{ type: "model_change", model: "unic/unic-smart" }] });
    const spawnA = await host.handlers.before_subagent_spawn(
      { type: "before_subagent_spawn", agent: "feature-implementer", invocationKind: "task", patterns: ["unic/unic-smart:medium"] },
      a.context,
    );
    expect(spawnA).toMatchObject({ model: "unic/unic-code" }); // owner match: pin lives
  });

  it("a legacy record with no session stamp is owned by nobody: no pin, no claim, untouched", async () => {
    seedRecord();
    const onDisk = JSON.parse(fs.readFileSync(recordPath(), "utf8"));
    delete onDisk.session;
    fs.writeFileSync(recordPath(), JSON.stringify(onDisk) + "\n");
    const host = makeHost();
    const a = host.session({ header: { id: "main-a" }, entriesAtSessionStart: [{ type: "model_change", model: "unic/unic-smart" }] });
    expect(await host.handlers.before_subagent_spawn(
      { type: "before_subagent_spawn", agent: "feature-implementer", invocationKind: "task", patterns: ["unic/unic-smart:medium"] },
      a.context,
    )).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(recordPath(), "utf8")).session).toBeUndefined(); // never claimed
  });
  it("a same-owner switch observed at spawn corrects the record and skips the pin", async () => {
    seedRecord({ session: "main-a" });
    const host = makeHost();
    const a = host.session({ header: { id: "main-a" }, entriesAtSessionStart: [{ type: "model_change", model: "unic/unic-lite" }] });
    expect(await host.handlers.before_subagent_spawn(
      { type: "before_subagent_spawn", agent: "feature-implementer", invocationKind: "task", patterns: ["unic/unic-lite"] },
      a.context,
    )).toBeUndefined();
    expect(record()).toMatchObject({
      selected: false, model: "unic-lite", reason: "observed-active-model-changed",
      observedVia: "before_subagent_spawn", session: "main-a",
    });
  });

  it("a same-owner switch observed at a resumed session_start corrects the stale record", async () => {
    seedRecord({ session: "main-a" });
    const host = makeHost();
    host.pi.setModel = vi.fn(async () => true);
    const a = host.session({ header: { id: "main-a" }, entriesAtSessionStart: [{ type: "model_change", model: "unic/unic-lite" }, { type: "message" }] });
    await host.handlers.session_start({ type: "session_start" }, a.context);
    expect(host.pi.setModel).not.toHaveBeenCalled(); // resumed: initialization never re-fires
    expect(record()).toMatchObject({
      selected: false, model: "unic-lite", reason: "observed-active-model-changed",
      observedVia: "resumed-session", session: "main-a",
    });
  });
});
// ── session_switch is observation-only: it can NEVER re-promote ─────────────────────────────
describe("session_switch: observation-only lane (no promotion, no context chain)", () => {
  it("a fresh main reached via session_switch is observed, never promoted; a resumed main refreshes; no exec", async () => {
    const host = makeHost();
    const fresh = host.session({ ...FIXTURE.main });
    const setModel = vi.fn(async (model) => { fresh.state.model = model; return true; });
    host.pi.setModel = setModel;
    await host.handlers.session_switch({ type: "session_switch" }, fresh.context);
    expect(fresh.state.model).toBe(CODE); // UNCHANGED — initialization is exclusive to session_start
    expect(setModel).not.toHaveBeenCalled();
    expect(fs.existsSync(recordPath())).toBe(false); // absent slot: no observation write

    // owner promotion via the legitimate lane, then a user switch observed on the next switch
    await host.handlers.session_start({ type: "session_start" }, fresh.context);
    expect(fresh.state.model).toBe(SMART);
    expect(record()).toMatchObject({ selected: true, model: "unic-smart", session: FIXTURE.main.header.id });
    const switched = host.session({ ...FIXTURE.main, entriesAtSessionStart: [{ type: "model_change", model: "unic/unic-lite" }, { type: "message" }] });
    await host.handlers.session_switch({ type: "session_switch" }, switched.context);
    expect(setModel).toHaveBeenCalledTimes(1);
    expect(record()).toMatchObject({ selected: false, model: "unic-lite", reason: "observed-active-model-changed", observedVia: "session_switch" });
    // guard-only: the context chain ran only for the legitimate session_start
    expect(host.execCalls).toHaveLength(1);
  });
  it("second switch regression: after smart-to-code, a later code-to-smart refreshes again and never re-arms the pin", async () => {
    const host = makeHost();
    host.pi.setModel = vi.fn(async () => true);
    const main = host.session(FIXTURE.main);
    await host.handlers.session_start({ type: "session_start" }, main.context); // promoted: smart, selected
    main.state.model = CODE;
    await host.handlers.before_agent_start({ type: "before_agent_start", prompt: "p1" }, main.context); // observed: code
    expect(record()).toMatchObject({ selected: false, model: "unic-code", observedVia: "before_agent_start" });
    main.state.model = SMART;
    await host.handlers.session_switch({ type: "session_switch" }, main.context); // observed again: smart
    expect(record()).toMatchObject({ selected: false, model: "unic-smart", reason: "observed-active-model-changed", observedVia: "session_switch" });
    expect(host.pi.setModel).toHaveBeenCalledTimes(1); // never re-promoted by observation
    // and the record shape cannot re-arm the pin: selected stays false at spawn time
    const spawn = await host.handlers.before_subagent_spawn(
      { type: "before_subagent_spawn", agent: "feature-implementer", invocationKind: "task", patterns: ["unic/unic-smart:medium"] },
      main.context,
    );
    expect(spawn).toBeUndefined(); // selected:false → host inheritance semantics apply
  });

  it("observation explicitly skips a child session: no write, no claim", async () => {
    fs.mkdirSync(path.join(root, ".ukit/storage/cache"), { recursive: true });
    fs.writeFileSync(recordPath(), JSON.stringify({ harness: "omp", model: "unic-smart", selected: true, role: "slow", session: "main-a" }) + "\n");
    const host = makeHost();
    const child = host.session({ ...FIXTURE.worker });
    await host.handlers.before_agent_start({ type: "before_agent_start", prompt: "worker prompt" }, child.context);
    expect(JSON.parse(fs.readFileSync(recordPath(), "utf8"))).toMatchObject({ selected: true, session: "main-a" }); // untouched
  });

  it("documented limit: a fresh session explicitly launched on the default-role model is indistinguishable from the role default (host exposes no explicit flag) and IS promoted at session_start", async () => {
    const host = makeHost();
    const explicit = host.session(FIXTURE.main);
    host.pi.setModel = vi.fn(async (model) => { explicit.state.model = model; return true; });
    // session_start returns the context-chain result, not the model decision — assert via the
    // host effects (setModel applied + recorded), which is what the run shows.
    await host.handlers.session_start({ type: "session_start" }, explicit.context);
    expect(explicit.state.model).toBe(SMART);
    expect(host.pi.setModel).toHaveBeenCalledTimes(1);
    expect(record()).toMatchObject({ selected: true, model: "unic-smart" });
  });
});