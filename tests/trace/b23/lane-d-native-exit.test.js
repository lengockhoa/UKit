// @test-size medium
// b23 lane D — final native-exit verification: the publish guard reconciles the verifier's receipt (result.json) with the actual
// per-phase native exit results and the requested (official) scope before it accepts the run. Real verifier + real guard, 1 case.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const VERIFIER = path.join(REPO, 'scripts/release/verify-release.mjs');
const GUARD = path.join(REPO, 'scripts/release/publish-guard-core.mjs');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const tmp = (p) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); roots.push(d); return d; };

describe('b23 D: final native-exit verification reconciliation', () => {
  it('[b23D-376] the guard accepts a verifier receipt only when receipt, actual native exits and the official scope agree; each divergence is refused by name', () => {
    const root = tmp('ukit-b23d-ver-');
    fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
    execFileSync('git', ['init', '-q', root]);
    execFileSync('git', ['-C', root, 'add', 'package.json']);
    const bin = tmp('ukit-b23d-bin-');
    fs.writeFileSync(path.join(bin, 'yarn'), `#!/bin/sh\n${fakeCoreLaneShell()}\nexit 0\n`); fs.chmodSync(path.join(bin, 'yarn'), 0o755);
    fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\nexit 0\n'); fs.chmodSync(path.join(bin, 'npm'), 0o755);
    const v = spawnSync(process.execPath, [VERIFIER], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4' } });
    expect(v.status, v.stderr).toBe(0);
    const evidence = v.stdout.match(/run evidence ([^\n]+)/)[1].trim();
    roots.push(evidence);
    const file = path.join(evidence, 'result.json');
    const real = JSON.parse(fs.readFileSync(file, 'utf8'));
    const guard = (run) => {
      const f = path.join(evidence, 'tampered.json'); fs.writeFileSync(f, JSON.stringify(run));
      const r = spawnSync(process.execPath, [GUARD, '--verify-result', f, '--review-receipt', path.join(root, 'no-receipt.json')], { cwd: root, encoding: 'utf8', timeout: 20_000 });
      return `${r.stdout}${r.stderr}`;
    };
    const mut = (fn) => { const c = structuredClone(real); fn(c); return c; };
    // receipt, results and scope agree -> not refused on any verification ground (only the next prerequisite is missing)
    expect(guard(real)).not.toMatch(/phase evidence|did not end in native exit|not 'passed'|candidate drift/);
    expect(guard(real)).toContain('review receipt not found');
    // the receipt claims a pass while a phase actually ended by signal / non-zero native exit
    const sig = guard(mut((c) => { c.phases[2].signal = 'SIGTERM'; c.phases[2].nativeExitCode = null; c.phases[2].terminationReason = 'deadline'; }));
    expect(sig).toContain(`phase '${real.phases[2].label}' did not end in native exit 0`);
    expect(guard(mut((c) => { c.phases[0].nativeExitCode = 1; }))).toContain(`phase '${real.phases[0].label}' did not end in native exit 0`);
    // the receipt narrows the requested scope (fewer phases than the official list)
    expect(guard(mut((c) => { c.phases.pop(); }))).toContain(`phase evidence incomplete: ${releaseSteps.length - 1} recorded, ${releaseSteps.length} official phases`);
    // the receipt's headline result disagrees with its phases
    expect(guard(mut((c) => { c.result = 'failed'; }))).toContain("result is 'failed', not 'passed'");
  });
});
