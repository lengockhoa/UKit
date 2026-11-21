// WP-R1 hooks: StopFailure + PostCompact. Advisor case numbers in titles.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook as stopFailure, EVENTS_MAX_BYTES } from '../../template_project/.claude/hooks/stop-failure-rescue.mjs';
import { runHook as postCompact } from '../../template_project/.claude/hooks/post-compact-observe.mjs';
import { readState } from '../../template_project/.claude/ukit/runtime/rescue/recovery-state.mjs';
import { loadFixtures, FAKE_KEY } from './helpers.js';

const F = loadFixtures();
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'rescue-h-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const eventsFile = () => path.join(root, '.ukit/storage/rescue/events.jsonl');
const events = () => fs.readFileSync(eventsFile(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

describe('stop-failure-rescue', () => {
  it('case 3: incident -> code 0, stderr notice, redacted event, state advances', async () => {
    const r = await stopFailure({ projectRoot: root, payload: { ...F.incident, session_id: 's' } });
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/UKit rescue: context overflow detected \(class 3/);
    const [e] = events();
    expect(e).toMatchObject({ type: 'STOP_FAILURE', cls: 3, action: 'rollover' });
    expect(e.fingerprint).toMatch(/^[0-9a-f]{40}$/);
    expect((await readState({ root })).state).toBe('COMPACT_FAILED');
  });
  it('case 3: deterministic repeat is bounded by the breaker', async () => {
    for (let i = 0; i < 8; i += 1) {
      await stopFailure({ projectRoot: root, payload: { ...F.incident, session_id: 's', turn_id: i } });
    }
    const st = await readState({ root });
    const fp = events()[0].fingerprint;
    expect(st.breaker[fp].attempts).toBeLessThanOrEqual(2);
    expect(st.breaker[fp].openUntil).toBeGreaterThan(Date.now());
  });
  it('duplicate hook event is deduped in state', async () => {
    const p = { ...F.incident, session_id: 's', turn_id: 1 };
    await stopFailure({ projectRoot: root, payload: p });
    const v = (await readState({ root })).version;
    await stopFailure({ projectRoot: root, payload: p });
    expect((await readState({ root })).version).toBe(v);
  });
  it('auth error -> BLOCKED, no stderr notice', async () => {
    const r = await stopFailure({ projectRoot: root, payload: { ...F.auth, session_id: 's' } });
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect((await readState({ root })).state).toBe('BLOCKED');
  });
  it('rate limit -> wait: silent', async () => {
    const r = await stopFailure({ projectRoot: root, payload: { ...F.rateLimit, session_id: 's' } });
    expect(r).toMatchObject({ code: 0, stderr: '' });
  });
  it('events carry no secrets or prompt text', async () => {
    await stopFailure({ projectRoot: root, payload: { ...F.secretLeak, last_assistant_message: 'SECRET PROMPT TEXT', session_id: 's' } });
    const raw = fs.readFileSync(eventsFile(), 'utf8');
    expect(raw).not.toContain(FAKE_KEY);
    expect(raw).not.toContain('SECRET PROMPT TEXT');
  });
  it('rotates events.jsonl at 1 MiB', async () => {
    const dir = path.dirname(eventsFile());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(eventsFile(), 'x'.repeat(EVENTS_MAX_BYTES + 1));
    await stopFailure({ projectRoot: root, payload: { ...F.rateLimit, session_id: 's' } });
    expect(fs.existsSync(`${eventsFile()}.1`)).toBe(true);
    expect(fs.statSync(eventsFile()).size).toBeLessThan(EVENTS_MAX_BYTES);
  });
  it('never throws on garbage payloads', async () => {
    expect((await stopFailure({ projectRoot: root, payload: null })).code).toBe(0);
    expect((await stopFailure({})).code).toBe(0);
  });
});

describe('post-compact-observe', () => {
  it('case 1: successful compaction recorded, summary text never stored', async () => {
    const r = await postCompact({ projectRoot: root, payload: { trigger: 'auto', compact_summary: 'S'.repeat(500) } });
    expect(r.code).toBe(0);
    const [e] = events();
    expect(e).toMatchObject({ type: 'COMPACT_SUCCEEDED', trigger: 'auto', summaryChars: 500 });
    expect(e.cls).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain('SSSS');
  });
  it('empty summary (<200 chars) flagged as class 11', async () => {
    await postCompact({ projectRoot: root, payload: { trigger: 'auto', compact_summary: 'short' } });
    expect(events()[0]).toMatchObject({ cls: 11, flag: 'empty-summary' });
  });
});
