import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const MOD = pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/usage-bridge.mjs')).href;
let root; let mod;
const storage = (...parts) => path.join(root, '.ukit', 'storage', ...parts);
const identity = (session) => crypto.createHash('sha256').update(session).digest('hex').slice(0, 20);
const capFile = (session) => path.join(storage('cache', 'usage-capture'), `${crypto.createHash('sha256').update(session).digest('hex').slice(0, 16)}.jsonl`);
const ledgerFile = (session) => path.join(storage('cache', 'exec-ledger'), `${session}.json`);
const setStage = (stage) => {
  fs.mkdirSync(storage(), { recursive: true });
  fs.writeFileSync(storage('config.json'), JSON.stringify(stage ? { usageCapture: { stage } } : {}));
};
const addCapture = (session, rows) => {
  fs.mkdirSync(path.dirname(capFile(session)), { recursive: true });
  fs.writeFileSync(capFile(session), rows.map((r) => JSON.stringify({ kind: 'usage', ...r })).join('\n') + '\n');
};
const coverage = () => {
  const file = storage('cache', 'usage-bridge', 'log.jsonl');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
};
const ledger = (session) => JSON.parse(fs.readFileSync(ledgerFile(session), 'utf8'));

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'usagebridge-'));
  mod = await import(MOD);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('usage-to-ledger bridge', () => {
  it('uses the ledger safe-segment session identity for unusual explicit ids', async () => {
    const session = 'session/unsafe'; const safeSession = 'session_unsafe'; setStage('shadow');
    fs.mkdirSync(path.dirname(ledgerFile(safeSession)), { recursive: true });
    fs.writeFileSync(ledgerFile(safeSession), JSON.stringify({ sessionKey: safeSession, requestKey: 'r' }));
    addCapture(session, [{ dedupeKey: 'row-safe', inputTokens: 2, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }]);
    expect(await mod.forwardUsageToLedger({ projectRoot: root, payload: { session_id: session } })).toEqual({ matched: true, rows: 1 });
    expect(ledger(safeSession).model.usage.totalTokens).toBe(3);
  });

  it('forwards only numeric host categories to the session ledger without transcript content', async () => {
    const session = 'session-a'; setStage('shadow');
    fs.mkdirSync(path.dirname(ledgerFile(session)), { recursive: true });
    fs.writeFileSync(ledgerFile(session), JSON.stringify({ sessionKey: session, requestKey: 'request-a', receipts: [], verdict: null }));
    addCapture(session, [
      { dedupeKey: 'row-1', model: 'model-a', providerId: 'provider-a', gatewayId: 'gw-a', inputTokens: 10, outputTokens: 3, cacheReadTokens: 2, cacheWriteTokens: 1, transcript: 'SECRET PROMPT' },
      { dedupeKey: 'row-2', model: null, providerId: null, gatewayId: null, inputTokens: 'bad', outputTokens: 4, cacheReadTokens: null, cacheWriteTokens: 1 },
    ]);
    const result = await mod.forwardUsageToLedger({ projectRoot: root, payload: { session_id: session } });
    expect(result).toEqual({ matched: true, rows: 2 });
    const saved = ledger(session);
    expect(saved.model.usage).toEqual({ source: 'PROVIDER', categories: { freshInput: 10, cacheRead: 2, cacheWrite: 2, output: 7 } });
    expect(saved.model.usage.totalTokens).toBeUndefined();
    expect(JSON.stringify(saved)).not.toContain('SECRET PROMPT');
    expect(coverage()).toContainEqual(expect.objectContaining({ kind: 'ok' }));
  });

  it('is a zero-work typed skip when stage is absent or off', async () => {
    const session = 'session-off';
    expect(await mod.forwardUsageToLedger({ projectRoot: root, payload: { session_id: session } })).toEqual({ skipped: 'stage_off' });
    setStage('off');
    expect(await mod.forwardUsageToLedger({ projectRoot: root, payload: { session_id: session } })).toEqual({ skipped: 'stage_off' });
    expect(fs.existsSync(storage('cache', 'usage-bridge'))).toBe(false);
  });

  it('records no-ledger-match without fabricating a ledger document', async () => {
    const session = 'session-missing'; setStage('shadow'); addCapture(session, [{ dedupeKey: 'row-x', inputTokens: 1 }]);
    expect(await mod.forwardUsageToLedger({ projectRoot: root, payload: { session_id: session } })).toEqual({ matched: false });
    expect(coverage()).toContainEqual(expect.objectContaining({ kind: 'coverage', reason: 'no-ledger-match' }));
    expect(fs.existsSync(storage('cache', 'exec-ledger'))).toBe(false);
  });

  it('types unreadable ledger as a skip and preserves existing ledger fields', async () => {
    const session = 'session-corrupt'; setStage('shadow'); addCapture(session, [{ dedupeKey: 'row-x', inputTokens: 1 }]);
    fs.mkdirSync(path.dirname(ledgerFile(session)), { recursive: true }); fs.writeFileSync(ledgerFile(session), '{bad');
    expect(await mod.forwardUsageToLedger({ projectRoot: root, payload: { session_id: session } })).toEqual({ skipped: 'ledger-unreadable' });
    expect(fs.readFileSync(ledgerFile(session), 'utf8')).toBe('{bad');
  });

  it('does not duplicate categories across concurrent calls and only sums complete parts', async () => {
    const session = 'session-concurrent'; setStage('shadow');
    fs.mkdirSync(path.dirname(ledgerFile(session)), { recursive: true });
    fs.writeFileSync(ledgerFile(session), JSON.stringify({ sessionKey: session, requestKey: 'r', receipts: [{ id: 1 }], verdict: 'kept', updatedAt: 1 }));
    addCapture(session, [
      { dedupeKey: 'row-a', inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4 },
      { dedupeKey: 'row-b', inputTokens: 5, outputTokens: 6, cacheReadTokens: null, cacheWriteTokens: 8 },
    ]);
    await Promise.all([1, 2].map(() => mod.forwardUsageToLedger({ projectRoot: root, payload: { session_id: session } })));
    const saved = ledger(session);
    expect(saved.model.usage.categories).toEqual({ freshInput: 6, cacheRead: 3, cacheWrite: 12, output: 8 });
    expect(saved.model.usage.totalTokens).toBeUndefined();
    expect(saved.receipts).toEqual([{ id: 1 }]); expect(saved.verdict).toBe('kept'); expect(saved.updatedAt).toBeGreaterThan(1);
  });
});
