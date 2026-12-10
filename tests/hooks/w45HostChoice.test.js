// V5-14 host choice / yes-or-no control: one-shot consumption, readiness bound to session and project, stored data
// from another root or a corrupt file never treated as pending, and the CLI hand-off another session can continue from.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  proposeConfirmation, resolveConfirmation, cancelConfirmation, readPendingConfirmation, confirmationFile, readConfirmationConfig,
} from '../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';

const CLI = path.resolve('template_project/.claude/ukit/runtime/pending-confirmation.mjs');
const OPTS = [{ id: 'pg', label: 'Postgres' }, { id: 'sq', label: 'SQLite' }, { id: 'my', label: 'MySQL' }];
let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w45-choice-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const propose = (extra = {}) => proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'chạy migration', impact: 'đổi schema', ...extra });
const answer = (reply, extra = {}) => resolveConfirmation({ projectRoot: root, sessionId: 's1', reply, ...extra });
function cleanEnv() {
  const env = { ...process.env };
  for (const k of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'OMP_SESSION_ID', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'UKIT_HARNESS', 'CLAUDE_PROJECT_DIR']) delete env[k];
  return env;
}
const cli = (args) => {
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', root], { cwd: root, env: cleanEnv(), encoding: 'utf8' });
  return { code: r.status, json: JSON.parse(r.stdout.trim().split('\n').pop()) };
};

describe('V5-14 one-shot answer and authoritative result', () => {
  // V5-14 #315
  it('an ambiguous reply changes nothing and the proposal stays pending until a real answer', () => {
    const p = propose();
    const before = fs.readFileSync(confirmationFile(root, 's1'), 'utf8');
    for (const reply of ['có lẽ?', 'ok thôi', 'stop', 'làm cái khác đi trước']) expect(answer(reply).status).toBe('ambiguous');
    expect(fs.readFileSync(confirmationFile(root, 's1'), 'utf8')).toBe(before);
    expect(readPendingConfirmation(root, 's1').id).toBe(p.id);
  });

  // V5-14 #312
  it('a resolved proposal is consumed once and a second answer finds nothing to act on', () => {
    propose();
    expect(answer('Có').status).toBe('confirmed');
    expect(answer('Có')).toEqual({ status: 'none' });
    expect(readPendingConfirmation(root, 's1')).toBeNull();
  });

  // V5-14 #312
  it('a newer proposal replaces the older one so an answer applies only to the current step', () => {
    const a = propose({ summary: 'bước A' });
    const b = propose({ summary: 'bước B' });
    expect(readPendingConfirmation(root, 's1').id).toBe(b.id);
    const r = answer('ok');
    expect(r.proposal.id).toBe(b.id);
    expect(r.proposal.id).not.toBe(a.id);
  });

  // V5-14 #114
  it('the stored result records who consumed it as a digest of the actual reply', () => {
    propose();
    const r = answer('đồng ý nhé');
    const stored = JSON.parse(fs.readFileSync(confirmationFile(root, 's1'), 'utf8'));
    expect(stored.status).toBe('confirmed');
    expect(stored.consumedBy).toBe(crypto.createHash('sha256').update('đồng ý nhé').digest('hex').slice(0, 16));
    expect(stored.resolvedAt).toBe(r.proposal.resolvedAt);
  });

  // V5-14 #309
  it('a reply naming two options or none selects nothing while one clear option is recorded by id', () => {
    propose({ options: OPTS });
    expect(answer('Postgres hoặc MySQL').status).toBe('ambiguous');
    expect(answer('MariaDB').status).toBe('ambiguous');
    const r = answer('SQLite');
    expect(r.status).toBe('selected');
    expect(r.option.id).toBe('sq');
    expect(JSON.parse(fs.readFileSync(confirmationFile(root, 's1'), 'utf8')).selectedOption).toBe('sq');
  });
});

describe('V5-14 readiness and stored data', () => {
  // V5-14 #116
  it('a proposal is pending only for its own session and project root', () => {
    propose();
    expect(readPendingConfirmation(root, 's1')).not.toBeNull();
    expect(readPendingConfirmation(root, 's2')).toBeNull();
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w45-choice-o-')));
    try {
      fs.mkdirSync(path.dirname(confirmationFile(other, 's1')), { recursive: true });
      fs.copyFileSync(confirmationFile(root, 's1'), confirmationFile(other, 's1'));
      expect(readPendingConfirmation(other, 's1')).toBeNull();
      expect(resolveConfirmation({ projectRoot: other, sessionId: 's1', reply: 'Có' })).toEqual({ status: 'none' });
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
  });

  // V5-14 #117
  it('a corrupt stored proposal is never treated as pending or confirmed', () => {
    fs.mkdirSync(path.dirname(confirmationFile(root, 's1')), { recursive: true });
    fs.writeFileSync(confirmationFile(root, 's1'), '{"status":"pending",');
    expect(readPendingConfirmation(root, 's1')).toBeNull();
    expect(answer('Có')).toEqual({ status: 'none' });
  });

  // V5-14 #117
  it('the stored ttl setting governs expiry and an invalid setting falls back to the default', () => {
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ confirmations: { ttlMs: 1000 } }));
    const p = propose({ now: 0 });
    expect(p.expiresAt).toBe(1000);
    expect(answer('Có', { now: 2000 }).status).toBe('expired');
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ confirmations: { ttlMs: -5 } }));
    expect(readConfirmationConfig(root).ttlMs).toBe(3600000);
  });

  // V5-14 #318
  it('cancel only affects a pending proposal and never rewrites a settled one', () => {
    propose();
    answer('Không');
    const settled = fs.readFileSync(confirmationFile(root, 's1'), 'utf8');
    expect(cancelConfirmation({ projectRoot: root, sessionId: 's1' })).toBe(false);
    expect(fs.readFileSync(confirmationFile(root, 's1'), 'utf8')).toBe(settled);
    expect(JSON.parse(settled).status).toBe('declined');
  });
});

describe('V5-14 CLI hand-off', () => {
  // V5-14 #108 #115
  it('a proposal made through the CLI is visible to a later process and its answer hands back id and status', () => {
    const made = cli(['propose', '--summary', 'xoá cache cũ', '--impact', 'build chậm lần đầu', '--session', 'sx']);
    expect(made.code).toBe(0);
    const st = cli(['status', '--session', 'sx']);
    expect(st.json.status).toBe('pending');
    expect(st.json.proposal.id).toBe(made.json.id);
    expect(st.json.ask).toContain(`[ukit-confirm ${made.json.id}]`);
    const ans = cli(['answer', '--reply', 'Có', '--session', 'sx']);
    expect(ans).toEqual({ code: 0, json: { status: 'confirmed', id: made.json.id, summary: 'xoá cache cũ' } });
    expect(cli(['status', '--session', 'sx']).json).toEqual({ status: 'none' });
  });

  // V5-14 #311
  it('the CLI reports an exact usage status for a missing session or summary', () => {
    expect(cli(['status'])).toMatchObject({ code: 2, json: { status: 'usage' } });
    expect(cli(['propose', '--session', 'sx'])).toMatchObject({ code: 2, json: { status: 'usage', reason: '--summary required' } });
    expect(cli(['propose', '--summary', 'x', '--kind', 'sol-review-activate', '--session', 'sx'])).toMatchObject({ code: 2, json: { reason: 'only generic proposals are registered from the CLI' } });
  });
});
