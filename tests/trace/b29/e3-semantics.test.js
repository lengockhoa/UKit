// @test-size medium
// b29 lane E3 semantics rows over the real runtime state files. [e3-19-058] authoritative ledger state + telemetry
// ownership: invalid input is rejected without touching the ledger, a task-owned receipt naming another task is
// rejected, and the emitted outcome verdict is derived from the authoritative receipt (success -> VERIFIED, failure
// -> FAILED, never upgraded). [e3-12-180] owner-turn/no-progress regression: a new owner turn starts a fresh
// continuation budget, a same-prompt router re-key keeps counting, evidence-free continuations grow noProgressCount.
// [e3-19-194] authentic owner events (mission journal prompts) and gate observations (verify.run evidence) keep their
// per-host engine/platform stamps instead of being flattened. [e3-10-072] safe-patch keeps the supported platform
// differences at the executed scope (CRLF + BOM bytes preserved), refuses a stale attempt and an out-of-root target,
// and stamps the receipt with the engine it ran in. Cases: 4.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { mkRoot, cleanRoots, cliAs, events, missionOf } from '../b25/_e-helpers.js';
import { gitRepo, withEnv } from '../b28/_p-helpers.js';
import { recordLedgerEvent, incrementContinuation, readExecutionLedger } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordPrompt, listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const WORK = 'implement the export feature in src/export.js. Also add the import dialog in src/import.js';
const PASSING = 'node -e "process.exit(0)"';
const ledgerDir = (root) => path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');

describe('b29 E3 semantics: authoritative state, owner turns, host stamps, safe-patch scope', () => {
  it('[e3-19-058] invalid input and foreign-task receipts are rejected without corrupting the ledger; the outcome verdict is derived from the authoritative receipt', async () => {
    const root = mkRoot();
    const payload = { session_id: 'sx' };
    const rejected = await recordLedgerEvent({ type: 'bogus' }, { projectRoot: root, payload });
    expect(rejected).toMatchObject({ rejected: true, reason: 'invalid-event' });
    expect(fs.existsSync(ledgerDir(root))).toBe(false); // no authoritative state was created by invalid input

    const wr = await recordLedgerEvent({ type: 'receipt', receipt: { kind: 'write', success: true, toolUseId: 'w1', command: 'write src/a.js' } }, { projectRoot: root, payload, harness: 'codex' });
    expect(wr.committed).toBe(true);
    expect(wr.value?.outcome).toMatchObject({ verdict: 'VERIFIED', source: 'receipt-write' }); // telemetry derived from the state
    const fr = await recordLedgerEvent({ type: 'receipt', receipt: { kind: 'verification', success: false, exitCode: 2, toolUseId: 'v1', command: 'yarn test' } }, { projectRoot: root, payload, harness: 'codex' });
    expect(fr.committed).toBe(true);
    expect(fr.value?.outcome).toMatchObject({ verdict: 'FAILED' }); // a failure is never reported as success

    const ledFile = path.join(ledgerDir(root), fs.readdirSync(ledgerDir(root))[0]);
    const before = fs.readFileSync(ledFile, 'utf8');
    const mismatch = await recordLedgerEvent({ type: 'receipt', receipt: { kind: 'write', success: true, toolUseId: 'w2', command: 'write src/b.js', taskInstanceId: 'T-other' } }, { projectRoot: root, payload, harness: 'codex' });
    expect(mismatch).toMatchObject({ rejected: true, reason: 'receipt-task-mismatch' });
    expect(JSON.parse(fs.readFileSync(ledFile, 'utf8')).receipts).toHaveLength(2); // the rejected receipt never landed
    expect(fs.readFileSync(ledFile, 'utf8')).toBe(before);
  });

  it('[e3-12-180] owner-turn and no-progress input semantics: a new owner turn resets the continuation budget, a same-prompt router re-key keeps counting, evidence-free continuations grow the no-progress streak', async () => {
    const root = mkRoot();
    const payload = { session_id: 'sy' };
    // the route state is the product's own router record; the real Stop-hook caller derives the keys from it
    const stateFile = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
    const route = (promptText, requestKey) => {
      fs.mkdirSync(path.dirname(stateFile), { recursive: true });
      fs.writeFileSync(stateFile, JSON.stringify({ sessionId: 'sy', requestKey, routingContext: { lastExplicitUserPromptText: promptText } }));
    };
    const { evidencePromptKey } = await import('../../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const drive = async () => {
      const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      return incrementContinuation(root, payload, null, state.requestKey, evidencePromptKey(state));
    };
    route('owner prompt: build the export feature', 'rk1');
    await drive();
    await drive();
    let led = await readExecutionLedger(root, payload);
    expect(led).toMatchObject({ continuationCount: 2, noProgressCount: 1 }); // no banked evidence -> streak grows
    // a router re-key within the same owner turn (same prompt text) keeps counting
    route('owner prompt: build the export feature', 'rk2');
    await drive();
    led = await readExecutionLedger(root, payload);
    expect(led.continuationCount).toBe(3);
    expect(led.noProgressCount).toBe(2);
    // a NEW owner turn (new prompt) starts a fresh budget: the old count never suppresses new work
    route('owner prompt: now add the import dialog', 'rk3');
    await drive();
    led = await readExecutionLedger(root, payload);
    expect(led.continuationCount).toBe(1);
    // the streak itself stays readable for the liveness breaker (never silently reset by a re-key)
    expect(led.noProgressCount).toBeGreaterThan(0);
  });

  it('[e3-19-194] owner events and gate observations keep their per-host engine and the real platform', async () => {
    const root = mkRoot();
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'h1' });
    await recordPrompt({ projectRoot: root, missionId, sessionKey: 'h1', text: 'owner turn in omp', engine: 'omp' });
    await recordPrompt({ projectRoot: root, missionId, sessionKey: 'h2', text: 'owner turn in codex', engine: 'codex' });
    const prompts = listPrompts(root, missionId);
    expect(prompts.map((p) => p.engine)).toEqual(['omp', 'codex']); // host differences preserved, not flattened
    expect(prompts.map((p) => p.sessionKey)).toEqual(['h1', 'h2']);

    gitRepo(root);
    const cli = cliAs(root, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    await withEnv({ UKIT_HARNESS: 'omp' }, async () => {
      expect((await cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    });
    const gate = events(root, 'verify.run')[0];
    expect(gate.data.producer.engine).toBe('omp'); // the gate observation carries the engine it ran in
    expect(gate.data.env.platform).toBe(process.platform); // the real host platform, recorded not guessed
    await withEnv({ UKIT_HARNESS: 'codex' }, async () => {
      expect((await cli('verify', 'AC-2', 'test', PASSING, '--run')).out).toContain('verified AC-2');
    });
    const gate2 = events(root, 'verify.run')[1];
    expect(gate2.data.producer.engine).toBe('codex');
    expect(gate.data.producer.engine).not.toBe(gate2.data.producer.engine);
    expect(missionOf(root)).toBe(missionId); // both gates observed in the same authoritative mission state
  });

  it('[e3-10-072] safe-patch preserves CRLF+BOM bytes at the executed scope, refuses a stale attempt and an out-of-root target, and stamps the receipt with its engine', async () => {
    const root = mkRoot();
    const crlfBody = '﻿const a = 1;\r\nconst b = 2;\r\n';
    const crlf = path.join(root, 'win-authored.js');
    fs.writeFileSync(crlf, crlfBody);
    const lf = path.join(root, 'unix.js');
    fs.writeFileSync(lf, 'const c = 3;\n');
    const other = mkRoot();
    const outside = path.join(other, 'outside.txt');
    fs.writeFileSync(outside, 'secret\n');

    const sha = crypto.createHash('sha256').update(fs.readFileSync(crlf)).digest('hex');
    // a stale attempt (file changed since the caller read it) refuses before writing
    await expect(applySafePatch({ projectRoot: root, filePath: 'win-authored.js', anchor: 'const b', oldString: 'const a = 1;', newString: 'const a = 2;', expectSha: 'deadbeef' }))
      .rejects.toThrow('Stale snapshot');
    expect(fs.readFileSync(crlf, 'utf8')).toBe(crlfBody);
    // a target outside the project root is refused (trusted scope only)
    await expect(applySafePatch({ projectRoot: root, filePath: outside, anchor: 'secret', oldString: 'secret', newString: 'x' }))
      .rejects.toThrow('Path escapes project root');
    expect(fs.readFileSync(outside, 'utf8')).toBe('secret\n');

    // the executed patch keeps the platform text profile of the file it touched
    const r = await withEnv({ UKIT_HARNESS: 'omp' }, () => applySafePatch({ projectRoot: root, filePath: 'win-authored.js', anchor: 'const b', oldString: 'const a = 1;', newString: 'const a = 2;', expectSha: sha }));
    expect(r).toMatchObject({ status: 'patched', file: 'win-authored.js' });
    expect(r.evidenceOwner.engine).toBe('omp'); // the receipt names the host it ran in
    expect(r.before.profile).toMatchObject({ newline: 'CRLF', hasBom: true });
    expect(r.after.profile).toMatchObject({ newline: 'CRLF', hasBom: true });
    expect(fs.readFileSync(crlf, 'utf8')).toBe('﻿const a = 2;\r\nconst b = 2;\r\n'); // CRLF + BOM preserved
    // the executed scope is exactly the anchored file: the sibling is untouched, and its own profile holds
    expect(fs.readFileSync(lf, 'utf8')).toBe('const c = 3;\n');
    const r2 = await withEnv({ UKIT_HARNESS: 'codex' }, () => applySafePatch({ projectRoot: root, filePath: 'unix.js', anchor: 'const c', oldString: 'const c = 3;', newString: 'const c = 4;' }));
    expect(r2.evidenceOwner.engine).toBe('codex');
    expect(r2.after.profile).toMatchObject({ newline: 'LF', hasBom: false });
    expect(fs.readFileSync(crlf, 'utf8')).toBe('﻿const a = 2;\r\nconst b = 2;\r\n');
  });
});
