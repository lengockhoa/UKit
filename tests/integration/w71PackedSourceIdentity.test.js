// V5-12: the packed artifact carries exactly the edited source bytes (one canonical implementation), checked on the real tarball.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { npmExecAsync } from '../helpers/npmExec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w71-pack-'));
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

describe('V5-12 packed artifact versus edited source', { timeout: 120_000 }, () => {
  it('every packed file under runtime paths is byte-identical to the source file and the tarball matches the reported integrity', async () => {
    const { stdout } = await npmExecAsync(['pack', '--ignore-scripts', '--json', '--pack-destination', sandbox.replace(/\\/g, '/'), '--cache', path.join(sandbox, 'c').replace(/\\/g, '/')], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
    const meta = JSON.parse(stdout)[0];
    const tgz = path.join(sandbox, meta.filename);
    // exact artifact: the tarball on disk is the one npm reported
    expect(crypto.createHash('sha1').update(fs.readFileSync(tgz)).digest('hex')).toBe(meta.shasum);
    const out = path.join(sandbox, 'x'); fs.mkdirSync(out);
    execFileSync('tar', ['-xzf', tgz, '-C', out]);
    const watched = meta.files.map((f) => f.path).filter((p) => /^(template_project\/\.claude\/ukit\/|src\/|scripts\/release\/|scripts\/bench\/)/.test(p));
    expect(watched.length).toBeGreaterThan(100);
    const drift = watched.filter((p) => sha(path.join(out, 'package', p)) !== sha(path.join(ROOT, p)));
    expect(drift).toEqual([]);
    // the packed release verifier is the source verifier, and the edited scheduler (this slice) ships
    expect(fs.existsSync(path.join(out, 'package/scripts/release/verify-release.mjs'))).toBe(true);
    expect(fs.readFileSync(path.join(out, 'package/scripts/release/release-dag.mjs'), 'utf8')).toContain('export function heavyCapLimits');
  });
});
