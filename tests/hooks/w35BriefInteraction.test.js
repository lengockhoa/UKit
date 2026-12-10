// V5-14 brief supported interaction: a short selectable choice mapped by option identity, a text-only reply path,
// task change between decision and execution, recovery after expiry or cancel, yes/no semantics kept, and the CLI
// adapter used by Claude Code, Codex and omp (session from the host identity, precise usage diagnostics).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  proposeConfirmation, resolveConfirmation, cancelConfirmation, readPendingConfirmation, renderProposal, confirmationFile,
} from '../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';

const CLI = path.resolve('template_project/.claude/ukit/runtime/pending-confirmation.mjs');
const OPTS = [
  { id: 'keep-s3', label: 'S3', difference: 'giữ hạ tầng hiện tại' },
  { id: 'move-gcs', label: 'GCS', difference: 'rẻ hơn nhưng phải di chuyển dữ liệu' },
];

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w35-brief-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const propose = (extra = {}) => proposeConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T-1', summary: 'chọn nơi lưu bản sao lưu', impact: 'chi phí lưu trữ', options: OPTS, ...extra });
const answer = (reply, extra = {}) => resolveConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T-1', reply, ...extra });

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'OMP_SESSION_ID', 'CODEX_SESSION_ID', 'UKIT_HARNESS', 'CLAUDE_PROJECT_DIR']) delete env[k];
  return { ...env, ...extra };
}
const cli = (args, env = cleanEnv()) => {
  const r = spawnSync(process.execPath, [CLI, ...args, '--root', root], { cwd: root, env, encoding: 'utf8' });
  return { code: r.status, json: JSON.parse(r.stdout.trim().split('\n').pop()) };
};

describe('V5-14 selectable choice', () => {
  // V5-14 #302 #304
  it('a selectable answer records the actual option identity, not its position text', () => {
    propose();
    const r = answer('GCS');
    expect(r.status).toBe('selected');
    expect(r.option.id).toBe('move-gcs');
    const stored = JSON.parse(fs.readFileSync(confirmationFile(root, 's1'), 'utf8'));
    expect(stored.selectedOption).toBe('move-gcs');
    expect(stored.status).toBe('selected');
  });

  // V5-14 #303 #106
  it('a text-only host can answer with a bare number or a short phrase', () => {
    propose();
    expect(answer('2').option.id).toBe('move-gcs');
    propose();
    expect(answer('phương án 1').option.id).toBe('keep-s3');
    propose();
    expect(answer('S3 nhé').status).toBe('selected');
  });

  // V5-14 #103 #102
  it('the rendered question shows only the eligible options with their tradeoff, recommended first', () => {
    const p = propose({ options: [...OPTS, { label: '' }, { id: 'keep-s3', label: 'duplicate id' }] });
    expect(p.options.map((o) => o.id)).toEqual(['keep-s3', 'move-gcs']);
    const ask = renderProposal(p);
    expect(ask).toContain('1. S3 (giữ hạ tầng hiện tại) (Đề xuất)');
    expect(ask).toContain('2. GCS (rẻ hơn nhưng phải di chuyển dữ liệu)');
    expect(ask).not.toContain('duplicate id');
    expect(ask.length).toBeLessThan(400);
  });

  // V5-14 #324
  it('one clear request is enough: no typed command or exact phrase is demanded', () => {
    const ask = renderProposal(propose());
    expect(ask).not.toMatch(/\/ukit:|copy|gõ chính xác|type exactly/i);
    expect(ask).toContain('Trả lời số hoặc tên lựa chọn');
    expect(answer('ok').status).toBe('ambiguous'); // a bare yes does not pick an option silently
  });
});

describe('V5-14 change between decision and execution', () => {
  // V5-14 #111 #320
  it('a different live task never consumes the choice and the proposal stays usable', () => {
    propose();
    expect(answer('2', { taskInstanceId: 'T-2' }).status).toBe('wrong-task');
    expect(readPendingConfirmation(root, 's1')?.status).toBe('pending');
    const r = answer('2');
    expect(r.status).toBe('selected');
    expect(r.option.id).toBe('move-gcs');
  });

  // V5-14 #118
  it('an expired or cancelled proposal is reported and a fresh proposal recovers the flow', () => {
    const p = propose({ ttlMs: 1000 });
    expect(answer('1', { now: p.createdAt + 5000 }).status).toBe('expired');
    expect(answer('1').status).toBe('none'); // expired never executes later
    propose();
    expect(cancelConfirmation({ projectRoot: root, sessionId: 's1', reason: 'stop' })).toBe(true);
    expect(answer('1').status).toBe('none');
    propose();
    expect(answer('1').option.id).toBe('keep-s3');
  });

  // V5-14 #119
  it('yes or no semantics are preserved when fewer than two options exist', () => {
    const p = propose({ options: [{ id: 'only', label: 'one' }] });
    expect(p.options).toBeNull();
    expect(renderProposal(p)).toContain('Trả lời “Có” (Đề xuất)');
    expect(answer('không').status).toBe('declined');
    propose({ options: null });
    expect(answer('có').status).toBe('confirmed');
    propose({ options: null });
    expect(answer('có không').status).toBe('ambiguous');
  });
});

describe('V5-14 host adapter CLI', () => {
  // V5-14 #187 #316
  it('an unsupported input gets a precise usage diagnostic, a supported one a usable proposal', () => {
    const noSession = cli(['propose', '--summary', 'x']);
    expect(noSession.code).toBe(2);
    expect(noSession.json.status).toBe('usage');
    const badKind = cli(['propose', '--summary', 'x', '--kind', 'sol-review-attach', '--session', 's9']);
    expect(badKind.code).toBe(2);
    expect(badKind.json.reason).toBe('only generic proposals are registered from the CLI');
    const noSummary = cli(['propose', '--session', 's9']);
    expect(noSummary.json.reason).toBe('--summary required');
    const ok = cli(['propose', '--summary', 'xóa bản sao cũ', '--impact', 'mất dữ liệu cũ', '--session', 's9']);
    expect(ok.code).toBe(0);
    expect(ok.json).toMatchObject({ status: 'pending', options: ['Có (Đề xuất)', 'Không'] });
    expect(ok.json.ask).toContain('Đề xuất: xóa bản sao cũ');
  });

  // V5-14 #184 #396
  it('each engine identity (Claude Code, Codex, omp) uses its own host session and rejects a foreign one', () => {
    for (const [harness, key] of [['claude', 'CLAUDE_CODE_SESSION_ID'], ['codex', 'CODEX_SESSION_ID'], ['omp', 'OMP_SESSION_ID']]) {
      const env = cleanEnv({ UKIT_HARNESS: harness, [key]: `sess-${harness}` });
      const ok = cli(['propose', '--summary', `step ${harness}`], env);
      expect(ok.code).toBe(0);
      expect(readPendingConfirmation(root, `sess-${harness}`)).toMatchObject({ engine: harness, summary: `step ${harness}` });
      const foreign = cli(['status', '--session', 'other'], env);
      expect(foreign.code).toBe(2);
      expect(foreign.json.reason).toContain('session-mismatch');
    }
  });

  // V5-14 #111 #302
  it('the CLI answer path maps the reply against the live task recorded for the session', () => {
    proposeConfirmation({ projectRoot: root, sessionId: 's9', taskInstanceId: 'T-live', summary: 'chọn', options: OPTS });
    const rs = path.join(root, '.ukit', 'storage', 'cache', 'route-state');
    fs.mkdirSync(rs, { recursive: true });
    fs.writeFileSync(path.join(rs, 's9.json'), JSON.stringify({ sessionId: 's9', taskInstanceId: 'T-other' }));
    expect(cli(['answer', '--reply', '2', '--session', 's9']).json.status).toBe('wrong-task');
    fs.writeFileSync(path.join(rs, 's9.json'), JSON.stringify({ sessionId: 's9', taskInstanceId: 'T-live' }));
    expect(cli(['answer', '--reply', '2', '--session', 's9']).json.status).toBe('selected');
    expect(readPendingConfirmation(root, 's9')).toBeNull();
    expect(JSON.parse(fs.readFileSync(confirmationFile(root, 's9'), 'utf8')).selectedOption).toBe('move-gcs');
  });
});
