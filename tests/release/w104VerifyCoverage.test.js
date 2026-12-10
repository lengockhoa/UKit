// @test-size medium
// V5-10 wave-10: the verifier record states what was actually covered: this host only, skips as not-run, isolated lane named as such.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERIFIER = path.join(REPO, 'scripts/release/verify-release.mjs');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w104-ver-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json']);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w104-bin-'));
  roots.push(bin);
  return { root, bin };
}
function tool(bin, name, body) { fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); }
function verify(root, bin) {
  const r = spawnSync(process.execPath, [VERIFIER], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4' } });
  const evidence = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
  if (evidence) roots.push(evidence);
  return { r, run: JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8')) };
}

describe('verification coverage is stated exactly as executed', () => {
  // V5-10 #404 #413 #365 #164
  it('a passing run claims only the executing platform and names the isolated handoff lane as its own phase', () => {
    const { root, bin } = fixture();
    tool(bin, 'yarn', `${fakeCoreLaneShell()}\nexit 0`);
    tool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status, r.stderr).toBe(0);
    // coverage boundary: exactly this one platform/arch/node, no other host appears anywhere in the record
    expect(run.invocation).toMatchObject({ platform: process.platform, arch: process.arch, node: process.version });
    const others = ['darwin', 'linux', 'win32'].filter((p) => p !== process.platform);
    const text = JSON.stringify({ gate: run.gate, invocation: run.invocation });
    for (const p of others) expect(text).not.toContain(p);
    expect(run.gate.reason).not.toMatch(/windows|linux|macos|codex|omp|claude/i);
    // isolated replay is reported at its own level: a dedicated phase running test:handoff
    const lane = run.phases.filter((p) => p.label === 'Handoff isolated lane');
    expect(lane).toHaveLength(1);
    expect([lane[0].command, ...lane[0].args]).toEqual(['yarn', 'test:handoff']);
    // test collection and target profile: every phase is the declared step with its declared args
    expect(run.phases.map((p) => p.args)).toEqual(releaseSteps.map((s) => s.args));
  });

  // V5-10 #364 #404 #413
  it('a failed run reports unexecuted phases as skipped, never as passed, and gate refuses', () => {
    const { root, bin } = fixture();
    tool(bin, 'yarn', 'case "$*" in *liveStateDocs*) exit 7;; esac\ncase "$*" in *docs:render*) exit 0;; esac\nsleep 0.3; exit 0');
    tool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(7);
    expect(run.result).toBe('failed');
    const passed = run.phases.filter((p) => p.nativeExitCode === 0).map((p) => p.label);
    for (const s of run.skippedPhases) expect(passed).not.toContain(s);
    expect(run.skippedPhases.length).toBeGreaterThan(0);
    expect(run.gate.decision).toBe('refuse');
    expect(run.gate.reason).not.toMatch(/pass/i);
  });
});
