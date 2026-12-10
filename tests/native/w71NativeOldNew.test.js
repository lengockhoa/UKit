// V5-12 native and deterministic path: old (JS reference) vs new (native) on the committed fixture, with fallback on native failure.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { discoverProjectFiles } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { resetNativeBackendCache, getLastNativeStatus } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { classifyResults, comparePair } from '../../scripts/bench/native-parity.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const repo = path.resolve(import.meta.dirname, '..', '..');
const fixtureDir = path.join(repo, 'tests', 'fixtures', 'native-parity');
const labels = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'labels.json'), 'utf8'));
const hostBin = resolveHostBinary();
const tmps = [];
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
const use = (n, b) => { for (const [k, v] of [['UKIT_NATIVE', n], ['UKIT_NATIVE_BIN', b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } resetNativeBackendCache(); };
beforeEach(() => resetNativeBackendCache());
afterEach(() => { use(saved.n, saved.b); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

const copyProject = () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w71-'))); tmps.push(d);
  fs.cpSync(path.join(fixtureDir, 'project'), d, { recursive: true });
  return d;
};
const records = (root, files) => files.map((f) => ({ path: path.relative(root, f.absolutePath).split(path.sep).join('/'), sha256: f.sha256 ?? null }));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const truthOf = (root) => Object.fromEntries(labels.expected.map((r) => [r, sha(path.join(root, r))]));

const classified = (root, files) => classifyResults(records(root, files), labels, truthOf(root));

describe.skipIf(!hostBin || process.platform === 'win32')('V5-12 old vs new discovery path on the committed fixture', () => {
  // V5-12 #342 #144
  it('native and JS discovery agree on labeled normal and malformed inputs: same classes, same digests', async () => {
    const root = copyProject();
    use('', hostBin);
    const nat = await discoverProjectFiles(root);
    expect(getLastNativeStatus()).toMatchObject({ backend: 'native' }); // the new path really ran
    use('0');
    const js = await discoverProjectFiles(root);
    const cn = classified(root, nat); const cj = classified(root, js);
    expect(cj.counts.exactCorrect).toBe(labels.expected.length); // reference is exact on every labeled file, malformed included
    expect(comparePair(cn, cj).identical).toBe(true);
    expect(records(root, nat).sort((a, b) => a.path.localeCompare(b.path))).toEqual(records(root, js).sort((a, b) => a.path.localeCompare(b.path)));
    expect(labels.expected.some((r) => /malformed|truncated|invalid/.test(r))).toBe(true);
  });

  // V5-12 #343
  it('failure behavior: a missing root gives the same empty or error outcome class on both paths', async () => {
    const gone = path.join(os.tmpdir(), `ukit-w71-missing-${process.pid}`);
    const outcome = async () => { try { return { files: (await discoverProjectFiles(gone)).length }; } catch (e) { return { error: e.name }; } };
    use('', hostBin); const nat = await outcome();
    use('0'); const js = await outcome();
    expect(nat).toEqual(js);
  });
});

describe.skipIf(process.platform === 'win32')('V5-12 recovery when the native path fails', () => {
  // V5-12 #148
  it('a crashing native binary falls back to the JS records, records why, and keeps reporting the same reason on later calls', async () => {
    const root = copyProject();
    const bins = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w71b-'))); tmps.push(bins);
    const bad = path.join(bins, 'fake-native');
    fs.writeFileSync(bad, `#!${process.execPath}\nprocess.stdout.write('not json');process.exit(3)\n`, { mode: 0o755 });
    use('0'); const js = records(root, await discoverProjectFiles(root)).sort((a, b) => a.path.localeCompare(b.path));
    use('', bad);
    const fb = records(root, await discoverProjectFiles(root)).sort((a, b) => a.path.localeCompare(b.path));
    expect(fb).toEqual(js);
    expect(getLastNativeStatus()).toMatchObject({ backend: 'js', reason: 'crashed' });
    await discoverProjectFiles(root);
    expect(getLastNativeStatus()).toMatchObject({ backend: 'js', reason: 'crashed' });
  });

  // V5-12 #148
  it('a missing binary override falls back to JS with reason not-installed', async () => {
    const root = copyProject();
    use('', path.join(os.tmpdir(), 'no-such-ukit-native'));
    const files = await discoverProjectFiles(root);
    expect(getLastNativeStatus()).toMatchObject({ backend: 'js', reason: 'not-installed' });
    expect(files.length).toBeGreaterThan(0);
  });
});
