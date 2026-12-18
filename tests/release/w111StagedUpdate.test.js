// @test-size small
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runStagedRelease, describeRelease, resolveUpdatePath, formatReleaseReportVi } from '../../scripts/release/staged-release-core.mjs';
import { updateUkit, runInstallAfterUpdate, rollbackGlobalPackage, UKIT_PACKAGE_NAME } from '../../src/core/update.js';
import { isRetiredUkitStopHook, stripRetiredStopHooks } from '../../src/core/retireLegacyStopHooks.js';
import { RETIRED_UKIT_HOOK_SCRIPTS } from '../../src/core/diffPlan.js';

const PKG = '@x/pkg'; const V = '4.0.0';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w111-st-')); dirs.push(d); return d; };
function registry() {
  const s = { versions: new Set(), tags: {}, calls: [] };
  const npm = (args) => {
    s.calls.push(args.join(' '));
    if (args[0] === 'view' && args[2] === 'version') return s.versions.has(V) ? { status: 0, stdout: `${V}\n` } : { status: 1, stdout: '' };
    if (args[0] === 'view' && args[2] === 'dist.integrity') return { status: 0, stdout: 'sha512-X\n' };
    if (args[0] === 'view' && args[2] === 'dist-tags') return { status: 0, stdout: JSON.stringify(s.tags) };
    if (args[0] === 'publish') { s.versions.add(V); s.tags[args[2]] = V; return { status: 0, stdout: '' }; }
    if (args[0] === 'dist-tag') { s.tags[args[3]] = V; return { status: 0, stdout: '' }; }
    return { status: 1, stdout: '' };
  };
  return { s, npm };
}

describe('V5-11 npm candidate chain and update path', () => {
  // V5-11 #463
  // V5-11 #500
  it('publication goes to next first and latest moves only after verification from next, then latest is verified', () => {
    const { s, npm } = registry();
    const order = [];
    const r = runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath: path.join(tmp(), 'l.json'), integrity: 'sha512-X', verify: (tag) => { order.push(`verify:${tag}:${s.tags.latest ?? 'unset'}`); return { ok: true }; } });
    expect(r.ok).toBe(true);
    expect(s.calls.filter((c) => /^(publish|dist-tag)/.test(c))).toEqual(['publish --tag next', `dist-tag add ${PKG}@${V} latest`]);
    expect(order).toEqual(['verify:next:unset', `verify:latest:${V}`]);
  });

  // V5-11 #463
  it('latest never moves when verification from next fails', () => {
    const { s, npm } = registry();
    const r = runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath: path.join(tmp(), 'l.json'), integrity: 'sha512-X', verify: () => ({ ok: false, reason: 'consumer install broke' }) });
    expect(r).toMatchObject({ ok: false, stage: 'verify-next', reason: 'consumer install broke' });
    expect(s.tags.latest).toBeUndefined();
  });

  // V5-11 #476
  it('a staged release is usable only after the verify-latest receipt; without it the state stays promoted', () => {
    const { npm } = registry();
    const ledgerPath = path.join(tmp(), 'l.json');
    const seen = [];
    const r = runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, integrity: 'sha512-X', verify: (t) => { seen.push(t); return { ok: true }; } });
    expect(seen).toEqual(['next', 'latest']);
    expect(r.summary.state).toBe('usable');
    const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    expect(ledger.steps['verify-latest'].receipt).toBeTruthy();
    expect(describeRelease({ ...ledger, steps: { ...ledger.steps, 'verify-latest': { intent: 'x' } } }).state).toBe('promoted');
  });

  // V5-11 #478
  // V5-11 #487
  it('the predecessor update claim is verified only by evidence naming this predecessor, candidate and build', () => {
    const evidence = { ok: true, predecessor: '3.9.0', candidate: V, candidateFingerprint: 'fp1' };
    expect(resolveUpdatePath({ from: '3.9.0', evidence, version: V, fingerprint: 'fp1' })).toEqual({ from: '3.9.0', verified: true });
    expect(resolveUpdatePath({ from: '3.8.0', evidence, version: V, fingerprint: 'fp1' })).toEqual({ from: '3.8.0', verified: false });
    expect(resolveUpdatePath({ from: '3.9.0', evidence, version: V, fingerprint: 'other-build' })).toEqual({ from: '3.9.0', verified: false });
    expect(resolveUpdatePath({ from: '3.9.0', evidence: { ...evidence, ok: false }, version: V })).toEqual({ from: '3.9.0', verified: false });
    expect(resolveUpdatePath({ evidence: null, version: V })).toBeNull();
  });

  // V5-11 #47
  it('claims are bounded to the combination tested: an unverified route is labelled in the report', () => {
    const { npm } = registry();
    const summary = runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath: path.join(tmp(), 'l.json'), integrity: null, verify: () => ({ ok: true }) }).summary;
    expect(formatReleaseReportVi(summary, { updatePath: { from: '3.9.0', verified: false } })).toContain('chưa kiểm chứng trong lần chạy này');
    expect(formatReleaseReportVi(summary, { updatePath: { from: '3.9.0', verified: true } })).not.toContain('chưa kiểm chứng');
  });

  // V5-11 #158
  // V5-11 #450
  // V5-11 #499
  it('receipted evidence from an interrupted run is reused: a resume skips finished steps and continues at the failed one', () => {
    const { s, npm } = registry();
    const ledgerPath = path.join(tmp(), 'l.json');
    const first = runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, integrity: 'sha512-X', verify: (t) => (t === 'next' ? { ok: true } : { ok: false, reason: 'boom' }) });
    expect(first).toMatchObject({ ok: false, stage: 'verify-latest' });
    const before = s.calls.length;
    const seen = [];
    const second = runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, integrity: 'sha512-X', verify: (t) => { seen.push(t); return { ok: true }; } });
    expect(second.ok).toBe(true);
    expect(seen).toEqual(['latest']);
    expect(s.calls.slice(before).some((c) => c.startsWith('publish'))).toBe(false);
  });

  // V5-11 #236
  it('the delivery state comes from ledger receipts only: an intent without a receipt is never reported as published', () => {
    const base = { pkg: PKG, version: V };
    expect(describeRelease({ ...base, steps: { 'publish-next': { intent: 't', channel: 'next' } } })).toMatchObject({ state: 'packaged', channel: null });
    expect(describeRelease({ ...base, steps: { 'publish-next': { intent: 't', receipt: 't' } } })).toMatchObject({ state: 'published-next', channel: 'next' });
    expect(describeRelease(null).state).toBe('not-started');
  });

  // V5-11 #60
  it('an in-flight ledger stays attributable to its package and version and is refused for another', () => {
    const { npm } = registry();
    const ledgerPath = path.join(tmp(), 'l.json');
    runStagedRelease({ pkg: PKG, version: V, npm, ledgerPath, verify: () => ({ ok: false, reason: 'x' }) });
    expect(() => runStagedRelease({ pkg: PKG, version: '4.0.1', npm, ledgerPath, verify: () => ({ ok: true }) })).toThrow(`belongs to ${PKG}@${V}`);
  });
});

describe('V5-11 updater entry and superseded hooks', () => {
  const spawnOk = (log) => (cmd, args, opts) => { log.push({ cmd, args, opts }); return { status: 0, stdout: '' }; };

  // V5-11 #46
  // V5-11 #21
  it('the ordinary update entry installs the one published package globally', () => {
    const log = [];
    updateUkit({ spawnSync: spawnOk(log) });
    expect(UKIT_PACKAGE_NAME).toBe('@ngockhoale/ukit');
    expect(log).toHaveLength(1);
    expect(log[0].args).toEqual(expect.arrayContaining(['install', '-g', UKIT_PACKAGE_NAME]));
  });

  // V5-11 #21
  it('a failed global install throws instead of reporting an update', () => {
    expect(() => updateUkit({ spawnSync: () => ({ status: 1 }) })).toThrow(/exited with code 1/);
  });

  // V5-11 #21
  it('rollback targets the exact predecessor version and reports failure', () => {
    const log = [];
    expect(rollbackGlobalPackage('4.9.9', { spawnSync: spawnOk(log) })).toEqual({ ok: true, reason: null });
    expect(log[0].args).toContain(`${UKIT_PACKAGE_NAME}@4.9.9`);
    expect(rollbackGlobalPackage('4.9.9', { spawnSync: () => ({ status: 3 }) })).toEqual({ ok: false, reason: 'npm exited with code 3' });
  });

  // V5-11 #65
  it('superseded hooks are identified by the real caller reference, user hooks stay', () => {
    expect(RETIRED_UKIT_HOOK_SCRIPTS).toEqual(['task-watchdog.sh']);
    const settings = { hooks: {
      Stop: [{ hooks: [{ type: 'command', command: 'bash .claude/hooks/task-watchdog.sh' }, { type: 'command', command: 'bash .claude/hooks/completion-gate.sh' }, { type: 'command', command: 'afplay x.aiff' }] }],
      PostToolUse: [{ hooks: [{ type: 'command', command: 'bash .claude/hooks/task-watchdog.sh' }] }],
    } };
    const removed = stripRetiredStopHooks(settings);
    expect(removed.map((r) => `${r.event}:${r.command}`)).toEqual(['Stop:bash .claude/hooks/task-watchdog.sh']);
    expect(settings.hooks.Stop[0].hooks.map((h) => h.command)).toEqual(['bash .claude/hooks/completion-gate.sh', 'afplay x.aiff']);
    expect(settings.hooks.PostToolUse).toHaveLength(1);
    expect(isRetiredUkitStopHook({ command: 'bash .claude/hooks/task-watchdog.sh' }, 'Stop')).toBe(true);
    expect(isRetiredUkitStopHook({ command: 'bash .claude/hooks/task-watchdog.sh' }, 'PostToolUse')).toBe(false);
  });

  // V5-11 #46
  it('the post-update install runs the freshly written global bin in the project, never in-process', () => {
    const project = tmp();
    fs.mkdirSync(path.join(project, '.claude', 'ukit'), { recursive: true });
    const groot = tmp();
    const bin = path.join(groot, '@ngockhoale', 'ukit', 'bin', 'ukit');
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, '');
    const log = [];
    const r = runInstallAfterUpdate({ projectRoot: project, execPath: '/node', spawnSync: (cmd, args, opts) => { log.push({ cmd, args, opts }); return args[0] === 'root' || args.includes('root') ? { status: 0, stdout: `${groot}\n` } : { status: 0 }; } });
    expect(r).toEqual({ ran: true, reason: null });
    const install = log.find((l) => l.cmd === '/node');
    expect(install.args).toEqual([bin, 'install']);
    expect(install.opts.cwd).toBe(project);
  });
});
