// Part 2 section 16: which independent parts of a release really run at the same time. The real verifier runs its official
// phase list in a small git fixture; yarn and npm are stand-ins that only take time, so every overlap below comes from the
// shipped scheduler. Spans are read from the run record the verifier writes. Category: integration, 1 verifier run.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fakeCoreLaneShell } from '../../helpers/fakeCoreLanes.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

describe.skipIf(process.platform === 'win32')('UVE part 2: independent release parts overlap', () => {
  let root; let evidence; let phases;
  const span = (p) => [Date.parse(p.startedAt), Date.parse(p.finishedAt)];
  const partners = (prefix) => phases.filter((p) => p.label.startsWith(prefix)).map((p) => {
    const [a, b] = span(p);
    return phases.filter((q) => q !== p && span(q)[0] < b && a < span(q)[1]).map((q) => q.label);
  });
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l2-dag-'));
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"ukit-fixture","version":"3.4.72"}\n');
    execFileSync('git', ['init', '-q', root]); execFileSync('git', ['-C', root, 'add', 'package.json']);
    const bin = path.join(root, 'fake-bin'); fs.mkdirSync(bin);
    for (const [n, body] of [['yarn', `${fakeCoreLaneShell()}\nsleep 1; exit 0`], ['npm', 'sleep 1; exit 0']]) { fs.writeFileSync(path.join(bin, n), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, n), 0o755); }
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/release/verify-release.mjs')], { cwd: root, encoding: 'utf8', timeout: 170_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4', UKIT_VERIFY_NO_TMP_PREFLIGHT: '1' } });
    evidence = /run evidence (\S+)/.exec(r.stdout)?.[1];
    if (r.status !== 0) throw new Error(`${r.stdout}\n${r.stderr}`);
    phases = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8')).phases;
  }, 180_000);
  afterAll(() => { for (const d of [root, evidence]) if (d) fs.rmSync(d, { recursive: true, force: true }); });

  it('UVE-P2:L352 verification tasks: core test lanes run beside one another', () => {
    const lanes = partners('Core test suite');
    expect(lanes.length).toBeGreaterThan(1);
    expect(lanes.some((l) => l.some((q) => q.startsWith('Core test suite')))).toBe(true);
  });
  it('UVE-P2:L353 build preparation: the built artifact is checked while other phases run', () => {
    expect(partners('Artifact smoke')).toHaveLength(1);
    expect(partners('Artifact smoke')[0].length).toBeGreaterThan(0);
  });
  it('UVE-P2:L355 static analysis: the read-only code and document checks run beside one another', () => {
    const [dead] = partners('Dead-code check');
    expect(dead).toEqual(expect.arrayContaining([expect.stringMatching(/^(Test design audit|Rendered instructions|Live documentation preflight|Skill audit)/)]));
  });
  it('UVE-P2:L351 different kinds of release work run at the same time, never more than the four allowed, and the total is far below one after the other', () => {
    const kind = (l) => (/^Core test suite/.test(l) ? 'verification' : /^(Artifact smoke)/.test(l) ? 'build' : /^Local package/.test(l) ? 'package' : 'static');
    const pairs = new Set(phases.flatMap((p) => { const [a, b] = span(p); return phases.filter((q) => q !== p && span(q)[0] < b && a < span(q)[1]).map((q) => [kind(p.label), kind(q.label)].sort().join('+')); }));
    expect([...pairs].filter((x) => new Set(x.split('+')).size === 2).length).toBeGreaterThanOrEqual(2);
    for (const k of ['verification', 'build', 'package', 'static']) expect([...pairs].some((x) => x.split('+').includes(k)), k).toBe(true);
    const at = phases.map((p) => phases.filter((q) => span(q)[0] <= span(p)[0] && span(p)[0] < span(q)[1]).length);
    expect(Math.max(...at)).toBeGreaterThanOrEqual(2); expect(Math.max(...at)).toBeLessThanOrEqual(4);
    const sum = phases.reduce((n, p) => n + span(p)[1] - span(p)[0], 0); const whole = Math.max(...phases.map((p) => span(p)[1])) - Math.min(...phases.map((p) => span(p)[0]));
    expect(whole).toBeLessThan(sum / 1.5);
  });
  it('UVE-P2:L357 package preparation: the pack dry-run does not wait for the test lanes to finish', () => {
    expect(partners('Local package dry-run')[0].length).toBeGreaterThan(0);
  });
});
