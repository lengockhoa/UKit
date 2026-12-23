// @test-size medium
// b30 lane cfg — exhaustive-negation for the release provenance tail row (V5-19:120). The master
// sentence reads "Keep legitimate custom settings and ownership protections effective along event
// identity and current operation provenance": a setting can only be dropped along a path that consumes
// it. The test enumerates EVERY .ukit/storage/config.json read site transitively reachable from the
// real named modules with the repaired walker (non-literal dynamic imports + indirection): the
// installJournal.js closure is genuinely site-free, but verify-release.mjs:167's non-literal dynamic
// import (pathToFileURL(path.join(rootDir, 'template_project/.claude/ukit/index/test-batches.mjs')))
// reaches test-batches.mjs's closure, which contains REAL config.json read sites (uve.mjs:829
// semanticEnabledIn — the audit-named site — plus uve-resources.mjs:256, semantic-lane.mjs and
// unic-decision.mjs). The tests then drive the real entry points: the real install journal
// (event identity + operation provenance records) in-process with the builtin fs instrumented, and the
// REAL verify-release.mjs entry point in a child run (temp candidate repo) with the child's fs
// instrumented — the verifier imports only availableMemoryMb from test-batches and its invocation
// provenance comes from UKIT_VERIFY_* env knobs only, and the (source-agnostic) instrumented run
// consumes zero config.json bytes: none of the enumerated sites is executed. Cases: 2
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCfgRead } from './_cfg-recorder.js';
import { cleanTmp, enumerateConfigSites, makeChildRecorder, mkTmp, readChildCfgReads, REPO } from './_cfg-helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFileSync: wrap(mod.readFileSync), readFile: wrap(mod.readFile) };
  const def = { ...(mod.default ?? {}), ...named };
  if (mod.promises) def.promises = { ...mod.promises, readFile: wrap(mod.promises.readFile) };
  return { ...mod, ...named, default: def };
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const [{ recordCfgRead }, mod] = await Promise.all([import('./_cfg-recorder.js'), importOriginal()]);
  const wrap = (fn) => (p, ...a) => { recordCfgRead(p); return fn(p, ...a); };
  const named = { readFile: wrap(mod.readFile) };
  return { ...mod, ...named, default: { ...(mod.default ?? mod), ...named } };
});

import {
  InstallJournal,
  describeInterruption,
  journalPathFor,
  readJournal,
  recordGlobalRollback,
} from '../../../src/core/installJournal.js';
import { cfgJsonReads, resetCfgReads } from './_cfg-recorder.js';

const ENTRIES_JOURNAL = ['src/core/installJournal.js'];
const ENTRIES_VERIFY = ['scripts/release/verify-release.mjs'];
// the TRUE enumerated config.json read-site files over the verify-release closure (audit fix round:
// the old assertion of zero sites for verify-release.mjs was false — its non-literal dynamic import
// at line 167 pulls test-batches.mjs, whose closure reaches uve.mjs and other real read sites)
const VERIFY_SITE_FILES = [
  'template_project/.claude/ukit/index/edit-graph.mjs', // this one, index-core and token-utils: reached through uve-change.mjs, loaded for `plan --json|--explain` only
  'template_project/.claude/ukit/index/lib/index-core.mjs',
  'template_project/.claude/ukit/index/lib/kit.mjs', // the shared reader of the project configuration over the one in the home directory
  'template_project/.claude/ukit/index/lib/semantic-lane.mjs',
  'template_project/.claude/ukit/index/unic-decision.mjs',
  'template_project/.claude/ukit/index/uve-preflight.mjs',
  'template_project/.claude/ukit/index/uve-resources.mjs',
  'template_project/.claude/ukit/index/uve-shadow.mjs', // copies the project config into the calibration sandbox
  'template_project/.claude/ukit/index/uve.mjs',
  'template_project/.claude/ukit/runtime/token-utils.mjs',
];

afterEach(() => { cleanTmp(); });
beforeEach(() => { resetCfgReads(); });

const expectNoCfgConsumed = () => expect(cfgJsonReads()).toEqual([]);

describe('b30 lane cfg: verify-release.mjs + installJournal.js consume zero config.json along event identity and current operation provenance', () => {
  it('[V5-19:120] the enumerated config surface is empty and the real install journal (event identity + provenance records) consumes zero config reads', async () => {
    expect(enumerateConfigSites(REPO, ENTRIES_JOURNAL).sites).toEqual([]);
    const root = mkTmp('ukit-b30cfg-journal-');
    const meta = path.join(root, 'install-meta.json');
    resetCfgReads();
    // event identity: the journal record IS the durable identity of one install operation
    const j = new InstallJournal(meta);
    expect(journalPathFor(meta)).toBe(path.join(root, 'install.journal.json'));
    await j.begin({ version: '5.2.74', planned: ['a.txt', 'b.txt'] });
    await j.phase('apply');
    await j.pruneIntent(path.join(root, 'old.txt'), 'sha1:old');
    await j.pruneDone(path.join(root, 'old.txt'));
    await j.complete();
    // a completed operation removes its journal: no leftover file = nothing interrupted
    expect(fs.existsSync(journalPathFor(meta))).toBe(false);
    expect(await readJournal(meta)).toBeNull();
    expect(describeInterruption(await readJournal(meta))).toBeNull();
    // current operation provenance: an interrupted run reports the exact phase it died in
    const j2 = new InstallJournal(meta);
    await j2.begin({ version: '5.2.75', planned: ['c.txt'] });
    await j2.phase('prune');
    const interrupted = describeInterruption(await readJournal(meta));
    expect(interrupted).toMatchObject({ interrupted: true, phase: 'prune', version: '5.2.75', plannedWrites: 1 });
    // a recorded rollback keeps the provenance without ever reading like an interrupted install
    expect(await recordGlobalRollback(meta, { from: '5.2.75', to: '5.2.74', ok: true })).toBe(true);
    const rolled = await readJournal(meta);
    expect(rolled.globalRollback).toMatchObject({ from: '5.2.75', to: '5.2.74', ok: true });
    expectNoCfgConsumed();
  });

  it('[V5-19:120-verify] the REAL verify-release.mjs entry point records its run identity/provenance and consumes zero config.json reads in a real child run', async () => {
    // true closure set: the audit-named uve.mjs read (behind verify-release.mjs:167's non-literal
    // dynamic import into test-batches.mjs) plus the rest of the reachable index-lane reads
    const { sites } = enumerateConfigSites(REPO, ENTRIES_VERIFY);
    // one site in uve.mjs is the read inside semanticEnabledIn, wherever that function currently stands
    const uveLines = fs.readFileSync(path.join(REPO, 'template_project/.claude/ukit/index/uve.mjs'), 'utf8').split('\n');
    const from = uveLines.findIndex((l) => l.includes('function semanticEnabledIn'));
    const semanticSite = from + 1 + uveLines.slice(from).findIndex((l) => l.includes('config.json'));
    expect([...new Set(sites.map((s) => s.file))].sort()).toEqual(VERIFY_SITE_FILES);
    // every line of uve.mjs that joins and reads the project config, no more and no fewer
    const uveFile = 'template_project/.claude/ukit/index/uve.mjs';
    const reads = fs.readFileSync(path.join(REPO, uveFile), 'utf8').split('\n').flatMap((l, i) => (/readJson\(path\.join\(root, '\.ukit', 'storage', 'config\.json'\)\)/.test(l) ? [i + 1] : []));
    expect(reads).toHaveLength(2); expect(reads).toContain(semanticSite);
    expect(sites.filter((s) => s.file === uveFile).map((s) => s.line)).toEqual(reads);
    const resourcesFile = 'template_project/.claude/ukit/index/uve-resources.mjs'; // wherever its one read of the project config stands
    const own = fs.readFileSync(path.join(REPO, resourcesFile), 'utf8').split('\n').flatMap((l, i) => (/'storage', 'config\.json'/.test(l) ? [i + 1] : []));
    expect(own).toHaveLength(1); expect(sites.filter((s) => s.file === resourcesFile).map((s) => s.line)).toEqual(own);
    // a minimal real candidate repo: the verifier needs a git checkout + package.json
    const root = mkTmp('ukit-b30cfg-verify-');
    const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@example.invalid');
    git('config', 'user.name', 'T');
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'cfg-candidate', version: '5.2.74' }));
    fs.writeFileSync(path.join(root, 'a.txt'), 'candidate\n');
    git('add', '-A');
    git('commit', '-qm', 'seed');
    const rec = makeChildRecorder(mkTmp('ukit-b30cfg-verifyrec-'));
    await new Promise((resolve) => {
      execFile(process.execPath, [path.join(REPO, 'scripts', 'release', 'verify-release.mjs')], {
        cwd: root,
        encoding: 'utf8',
        timeout: 180_000,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          NODE_OPTIONS: `--require ${rec.preload}`,
          UKIT_CFG_RECORDER_OUT: rec.out,
          UKIT_VERIFY_NO_LOCK: '1',
          UKIT_VERIFY_NO_TMP_PREFLIGHT: '1',
        },
      }, (_err, stdout) => {
        // the REAL verifier ran: candidate identity + run evidence directory recorded (first failing
        // phase in a bare candidate aborts the run with exit != 0 — that is expected here)
        expect(stdout).toContain('[release:verify] Candidate');
        expect(stdout).toContain('run evidence');
        expect(stdout).toContain('DAG:');
        resolve();
      });
    });
    // the verifier process's own fs surface (the named provenance/identity code) read no config.json
    const childReads = readChildCfgReads(rec.out) ?? [];
    expect(childReads.filter((p) => /config\.json/i.test(p))).toEqual([]);
  });
});
