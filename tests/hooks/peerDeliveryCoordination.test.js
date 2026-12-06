import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const SKILL_ROUTER_HOOK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'hooks',
  'skill-router.sh',
);
const ROUTE_CATALOG_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'route-catalog.mjs',
);

// Real peer chain (session 00d692c1, 2026-11-02T15:40Z): a "Plan" agent message
// was queued mid-turn, absorbed by the host, delivered as a UserPromptSubmit
// prompt, and the router minted task-fecbc3c5a218dc7fda4f204b1d3f4784 from it.
const PEER_BODY = [
  '<agent-message from="ac497e17e2cc21d4b">',
  'Concrete option: per-project SQLite DB, single table with fixed-size hashes.',
  'BEGIN IMMEDIATE + bounded busy_timeout; within transaction delete expired rows.',
  'COMMIT before returning verdict. Set fixed retention e.g. 24h.',
  '</agent-message>',
].join('\n');

const COMMAND_UUID = 'f559bc20-275f-463f-b502-c8ff73c93233';
const DELIVERY_ID = '3453de88-b472-481f-8f4b-e343f5a81e57';
const SESSION_ID = '00d692c1-test';

let tmpDir;
let transcriptPath;
let statePath;

function jsonl(...entries) {
  return entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

function peerDeliveryRecords({ originKind = 'peer' } = {}) {
  return [
    { type: 'queue-operation', operation: 'enqueue', timestamp: '2026-11-02T15:40:46.822Z', sessionId: SESSION_ID, content: PEER_BODY },
    {
      type: 'queue-operation', operation: 'remove', reason: 'absorbed_mid_turn',
      timestamp: '2026-11-02T15:40:48.753Z', sessionId: SESSION_ID,
      content: PEER_BODY, reason2: undefined, commandUuid: COMMAND_UUID, deliveryId: DELIVERY_ID,
    },
    {
      type: 'attachment', uuid: '54a06023', timestamp: '2026-11-02T15:40:46.822Z', isSidechain: false, sessionId: SESSION_ID,
      attachment: {
        type: 'queued_command', prompt: PEER_BODY, source_uuid: COMMAND_UUID, delivery_id: DELIVERY_ID,
        commandMode: 'prompt', isMeta: true,
        origin: { kind: originKind, from: 'ac497e17e2cc21d4b', senderTaskId: 'ac497e17e2cc21d4b', name: 'Plan', body: PEER_BODY },
      },
    },
  ];
}

async function writeTranscript(entries) {
  await fs.writeFile(transcriptPath, jsonl(...entries), 'utf8');
}

function runHook(input) {
  return execFileSync(SKILL_ROUTER_HOOK, [], {
    cwd: tmpDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    input: JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 60000,
  });
}

async function stateAfter() {
  try {
    return JSON.parse(await fs.readFile(statePath, 'utf8'));
  } catch {
    return null;
  }
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-peer-delivery-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index'), { recursive: true });
  await fs.copyFile(ROUTE_CATALOG_TEMPLATE, path.join(tmpDir, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  await fs.copyFile(path.join(path.dirname(ROUTE_CATALOG_TEMPLATE), 'lane-signals.mjs'), path.join(tmpDir, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  transcriptPath = path.join(tmpDir, 'transcript.jsonl');
  statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('peer agent-message delivery must not mint a task', () => {
  it('does not route or mint a taskInstanceId when the host delivered a queued peer agent-message', async () => {
    // Transcript tail exactly like the real event: an owner prompt, then the
    // host's consumed delivery record + queued_command attachment (origin peer).
    await writeTranscript([
      { type: 'user', uuid: 'u1', isSidechain: false, timestamp: '2026-11-02T15:38:00.000Z', message: { role: 'user', content: 'Ship the release candidate' } },
      { type: 'assistant', uuid: 'a1', timestamp: '2026-11-02T15:38:05.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } },
      ...peerDeliveryRecords(),
    ]);

    const output = runHook({
      prompt: PEER_BODY,
      session_id: SESSION_ID,
      transcript_path: transcriptPath,
      hook_event_name: 'UserPromptSubmit',
    });

    expect(output).not.toContain('[ukit-skill-router] Route:');
    expect(await stateAfter()).toBeNull();
  });

  it('cross-session deliveries remain coordination turns (existing exemption intact)', async () => {
    const cross = `<cross-session-message from="other-session">\nstatus note\n</cross-session-message>`;
    await writeTranscript([
      { type: 'user', uuid: 'u1', isSidechain: false, timestamp: '2026-11-02T15:38:00.000Z', message: { role: 'user', content: 'Ship the release candidate' } },
      { type: 'queue-operation', operation: 'remove', reason: 'absorbed_mid_turn', timestamp: '2026-11-02T15:40:48.753Z', sessionId: SESSION_ID, content: cross, commandUuid: COMMAND_UUID, deliveryId: DELIVERY_ID },
      { type: 'attachment', uuid: '54a06023', timestamp: '2026-11-02T15:40:46.822Z', isSidechain: false, attachment: { type: 'queued_command', prompt: cross, source_uuid: COMMAND_UUID, delivery_id: DELIVERY_ID, commandMode: 'prompt', isMeta: true, origin: { kind: 'external', from: 'other-session' } } },
    ]);

    const output = runHook({
      prompt: cross,
      session_id: SESSION_ID,
      transcript_path: transcriptPath,
      hook_event_name: 'UserPromptSubmit',
    });

    expect(output).not.toContain('[ukit-skill-router] Route:');
    expect(await stateAfter()).toBeNull();
  });

  it('does not treat a sidechain assistant message as the owner turn boundary', async () => {
    await writeTranscript([
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'Ship the release candidate' } },
      ...peerDeliveryRecords(),
      { type: 'assistant', uuid: 'side', isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'Note.' }] } },
    ]);
    runHook({ prompt: PEER_BODY, session_id: SESSION_ID, transcript_path: transcriptPath, hook_event_name: 'UserPromptSubmit' });
    expect(await stateAfter()).toBeNull();
    runHook({ prompt: 'Fix the parser and run the tests', session_id: SESSION_ID, transcript_path: transcriptPath, hook_event_name: 'UserPromptSubmit' });
    expect((await stateAfter())?.taskInstanceId).toMatch(/^task-[0-9a-f]{32}$/);
  });

  it('does not reuse a prior delivery after the assistant has responded', async () => {
    await writeTranscript([
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'Ship the release candidate' } },
      ...peerDeliveryRecords(),
      { type: 'assistant', uuid: 'a2', message: { role: 'assistant', content: [{ type: 'text', text: 'Noted.' }] } },
    ]);
    runHook({ prompt: PEER_BODY, session_id: SESSION_ID, transcript_path: transcriptPath, hook_event_name: 'UserPromptSubmit' });
    expect((await stateAfter())?.taskInstanceId).toMatch(/^task-[0-9a-f]{32}$/);
  });

  it('routes a human-pasted agent-message envelope with no host delivery record as an owner turn', async () => {
    await writeTranscript([
      { type: 'user', uuid: 'u1', isSidechain: false, timestamp: '2026-11-02T15:38:00.000Z', message: { role: 'user', content: 'Ship the release candidate' } },
    ]);

    const output = runHook({
      prompt: PEER_BODY,
      session_id: SESSION_ID,
      transcript_path: transcriptPath,
      hook_event_name: 'UserPromptSubmit',
    });

    const state = await stateAfter();
    expect(state?.taskInstanceId).toMatch(/^task-[0-9a-f]{32}$/);
  });

  it('routes an absorbed prompt whose host attachment does not prove peer origin as an owner turn', async () => {
    // Envelope spoof / non-peer metadata: delivery record exists but the
    // host-authored attachment does not carry origin.kind === 'peer'.
    await writeTranscript([
      { type: 'user', uuid: 'u1', isSidechain: false, timestamp: '2026-11-02T15:38:00.000Z', message: { role: 'user', content: 'Ship the release candidate' } },
      ...peerDeliveryRecords({ originKind: 'user' }),
    ]);

    const output = runHook({
      prompt: PEER_BODY,
      session_id: SESSION_ID,
      transcript_path: transcriptPath,
      hook_event_name: 'UserPromptSubmit',
    });

    const state = await stateAfter();
    expect(state?.taskInstanceId).toMatch(/^task-[0-9a-f]{32}$/);
  });

  it('routes a normal owner prompt normally when a peer delivery for different content exists', async () => {
    const other = '<agent-message from="ac497e17e2cc21d4b">\ndifferent body text\n</agent-message>';
    await writeTranscript([
      { type: 'user', uuid: 'u1', isSidechain: false, timestamp: '2026-11-02T15:38:00.000Z', message: { role: 'user', content: 'Ship the release candidate' } },
      { type: 'queue-operation', operation: 'remove', reason: 'absorbed_mid_turn', timestamp: '2026-11-02T15:40:48.753Z', sessionId: SESSION_ID, content: other, commandUuid: COMMAND_UUID, deliveryId: DELIVERY_ID },
      { type: 'attachment', uuid: '54a06023', timestamp: '2026-11-02T15:40:46.822Z', isSidechain: false, attachment: { type: 'queued_command', prompt: other, source_uuid: COMMAND_UUID, delivery_id: DELIVERY_ID, commandMode: 'prompt', isMeta: true, origin: { kind: 'peer', from: 'ac497e17e2cc21d4b' } } },
    ]);

    const output = runHook({
      prompt: 'Now really ship the release candidate and run the tests',
      session_id: SESSION_ID,
      transcript_path: transcriptPath,
      hook_event_name: 'UserPromptSubmit',
    });

    const state = await stateAfter();
    expect(state?.taskInstanceId).toMatch(/^task-[0-9a-f]{32}$/);
  });
});
