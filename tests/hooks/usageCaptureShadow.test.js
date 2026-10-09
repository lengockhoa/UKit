import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MOD = pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/usage-capture.mjs')).href;
let root; let transcript; let mod;

const asst = (id, usage, extra = {}) => JSON.stringify({ type: 'assistant', message: { id, model: 'm-1', content: [{ type: 'text', text: 'SECRET PROMPT TEXT' }], usage, ...extra.message }, ...extra.top });
const setStage = (stage) => {
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify(stage ? { usageCapture: { stage } } : {}));
};
const logDir = () => path.join(root, '.ukit/storage/cache/usage-capture');
const rows = () => {
  if (!fs.existsSync(logDir())) return [];
  return fs.readdirSync(logDir()).filter((f) => f.endsWith('.jsonl'))
    .flatMap((f) => fs.readFileSync(path.join(logDir(), f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)));
};
const run = (extra = {}) => mod.captureUsageShadow({ projectRoot: root, payload: { session_id: 's1', transcript_path: transcript }, ...extra });

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'usagecap-'));
  transcript = path.join(root, 't.jsonl');
  mod = await import(MOD);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('usage capture shadow', () => {
  it('OFF (default and explicit) emits nothing', async () => {
    fs.writeFileSync(transcript, `${asst('a', { input_tokens: 1, cache_read_input_tokens: 5 })}\n`);
    expect((await run()).stage).toBe('off');
    setStage('off'); await run(); setStage('default'); await run();
    expect(fs.existsSync(logDir())).toBe(false);
  });

  it('SHADOW writes valid metadata; absent is not a miss; explicit zero kept; malformed invalid', async () => {
    setStage('shadow');
    fs.writeFileSync(transcript, [
      asst('pos', { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 9, cache_creation_input_tokens: 3 }),
      asst('zero', { input_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }),
      asst('abs', { input_tokens: 1, output_tokens: 1 }),
      asst('bad', { input_tokens: 1, cache_read_input_tokens: 'x' }),
    ].join('\n') + '\n');
    await run();
    const by = Object.fromEntries(rows().map((r) => [r.messageId, r]));
    expect(by.pos.cacheMetadataStatus).toBe('present_positive');
    expect(by.zero.cacheMetadataStatus).toBe('present_zero');
    expect(by.zero.cacheReadTokens).toBe(0);
    expect(by.abs.cacheMetadataStatus).toBe('absent');
    expect(by.abs.cacheReadTokens).toBeNull();
    expect(by.bad.cacheMetadataStatus).toBe('invalid');
  });

  it('provider/gateway UNKNOWN-by-default; explicit keys only; no model-name inference; no secrets/prompt', async () => {
    setStage('shadow');
    fs.writeFileSync(transcript, [
      asst('p0', { input_tokens: 1 }, { message: { model: 'deepseek/deepseek-v4.1-flash' } }),
      asst('p1', { input_tokens: 1 }, { message: { provider: 'openrouter', credentialId: 'cred-LEAK' } }),
      asst('p2', { input_tokens: 1 }, { message: { provider: 'sk-abcdefgh12345' } }),
    ].join('\n') + '\n');
    await run();
    const raw = fs.readdirSync(logDir()).filter((f) => f.endsWith('.jsonl')).map((f) => fs.readFileSync(path.join(logDir(), f), 'utf8')).join('');
    const by = Object.fromEntries(rows().map((r) => [r.messageId, r]));
    expect(by.p0.providerId).toBeNull();
    expect(by.p0.provenance).toBe('HOST_TRANSCRIPT');
    expect(by.p1.providerId).toBe('openrouter');
    expect(by.p1.provenance).toBe('PROVIDER');
    expect(by.p2.providerId).toBeNull();
    expect(raw).not.toMatch(/SECRET PROMPT|cred-LEAK|sk-abcdefgh/);
  });

  it('incremental cursor: second Stop reads only new bytes; partial trailing line is deferred', async () => {
    setStage('shadow');
    fs.writeFileSync(transcript, `${asst('a', { input_tokens: 1 })}\n`);
    await run();
    fs.appendFileSync(transcript, `${asst('b', { input_tokens: 1 })}\n${asst('c', { input_tokens: 1 }).slice(0, 20)}`);
    const r2 = await run();
    expect(r2.rows).toBe(1);
    expect(r2.bytesRead).toBeLessThan(fs.statSync(transcript).size);
    fs.appendFileSync(transcript, `${asst('c', { input_tokens: 1 }).slice(20)}\n`);
    await run();
    expect(rows().map((r) => r.messageId).sort()).toEqual(['a', 'b', 'c']);
  });

  it('large transcript: bounded read', async () => {
    setStage('shadow');
    const filler = `${JSON.stringify({ type: 'user', message: { content: 'x'.repeat(2000) } })}\n`;
    fs.writeFileSync(transcript, filler.repeat(5000) + `${asst('tail', { input_tokens: 1 })}\n`);
    const r = await run();
    expect(r.bytesRead).toBeLessThanOrEqual(mod.MAX_READ_BYTES);
    expect(rows().map((x) => x.messageId)).toContain('tail');
  });

  it('concurrent captures keep every log line valid JSON', async () => {
    setStage('shadow');
    fs.writeFileSync(transcript, `${asst('a', { input_tokens: 1 })}\n`);
    await Promise.all(Array.from({ length: 8 }, () => run()));
    for (const r of rows()) expect(r.v).toBe(1);
  });

  it('crash safety: corrupt cursor, missing/garbage transcript never throw', async () => {
    setStage('shadow');
    fs.writeFileSync(transcript, `garbage\n${asst('a', { input_tokens: 1 })}\n{bad\n`);
    fs.mkdirSync(logDir(), { recursive: true });
    for (const f of ['x']) fs.writeFileSync(path.join(logDir(), `${f}.cursor.json`), '{{');
    await expect(run()).resolves.toBeTruthy();
    await expect(mod.captureUsageShadow({ projectRoot: root, payload: { transcript_path: '/nonexistent/t.jsonl' } })).resolves.toMatchObject({ skipped: 'error' });
    await expect(mod.captureUsageShadow({ projectRoot: root, payload: {} })).resolves.toMatchObject({ skipped: 'no-transcript-path' });
    expect(rows().map((r) => r.messageId)).toEqual(['a']);
  });

  it('log is size-bounded via rotation', async () => {
    setStage('shadow');
    for (let i = 0; i < 40; i += 1) {
      const lines = Array.from({ length: 150 }, (_, j) => asst(`m${i}-${j}`, { input_tokens: 1, cache_read_input_tokens: 1 })).join('\n');
      fs.appendFileSync(transcript, `${lines}\n`);
      await run();
    }
    for (const f of fs.readdirSync(logDir()).filter((n) => /\.jsonl(\.1)?$/.test(n))) {
      expect(fs.statSync(path.join(logDir(), f)).size).toBeLessThanOrEqual(mod.MAX_LOG_BYTES + 64 * 1024);
    }
  });

  it('unsupported engine (codex) is skipped explicitly, not errored', async () => {
    setStage('shadow');
    fs.writeFileSync(transcript, `${asst('a', { input_tokens: 1 })}\n`);
    expect(await run({ harness: 'codex' })).toMatchObject({ skipped: 'unsupported-engine', rows: 0 });
    expect(fs.existsSync(logDir())).toBe(false);
  });

  it('omp camelCase usage maps; module makes no network/LLM calls', async () => {
    const row = mod.buildUsageRow({ role: 'assistant', message: { usage: { input: 1, output: 2, cacheRead: 4, cacheWrite: 0 }, provider: 'x-prov' } }, { harness: 'omp' });
    expect(row).toMatchObject({ cacheReadStatus: 'present_positive', cacheWriteStatus: 'present_zero', providerId: 'x-prov' });
    const src = fs.readFileSync('template_project/.claude/ukit/runtime/usage-capture.mjs', 'utf8');
    expect(src).not.toMatch(/fetch\(|node:https?|node:net|child_process/);
  });

  it('stop-coordinator wiring: OFF leaves stop result unchanged and no files', async () => {
    const { runStopCoordinator } = await import(pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/stop-coordinator.mjs')).href);
    fs.writeFileSync(transcript, `${asst('a', { input_tokens: 1 })}\n`);
    setStage('off');
    const off = await runStopCoordinator({ projectRoot: root, payload: { hook_event_name: 'Stop', session_id: 'w1', transcript_path: transcript } });
    expect(fs.existsSync(logDir())).toBe(false);
    setStage('shadow');
    const on = await runStopCoordinator({ projectRoot: root, payload: { hook_event_name: 'Stop', session_id: 'w2', transcript_path: transcript } });
    expect(on.merged?.decision ?? null).toBe(off.merged?.decision ?? null);
    expect(rows().length).toBe(1);
  });
});
