import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildReport, main, rangeAdmits, supportedNodeFloor, tryVersion } from '../../scripts/release/check-rea-upstream.mjs';

const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const regFile = (obj) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rea-up-')); dirs.push(d); const f = path.join(d, 'r.json'); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
const SEVEN = '^22.23.4 || ^24.22.1 || >=26.12.1';

describe('rangeAdmits', () => {
  it.each([['^22.19.0 || ^24.11.0 || >=26.0.0', '22.22.1', true], [SEVEN, '22.22.1', false], [SEVEN, '20.0.0', false], [SEVEN, '26.12.1', true], ['>=20', '20.0.0', true], ['', '20.0.0', false]])('%s @ %s', (r, v, ok) => expect(rangeAdmits(r, v)).toBe(ok));
  it('floor from package engines', () => expect(supportedNodeFloor({ engines: { node: '>=20' } })).toBe('20.0.0'));
});

describe('buildReport', () => {
  it('flags 7.0.0 as excluding the floor and ignores older/prerelease', () => {
    const rep = buildReport({ versions: ['6.6.0', '6.7.0', '7.0.0-rc.1', '7.0.0'], engines: { '7.0.0': { node: SEVEN } }, 'dist-tags': { latest: '7.0.0' } }, { pin: '6.7.0', floor: '20.0.0' });
    expect(rep.newer.map((n) => n.version)).toEqual(['7.0.0']);
    expect(rep.newer[0]).toMatchObject({ engine: SEVEN, admitsFloor: false });
    expect(rep.drift).toBe(true);
  });
  it('no drift when pin is newest', () => expect(buildReport({ versions: ['6.7.0'] }, { pin: '6.7.0', floor: '20.0.0' }).drift).toBe(false));
});

describe('main', () => {
  it('prints FAIL engine for 7.0.0 and exits 0', async () => {
    const lines = [];
    const code = await main(['--registry-json', regFile({ versions: ['6.7.0', '7.0.0'], engines: { '7.0.0': { node: SEVEN } }, 'dist-tags': { latest: '7.0.0' } }), '--strict'], { log: (l) => lines.push(l) });
    expect(code).toBe(0);
    expect(lines.join('\n')).toMatch(/7\.0\.0 newer than pin.*FAIL engine/);
  });
  it('registry unavailable degrades to a warning, exit 0 even with --strict', async () => {
    const lines = [];
    const code = await main(['--strict'], { log: (l) => lines.push(l), runner: () => ({ status: 1, stdout: '', stderr: 'ENOTFOUND' }) });
    expect(code).toBe(0); expect(lines.join('\n')).toMatch(/WARNING: registry unavailable/);
  });
  it('script error exits non-zero only with --strict', async () => {
    const bad = regFile({}); fs.writeFileSync(bad, '{nope');
    expect(await main(['--registry-json', bad], { log: () => {} })).toBe(0);
    expect(await main(['--registry-json', bad, '--strict'], { log: () => {} })).toBe(1);
  });
});

describe('tryVersion (fake runner)', () => {
  const mkRunner = ({ high = 0, helpText = 'analyze-javascript-application inspect-artifact --format', analyzeOut = '{}' } = {}) => (cmd, args) => {
    if (cmd === 'npm' && args[0] === 'install') return { status: 0, stdout: '', stderr: '' };
    if (cmd === 'npm' && args[0] === 'audit') return { status: 0, stdout: JSON.stringify({ metadata: { vulnerabilities: { high, critical: 0 } } }), stderr: '' };
    if (args.includes('--help')) return { status: 0, stdout: helpText, stderr: '' };
    return { status: 0, stdout: analyzeOut, stderr: '' };
  };
  const base = { fixture: '/f', reaInvocationFlags: ['analyze-javascript-application', 'inspect-artifact', '--format'] };
  it('all PASS', () => {
    const c = tryVersion('9.9.9', { ...base, runner: mkRunner(), missingEvidenceKeys: () => [] });
    expect(c.map((x) => x.ok)).toEqual([true, true, true, true]);
  });
  it('audit, schema and flag failures reported per check', () => {
    const c = tryVersion('9.9.9', { ...base, runner: mkRunner({ high: 2, helpText: 'nothing' }), missingEvidenceKeys: () => ['subject'] });
    expect(c.filter((x) => !x.ok).map((x) => x.name)).toEqual(['audit', 'evidence-schema', 'cli-flags']);
  });
});
