import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readRouteState } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { copyModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerScript = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');

let root;
const sharedPath = () => path.join(root, '.claude/ukit/skill-router-state.json');
const sidecarPath = (sid) => path.join(root, '.ukit/storage/cache/route-state', `${sid}.json`);
const routeFor = (sid, mode = 'local-fix') => ({
  sessionId: sid,
  requestKey: `req-${sid}`,
  source: 'skill-router',
  routeSummary: { line: `task=${mode}`, executionMode: mode, executionContract: { completionEvidence: ['write-evidence'] } },
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-rs-'));
  fs.mkdirSync(path.dirname(sharedPath()), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('route state survives a foreign session overwriting the shared file', () => {
  it('recovers session A state from its sidecar after session B overwrote the shared file', async () => {
    fs.mkdirSync(path.dirname(sidecarPath('sess-a')), { recursive: true });
    fs.writeFileSync(sidecarPath('sess-a'), JSON.stringify(routeFor('sess-a')));
    fs.writeFileSync(sharedPath(), JSON.stringify(routeFor('sess-b')));
    const state = await readRouteState(root, { session_id: 'sess-a' });
    expect(state?.requestKey).toBe('req-sess-a');
  });

  it('recovers when the shared file is missing entirely', async () => {
    fs.mkdirSync(path.dirname(sidecarPath('sess-a')), { recursive: true });
    fs.writeFileSync(sidecarPath('sess-a'), JSON.stringify(routeFor('sess-a')));
    const state = await readRouteState(root, { session_id: 'sess-a' });
    expect(state?.requestKey).toBe('req-sess-a');
  });

  it('never leaks another session sidecar and still returns null for an unrouted session', async () => {
    fs.mkdirSync(path.dirname(sidecarPath('sess-a')), { recursive: true });
    fs.writeFileSync(sidecarPath('sess-a'), JSON.stringify(routeFor('sess-a')));
    fs.writeFileSync(sharedPath(), JSON.stringify(routeFor('sess-b')));
    expect(await readRouteState(root, { session_id: 'sess-c' })).toBeNull();
  });

  it('rejects a sidecar whose embedded owner does not match (tampered/misfiled)', async () => {
    fs.mkdirSync(path.dirname(sidecarPath('sess-a')), { recursive: true });
    fs.writeFileSync(sidecarPath('sess-a'), JSON.stringify(routeFor('sess-z')));
    expect(await readRouteState(root, { session_id: 'sess-a' })).toBeNull();
  });

  it('--evaluate-stop evaluates (does not report "lost") when the sidecar exists', () => {
    fs.mkdirSync(path.join(root, 'runtime'), { recursive: true });
    for (const f of ['execution-ledger.mjs', 'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs', 'async-lock.mjs']) {
      copyModuleClosureSync(path.join(repoRoot, 'template_project/.claude/ukit/runtime', f), path.join(root, 'runtime', f));
    }
    fs.mkdirSync(path.dirname(sidecarPath('sess-a')), { recursive: true });
    fs.writeFileSync(sidecarPath('sess-a'), JSON.stringify(routeFor('sess-a')));
    fs.writeFileSync(sharedPath(), JSON.stringify(routeFor('sess-b')));
    fs.mkdirSync(path.join(root, '.ukit/storage/cache/exec-ledger'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/exec-ledger/sess-a.json'), JSON.stringify({
      version: 1, sessionKey: 'sess-a', sessionId: 'sess-a', requestKey: 'req-sess-a', sourceSucceeded: true,
      receipts: [{ ts: Date.now(), toolName: 'Read', kind: 'source', success: true }],
    }));
    const out = execFileSync(process.execPath, [path.join(root, 'runtime/execution-ledger.mjs'), '--evaluate-stop'], {
      input: JSON.stringify({ session_id: 'sess-a' }),
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HARNESS: 'claude-code' },
      encoding: 'utf8',
    });
    expect(out).not.toMatch(/route state .* lost/i);
  });
});
