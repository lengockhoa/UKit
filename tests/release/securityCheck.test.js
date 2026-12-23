// The security phase of release:verify (UVE:436, UVE:440).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BLOCKING, CRATE_ADVISORIES, NPM_ADVISORIES, crateTree, npmTree, securityCheck } from '../../scripts/release/security-check.mjs';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';
import { REPO, cleanup, fixture, guardRun, passing, tool, verify } from './w108VerifierHarness.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-sec-'));
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); cleanup(); });
const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); };
put('package.json', JSON.stringify({ dependencies: { a: '^1.0.0' }, devDependencies: { dev: '1.0.0' } }));
put('yarn.lock', '# yarn lockfile v1\n\n\na@^1.0.0:\n  version "1.2.3"\n  resolved "x"\n  dependencies:\n    "@s/b" "^2.0.0 || ^3.0.0"\n\n"@s/b@^2.0.0 || ^3.0.0", "@s/b@^3.0.0":\n  version "3.1.0"\n\ndev@1.0.0:\n  version "1.0.0"\n');
put('native/Cargo.lock', 'version = 3\n\n[[package]]\nname = "own"\nversion = "0.1.0"\n\n[[package]]\nname = "serde_json"\nversion = "1.0.154"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n');
put('src/ok.js', 'const secret = readIntegrityKeyOfThisProject();\n');
const net = ({ npm = {}, crates = [{}], down = [] } = {}) => { const asked = []; return Object.assign(async (url, o) => { asked.push({ url, body: JSON.parse(o.body) }); if (down.includes(url)) throw new Error('unreachable'); return { ok: true, json: async () => (url === NPM_ADVISORIES ? npm : { results: crates }) }; }, { asked }); };
const go = (fetchFn, files = ['src/ok.js']) => securityCheck({ root: dir, fetchFn, list: () => files });
const adv = (severity) => ({ '@s/b': [{ severity, title: 'T', url: 'https://example.invalid/1' }] });

describe('security phase of the release verification', () => {
  it('looks up every shipped dependency with its locked version, sends nothing else, and passes when nothing is known', async () => {
    const f = net(); expect(await go(f)).toMatchObject({ verdict: 'PASS', exitCode: 0, npm: 2, crates: 1, files: 1 });
    expect(f.asked).toEqual([{ url: NPM_ADVISORIES, body: { a: ['1.2.3'], '@s/b': ['3.1.0'] } }, { url: CRATE_ADVISORIES, body: { queries: [{ package: { name: 'serde_json', ecosystem: 'crates.io' }, version: '1.0.154' }] } }]);
    expect(() => npmTree({ dependencies: { gone: '^1' } }, 'a@1:\n  version "1"\n')).toThrow('no entry for gone@^1');
    const real = [npmTree(JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'))), fs.readFileSync(path.join(REPO, 'yarn.lock'), 'utf8')), crateTree(fs.readFileSync(path.join(REPO, 'native/Cargo.lock'), 'utf8'))];
    expect(real[0].yaml).toHaveLength(1); expect(real[1].map((c) => c.name)).toContain('serde_json');
  });

  it('a known high or critical npm advisory and any crate advisory block; a lower one is shown and does not', async () => {
    for (const s of BLOCKING) expect((await go(net({ npm: adv(s) }))).exitCode, s).toBe(1);
    const low = await go(net({ npm: adv('moderate') })); expect([low.verdict, low.advisories]).toEqual(['PASS', [expect.objectContaining({ name: '@s/b', severity: 'moderate', blocking: false })]]);
    expect(await go(net({ crates: [{ vulns: [{ id: 'RUSTSEC-2026-0650' }] }] }))).toMatchObject({ verdict: 'FAIL', exitCode: 1, advisories: [{ name: 'serde_json', title: 'RUSTSEC-2026-0650' }] });
  });

  it('a source that cannot be reached, answers for too few crates, or a package that cannot be listed is "not checked", never clean', async () => {
    for (const f of [net({ down: [NPM_ADVISORIES] }), net({ down: [CRATE_ADVISORIES] }), net({ crates: [] })]) expect(await go(f)).toMatchObject({ verdict: 'NOT-CHECKED', exitCode: 3 });
    expect(await go(net(), [])).toMatchObject({ verdict: 'NOT-CHECKED', unchecked: ['packed files: npm pack lists no file'] });
    expect(await go(net({ npm: adv('high'), down: [CRATE_ADVISORIES] }))).toMatchObject({ verdict: 'FAIL' }); // a finding outranks a gap
  });

  it('a credential in a packed file blocks and is named by file and kind, without its value', async () => {
    const value = ['ghp', 'A1b2'.repeat(9)].join('_'); put('src/leak.js', `const t = '${value}';\n`);
    const r = await go(net(), ['src/ok.js', 'src/leak.js']);
    expect(r).toMatchObject({ verdict: 'FAIL', secrets: [{ file: 'src/leak.js', labels: ['GitHub token'] }] }); expect(JSON.stringify(r)).not.toContain(value);
  });

  it.skipIf(process.platform === 'win32')('UVE:436 UVE:440 release:verify always runs it, whatever changed, and neither a finding nor an unreachable source can be published', () => {
    for (const code of [1, 3]) {
      const { root, bin } = fixture({ commit: true }); passing(bin);
      fs.writeFileSync(path.join(root, 'NOTES.md'), 'a change nowhere near a dependency\n');
      const good = verify(root, bin); const at = good.run.phases.find((p) => p.label.startsWith('Security check'));
      expect([good.r.status, at.args, at.nativeExitCode]).toEqual([0, ['security:check'], 0]);
      tool(bin, 'yarn', `case "$*" in *security:check*) exit ${code};; esac\n${fakeCoreLaneShell()}\nexit 0`);
      const bad = verify(root, bin); expect(bad.r.status).not.toBe(0); expect(bad.run.gate).toMatchObject({ decision: 'refuse', reason: expect.stringContaining('Security check') });
      expect(guardRun(root, path.join(bad.evidence, 'result.json')).status).not.toBe(0);
      const cut = path.join(good.evidence, 'result.json'); const run = JSON.parse(fs.readFileSync(cut, 'utf8'));
      fs.writeFileSync(cut, JSON.stringify({ ...run, phases: run.phases.filter((p) => p !== run.phases.find((x) => x.label === at.label)) }));
      const g = guardRun(root, cut); expect(g.status).not.toBe(0); expect(g.out).toContain('phase evidence incomplete');
    }
  }, 120_000);
});
