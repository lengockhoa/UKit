// @test-size medium
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { deriveVerificationPlan } from '../../template_project/.claude/ukit/index/verification-plan.mjs';

afterEach(cleanRoots);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const write = (c, rel, body) => { const p = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };
const SRC = 'crates/core/src/parser.rs';

// The proof being invalidated is the REAL cargo command the verification plan engine dispatches for the changed file.
async function cargoCommand(c) {
  write(c, 'Cargo.toml', '[workspace]\nmembers = ["crates/*"]\n');
  write(c, 'crates/core/Cargo.toml', '[package]\nname = "core-lib"\nversion = "0.1.0"\n');
  write(c, SRC, 'pub fn parse() {}\n');
  const plan = await deriveVerificationPlan({ rootDir: c.projectRoot, targetFile: SRC, taskType: 'simple', uvePlan: undefined, resolveContext: async () => ({ taskType: 'simple', relatedTests: [] }) });
  return plan.commands[0];
}
async function record(c, ev, acId) {
  const g = await loadGraph(c);
  const ok = g.recordEvidence(acId, ev);
  await persistGraph(g, c);
  return ok;
}

describe('V5-06 evidence of a cargo dispatch is invalidated by candidate, requirement and environment change', () => {
  async function one() {
    const c = await setup('s1');
    const cmd = await cargoCommand(c);
    await feed(c, 'Fix the parser bug in crates/core/src/parser.rs.');
    const g = await loadGraph(c);
    c.ac = Object.values(g.state.acs)[0];
    c.req = Object.values(g.state.reqs)[0];
    c.cmd = cmd;
    return c;
  }

  // supporting V5-06 cargo evidence (not a ledger claim)
  it('the proof ref is the cargo command the plan engine dispatched, and unchanged inputs keep it valid', async () => {
    const c = await one();
    expect(c.cmd).toBe('cargo test -p core-lib parser');
    expect(await record(c, { kind: 'test', ref: c.cmd, files: [SRC] }, c.ac.id)).toBe(true);
    const r = await check(c);
    expect(r.stale).toEqual([]);
    expect(r.verdict).toBe('closable');
  });

  // supporting V5-06 cargo evidence (not a ledger claim)
  it('a candidate change reopens the cargo proof with reason candidate-changed', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: c.cmd, candidate: { head: 'aaaa', dirtySha: 'bbbb' } }, c.ac.id);
    const r = await check(c);
    expect(r.stale).toEqual([{ id: c.req.id, files: [], reason: 'candidate-changed' }]);
    expect(r.verdict).toBe('not-closable');
  });

  // supporting V5-06 cargo evidence (not a ledger claim)
  it('editing the cargo source the proof was hashed from names that file as the invalidator', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: c.cmd, files: [SRC] }, c.ac.id);
    write(c, SRC, 'pub fn parse() { /* changed */ }\n');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: c.req.id, files: [SRC] }]);
    expect(r.verdict).toBe('not-closable');
  });

  // supporting V5-06 cargo evidence (not a ledger claim)
  it('an environment change reopens the cargo proof with reason environment-changed', async () => {
    const c = await one();
    await record(c, { kind: 'test', ref: c.cmd, candidate: { head: null, dirtySha: null }, env: { platform: 'plan9', arch: 'riscv' } }, c.ac.id);
    expect((await check(c)).stale).toEqual([{ id: c.req.id, reason: 'environment-changed', files: [] }]);
  });

  // supporting V5-06 cargo evidence (not a ledger claim)
  it('a requirement change after the cargo proof marks the AC stale and the requirement unverified', async () => {
    const c = await setup('s1');
    const cmd = await cargoCommand(c);
    const send = (prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: 's1', ukit_harness: 'codex' } });
    await send('Add a cargo feature flag to the core crate.\nAdd a parser benchmark to the core crate.');
    const ac = Object.values((await loadGraph(c)).state.acs)[0];
    await record(c, { kind: 'test', ref: cmd, candidate: { head: null, dirtySha: null } }, ac.id);
    expect((await check(c)).stale).toEqual([]);
    await send('Update the cargo feature flag on the core crate to be default-off.');
    const r = await check(c);
    expect((await loadGraph(c)).state.acs[ac.id].status).toBe('stale');
    expect(r.verdict).toBe('not-closable');
  });
});

describe('V5-06 cargo evidence keeps requirement, scope and provenance references', () => {
  async function two() {
    const c = await setup('s1');
    const cmd = await cargoCommand(c);
    await feed(c, 'Fix the parser bug in crates/core/src/parser.rs.');
    const g = await loadGraph(c);
    c.ac = Object.values(g.state.acs)[0];
    c.req = Object.values(g.state.reqs)[0];
    c.cmd = cmd;
    await record(c, { kind: 'test', ref: cmd, jobId: 'job-cargo', worktree: '/wt/a', files: [SRC], env: { platform: 'linux', arch: 'x64' } }, c.ac.id);
    await record(c, { kind: 'receipt', ref: 'cargo clippy -p core-lib', jobId: 'job-lint', worktree: '/wt/b', env: { platform: 'darwin', arch: 'arm64' } }, c.ac.id);
    c.ev = (await loadGraph(c)).state.acs[c.ac.id].evidence;
    return c;
  }

  // supporting V5-06 cargo evidence (not a ledger claim)
  it('cargo evidence stays bound to the requirement, task, mission and task revision it was produced for', async () => {
    const c = await two();
    const ac = (await loadGraph(c)).state.acs[c.ac.id];
    expect(ac.reqId).toBe(c.req.id);
    for (const e of c.ev) expect(e).toMatchObject({ taskId: ac.taskId, taskRevision: 1, missionId: c.missionId });
    // a receipt minted for another task or mission is refused instead of silently re-bound to this requirement
    const g = await loadGraph(c);
    expect(g.recordEvidence(c.ac.id, { kind: 'test', ref: 'cargo test --other', taskId: 'T-foreign' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-task');
    expect(g.recordEvidence(c.ac.id, { kind: 'test', ref: 'cargo test --other2', missionId: 'm-foreign' })).toBe(false);
    expect(g.lastRejection).toBe('foreign-mission');
  });

  // supporting V5-06 cargo evidence (not a ledger claim)
  it('two cargo checks keep distinct job, worktree, host and artifact provenance on the same requirement', async () => {
    const c = await two();
    const [test, lint] = c.ev;
    expect(test).toMatchObject({ ref: c.cmd, jobId: 'job-cargo', worktree: '/wt/a', env: { platform: 'linux', arch: 'x64' }, files: [SRC] });
    expect(test.hashes[SRC]).toMatch(/^[0-9a-f]{40}$/);
    expect(lint).toMatchObject({ ref: 'cargo clippy -p core-lib', jobId: 'job-lint', worktree: '/wt/b', env: { platform: 'darwin', arch: 'arm64' } });
    expect(lint.files).toBeUndefined();
  });
});
