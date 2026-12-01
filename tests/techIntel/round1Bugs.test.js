import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { admitTarget } from '../../src/core/techIntel/admission.js';
import { allowRoot } from '../../src/core/techIntel/authorize.js';
import { buildEnvelope, MODEL_CAP_BYTES, projectForModel } from '../../src/core/techIntel/evidence.js';
import { leanRecon } from '../../src/core/techIntel/lean.js';
import { runTechIntel } from '../../src/core/techIntel/run.js';
import { makeApp, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp('r1-'); dirs.push(d); return d; };
afterEach(async () => { for (const d of dirs.splice(0)) await fs.rm(d, { recursive: true, force: true }); });

describe('round1 bugs', () => {
  it('admission: .asar.unpacked that is a symlink is denied (was silently ignored)', async () => {
    const root = await mk();
    const outside = await mk();
    await fs.writeFile(path.join(outside, 'x.js'), 'x');
    const asar = path.join(root, 'app.asar');
    await fs.writeFile(asar, 'not really an asar');
    await fs.symlink(outside, `${asar}.unpacked`);
    const r = await admitTarget(asar);
    expect(r.ok).toBe(false);
    expect(r.code).toBe('denied:symlink-escape');
  });

  it('allowRoot: refuses an ancestor of the home directory', async () => {
    const base = await mk();
    const home = path.join(base, 'home', 'me');
    await fs.mkdir(home, { recursive: true });
    const r = await allowRoot(path.join(base, 'home'), { homeDir: home, env: {}, isTTY: true });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('denied:too-broad');
  });

  it('lean: PE machine type is detected when e_lfanew is past byte 64', async () => {
    const root = await mk();
    const buf = Buffer.alloc(0x200);
    buf[0] = 0x4d; buf[1] = 0x5a; buf.writeUInt32LE(0x80, 0x3c);
    buf.writeUInt32LE(0x00004550, 0x80); buf.writeUInt16LE(0x8664, 0x84);
    const f = path.join(root, 'a.exe');
    await fs.writeFile(f, buf);
    const r = await leanRecon({ real: f, kind: 'file', trustedDirs: [] });
    expect(JSON.stringify(r.observations)).toContain('pe x86_64');
  });

  it('lean: universal Mach-O lists all 4 architectures', async () => {
    const root = await mk();
    const buf = Buffer.alloc(0x200);
    buf.writeUInt32BE(0xcafebabe, 0); buf.writeUInt32BE(4, 4);
    [0x01000007, 0x0100000c, 7, 12].forEach((cpu, i) => buf.writeUInt32BE(cpu, 8 + i * 20));
    const f = path.join(root, 'fat');
    await fs.writeFile(f, buf);
    const r = await leanRecon({ real: f, kind: 'file', trustedDirs: [] });
    expect(JSON.stringify(r.observations)).toContain('universal: x86_64, arm64, i386, arm');
  });

  it('partial (deadline) recon is not cached as if complete', async () => {
    const root = await mk(); const home = await mk();
    await makeApp(path.join(root, 'app'), { 'a.js': 'module.exports = {};\n', 'package.json': '{"name":"x"}' });
    const opts = { projectRoot: root, homeDir: home, op: 'recon', target: 'app', forceStatic: true, gap: 'g' };
    const first = await runTechIntel({ ...opts, config: { timeoutMs: -1000 }, question: 'q1' });
    expect(first.status).toBe('completed');
    expect(first.envelope.limitations.join(' ')).toMatch(/deadline/);
    const second = await runTechIntel({ ...opts, question: 'q2' });
    expect(second.status).toBe('completed');
    expect(second.cacheHit).toBe(false);
    expect(second.envelope.limitations.join(' ')).not.toMatch(/deadline/);
  });
});
