// @test-size medium
// b28 lane C: supported hooks rechecked against stored settings. The real protect-files.mjs hook runs through
// its normal direct-run invocation (staged INPUT_FILE payload + CLAUDE_PROJECT_DIR) and its behavior follows
// the stored `.ukit/storage/config.json` fileGuard.protectedPaths setting; refusal diagnostics name the rule
// without echoing the path. Notification-ownership scanning and host diagnostics delivery are NOT observable
// by an installed-adapter test and keep explicit unverified status (map keep-partial).
// Cases: 1
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanTmp, mkTmp, REPO } from './_c-helpers.js';

const HOOK = path.join(REPO, 'template_project', '.claude', 'hooks', 'protect-files.mjs');
const runHook = (root, payload) => {
  const staged = mkTmp('ukit-b28-c11-stage-');
  const inputFile = path.join(staged, 'payload.json');
  fs.writeFileSync(inputFile, JSON.stringify(payload));
  const r = spawnSync(process.execPath, [HOOK], {
    encoding: 'utf8', timeout: 30000,
    env: { ...process.env, INPUT_FILE: inputFile, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '10000' },
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};
const withConfig = (root, cfg) => {
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(cfg));
};

afterAll(() => { cleanTmp(); });

describe('b28 lane C: supported hooks, notification ownership and diagnostics', () => {
  it('[V5-09:208] a supported hook rechecks stored settings at decision time: protectedPaths deny, plain files pass, diagnostics name the rule without the path', () => {
    const root = mkTmp('ukit-b28-c11-hook-');
    withConfig(root, { fileGuard: { protectedPaths: ['owner-vault'] } });
    const secret = { tool_name: 'Write', tool_input: { file_path: path.join(root, 'owner-vault', 'keys.txt'), content: 'x' } };
    // stored setting drives the current behavior: the owner-protected write is refused
    const denied = runHook(root, secret);
    expect(denied.code).toBe(0); // direct host → deny + code 0
    const decision = JSON.parse(denied.stdout);
    expect(decision.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(decision.hookSpecificOutput.permissionDecisionReason).toContain('FG-OWNER-ASSET'); // diagnostics name the rule
    expect(decision.hookSpecificOutput.permissionDecisionReason).not.toContain('keys.txt'); // never echoes the path
    expect(denied.stderr).toContain('BLOCKED');
    // an ordinary project file passes: the narrow protected set does not over-block
    const plain = runHook(root, { tool_name: 'Write', tool_input: { file_path: path.join(root, 'notes.txt'), content: 'x' } });
    expect(plain.code).toBe(0);
    expect(plain.stdout).toBe(''); // PASS: no decision emitted
    // earlier data (the same write WITHOUT the stored protectedPaths setting) passes: behavior follows the stored config
    const bare = mkTmp('ukit-b28-c11-bare-');
    const unguarded = runHook(bare, secret);
    expect(unguarded.code).toBe(0);
    expect(unguarded.stdout).toBe('');
    // and removing the setting from the first project's stored config releases the guard (rechecked, not cached)
    withConfig(root, {});
    const released = runHook(root, secret);
    expect(released.stdout).toBe('');
    // chain-runner mode: the same refusal becomes ask + code 2 (human approves through the host permission path)
    withConfig(root, { fileGuard: { protectedPaths: ['owner-vault'] } });
    const stagedAsk = mkTmp('ukit-b28-c11-ask-');
    const askInput = path.join(stagedAsk, 'payload.json');
    fs.writeFileSync(askInput, JSON.stringify(secret));
    const ask = spawnSync(process.execPath, [HOOK], {
      encoding: 'utf8', timeout: 30000,
      env: { ...process.env, INPUT_FILE: askInput, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_CHAIN_RUNNER: '1', UKIT_HOOK_DEADLINE_MS: '10000' },
    });
    expect(ask.status).toBe(2);
    expect(JSON.parse(ask.stdout).hookSpecificOutput.permissionDecision).toBe('ask');
    // NOT observable by an installed-adapter test (explicit unverified status, recorded in the trace map):
    // notification-ownership scanning (module-private scanHostNotifications/hostCompletionExit in
    // execution-ledger.mjs) and whether the host actually delivers hook diagnostics to the model.
  }, 120000);
});
