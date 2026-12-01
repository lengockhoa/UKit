// Real rea-agents run. Set UKIT_REA_REAL_ROOT to an `npm ci`-installed lock-profile dir
// (e.g. /tmp/rea-probe-ovr). Skipped otherwise: needs the installed provider tree.
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { finalizeProviderDir, installDirName, providersRoot, readProfile, REA_VERSION } from '../../src/core/techIntel/provider.js';
import { runTechIntel } from '../../src/core/techIntel/run.js';
import { makeApp, tmp } from './helpers.js';

const ROOT = process.env.UKIT_REA_REAL_ROOT;
const d = ROOT ? describe : describe.skip;
const dirs = [];
afterAll(async () => { for (const x of dirs) await fs.rm(x, { recursive: true, force: true }); });

d(`real rea-agents (skipped: set UKIT_REA_REAL_ROOT=${ROOT ?? '<installed provider root>'} to run)`, () => {
  it('analyzes a small js-app through the full pipeline', async () => {
    const home = await tmp(); const proj = await tmp(); dirs.push(home, proj);
    const { profileId, profileId8 } = await readProfile();
    const dir = path.join(providersRoot(home), installDirName(profileId8));
    await fs.mkdir(dir, { recursive: true });
    await fs.cp(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    await fs.rm(path.join(dir, 'node_modules', '.bin'), { recursive: true, force: true });
    await finalizeProviderDir(dir, { profileId });
    await fs.writeFile(path.join(providersRoot(home), 'active.json'), JSON.stringify({ dir: path.basename(dir), version: REA_VERSION, profileId, selfTest: { ok: true } }));
    await makeApp(path.join(proj, 'dist'), { 'index.js': "const express=require('express');module.exports=express;\n", 'package.json': '{"name":"x","dependencies":{"express":"4"}}' });
    const r = await runTechIntel({ projectRoot: proj, homeDir: home, op: 'js-app', target: 'dist', gap: 'g', forceStatic: true, config: { timeoutMs: 100000 } });
    expect(r.status).toBe('completed');
  }, 130000);
});
