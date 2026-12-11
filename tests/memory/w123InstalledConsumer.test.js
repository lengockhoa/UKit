// @test-size medium
// V5-17 (wave 12, N=3): ordinary installed outcome in a disposable consumer. The caller and the artifact
// version are verified first, then the installed lane is exercised: recall diagnosis withholds sensitive
// text. Temp HOME, no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REPO } from './w92Harness.js';
import { addRecord } from '../../src/core/memory/storeV2.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

let base; let home; let proj; let env; let projectId;
const BIN = path.join(REPO, 'bin', 'ukit');
const pkgVersion = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;
const ukit = (args) => spawnSync(process.execPath, [BIN, ...args], { cwd: proj, env, encoding: 'utf8', timeout: 30000, input: '' });

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w123-cons-')));
  home = path.join(base, 'home'); fs.mkdirSync(home);
  proj = path.join(base, 'a', 'app'); fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ name: 'app' }));
  env = { ...process.env, HOME: home };
  const r = ukit(['install', '--tools=none']);
  if (r.status !== 0) throw new Error(`install failed: ${r.stdout}${r.stderr}`);
  ({ projectId } = await resolveProjectIdentity(proj, { homeDir: home, mint: false }));
}, 60000);
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

describe('w123 installed consumer evidence', () => {
  // V5-17 #477
  it('the installed outcome comes from the exact executable and artifact version under test', () => {
    expect(fs.realpathSync(BIN)).toBe(path.join(REPO, 'bin', 'ukit')); // executable identity: the repo bin, not a PATH lookalike
    expect(ukit(['--version']).stdout.trim()).toBe(`ukit ${pkgVersion}`);
    const meta = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
    expect(meta.version).toBe(pkgVersion); // the consumer was installed by this artifact version
    for (const f of ['memory-policy.mjs', 'memory-recall.mjs', 'reinject-context.mjs']) {
      const a = fs.readFileSync(path.join(proj, '.claude', 'ukit', 'runtime', f));
      expect(a.equals(fs.readFileSync(path.join(REPO, 'template_project', '.claude', 'ukit', 'runtime', f))), f).toBe(true);
    }
    expect(fs.existsSync(path.join(proj, '.ukit', 'storage', 'config.json'))).toBe(true); // ordinary install outcome
  });

  // V5-17 #417
  it('installed recall diagnosis is actionable without raw paths or forgotten text after caller and version are verified', async () => {
    expect(ukit(['--version']).stdout.trim()).toBe(`ukit ${pkgVersion}`);
    const keep = await addRecord(proj, { type: 'project_rule', scope: 'repo', text: `walrus export config lives at ${proj}/secrets/prod.env`, createdBy: 'tester', projectId }, { homeDir: home });
    const gone = await addRecord(proj, { type: 'project_rule', scope: 'repo', text: 'walrus export forgotten passphrase is orchid', createdBy: 'tester', projectId }, { homeDir: home });
    expect(ukit(['memory', 'forget', gone.id]).status).toBe(0);
    const r = ukit(['memory', 'recall', 'walrus', 'export', '--explain', '--json']);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain(proj);
    expect(r.stdout).not.toContain('orchid');
    expect(r.stdout).not.toContain(gone.id);
    const d = JSON.parse(r.stdout);
    expect(d.hits.map((h) => h.id)).toEqual([keep.id]);
    expect(d.hits[0]).toMatchObject({ projectMatch: 'match', status: 'active' });
    expect(d.excluded.forgottenOrArchived).toBe(1);
  });
});
