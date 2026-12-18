// @test-size medium
// V5-14 installed interaction adapters and consent defaults: the shipped config and the installed pending-confirmation CLI
// of a real `ukit install` consumer (hooks and CLI both run from the installed copy, never the source checkout).
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { useInstalledConsumer, consumer, TIMEOUT, fs, path } from './w81ConsumerHarness.js';
import { resolveAcceptPolicy } from '../../../template_project/.claude/ukit/index/decision-accept.mjs';

useInstalledConsumer();

const run = (c, args) => {
  const env = { ...c.s.env };
  for (const k of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'OMP_SESSION_ID', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'UKIT_HARNESS']) delete env[k];
  const r = spawnSync(process.execPath, [path.join(c.root, '.claude/ukit/runtime/pending-confirmation.mjs'), ...args, '--root', c.root], { cwd: c.root, env, encoding: 'utf8' });
  return { code: r.status, json: JSON.parse(r.stdout.trim().split('\n').pop()) };
};
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort() : []);

describe('V5-14 installed consent defaults and interaction adapter', { timeout: TIMEOUT }, () => {
  // V5-14 #181
  it('the installed config ships acceptance at the documented consent defaults and the installed adapter starts with nothing pending', () => {
    const c = consumer();
    const cfg = JSON.parse(fs.readFileSync(path.join(c.root, '.ukit/storage/config.json'), 'utf8'));
    expect(cfg.decisionPlane.accept).toMatchObject({ enabled: true, confidenceThreshold: 0.8, equivalenceMargin: 0.05, hookInline: false });
    expect(cfg.decisionPlane.accept.preferences).toBeUndefined();
    expect(resolveAcceptPolicy(cfg, 'default')).toMatchObject({ enabled: true, threshold: 0.8, preferences: {} });
    expect(resolveAcceptPolicy(cfg, 'off').enabled).toBe(false);
    expect(run(c, ['status', '--session', 'inst1'])).toEqual({ code: 0, json: { status: 'none' } });
  });

  // V5-14 #200
  it('the installed adapter hands the next caller a confirmed id and summary, or the precise status when the reply is not an answer', () => {
    const c = consumer();
    const made = run(c, ['propose', '--summary', 'xoá cache cũ', '--impact', 'build chậm', '--session', 'inst1']);
    expect(made.code).toBe(0);
    expect(run(c, ['answer', '--reply', 'có lẽ?', '--session', 'inst1']).json.status).toBe('ambiguous');
    expect(run(c, ['status', '--session', 'inst1']).json.proposal.id).toBe(made.json.id);
    expect(run(c, ['answer', '--reply', 'Có', '--session', 'inst1'])).toEqual({ code: 0, json: { status: 'confirmed', id: made.json.id, summary: 'xoá cache cũ' } });
    expect(run(c, ['answer', '--reply', 'Có', '--session', 'inst1']).json).toEqual({ status: 'none' });
  });

  // V5-14 #195
  it('a proposal persists in exactly one file under the project storage owned by the pending-confirmation runtime and nothing else is written', () => {
    const c = consumer();
    const before = files(path.join(c.root, '.ukit'));
    run(c, ['propose', '--summary', 'chạy migration', '--session', 'inst2']);
    const added = files(path.join(c.root, '.ukit')).filter((f) => !before.includes(f));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatch(/confirm/i);
    expect(JSON.parse(fs.readFileSync(path.join(c.root, '.ukit', added[0]), 'utf8'))).toMatchObject({ status: 'pending', summary: 'chạy migration' });
  });

  it('a pending proposal of one session is not pending and cannot be answered from another session', () => {
    const c = consumer();
    run(c, ['propose', '--summary', 'đổi schema', '--session', 'inst3']);
    expect(run(c, ['status', '--session', 'other']).json).toEqual({ status: 'none' });
    expect(run(c, ['answer', '--reply', 'Có', '--session', 'other']).json).toEqual({ status: 'none' });
    expect(run(c, ['status', '--session', 'inst3']).json.status).toBe('pending');
  });
});
