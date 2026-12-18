// @test-size medium
// b28 lane R (V5-18:254/313/348/419): one real install of the shipped package into a disposable consumer (HOME isolated, in
// beforeAll). The tools under test (source CLI, managed Skill, parser) are proven to run the accepted master revision:
// the package version is stamped in install.json, the installed tree is byte-identical to the packaged artifact, the
// managed Skill is exercised, symbol precision is compared installed-vs-source, the installed caller is resolved
// from the install record before concurrent patches stay scoped, and package, Skill and consumer entries agree on a
// contract-covered material input variation. Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  REPO, SOURCE_INDEX_DIR, BASE_FILES, cleanTmp, field, filesById, hits, idx, makeRepo, query, refresh, symbol, symbolRows, write,
} from '../b27/_indexFixture.js';
import { openInstalledProject, treeBytes } from '../b27/_installedProject.js';
import { startRace, sleep } from '../b27/_patch-helpers.js';

const require = createRequire(import.meta.url);
const PKG_VERSION = require('../../../package.json').version;
const MANAGED_SKILL = '.claude/skills/project-intelligence/SKILL.md';
const SAFE_PATCH_REL = '.claude/ukit/index/safe-patch.mjs';

let ctx; let skillCmdPath; let skillIndexDir;
beforeAll(async () => {
  ctx = openInstalledProject('ukit-b28-r1-');
  await ctx.install(PKG_VERSION);
  const skill = fs.readFileSync(path.join(ctx.proj, MANAGED_SKILL), 'utf8');
  const m = skill.match(/node (\.claude\/ukit\/index\/refresh-index\.mjs)/); // the command the managed Skill tells the agent to run
  skillCmdPath = m ? path.join(ctx.proj, m[1]) : null;
  skillIndexDir = skillCmdPath ? path.dirname(skillCmdPath) : null;
}, 60000);
afterAll(() => ctx?.close());
afterEach(cleanTmp);

const installedOpts = () => ({ indexDir: ctx.installedIndexDir, cwd: ctx.proj });

describe('b28 lane R: installed tools run the accepted master revision', () => {
  it('[V5-18:254] the source CLI, managed Skill and parser tools under test are the accepted master revision: package version stamped in install.json, installed tree byte-identical to the packaged artifact, the Skill-named command really serves a query, and installed parser answers equal the packaged-source answers', () => {
    // accepted master revision: the shipped package version is what the install recorded
    const meta = JSON.parse(fs.readFileSync(path.join(ctx.proj, '.claude/ukit/.ukit/install.json'), 'utf8'));
    expect(meta.version).toBe(PKG_VERSION);
    // artifact scope: every installed managed byte equals the packaged artifact of that revision (source CLI + parser tools + Skill)
    const pkg = treeBytes(path.join(REPO, 'template_project', '.claude', 'ukit'));
    const inst = treeBytes(path.join(ctx.proj, '.claude', 'ukit'));
    const missing = Object.keys(pkg).filter((f) => !(f in inst));
    const differing = Object.keys(pkg).filter((f) => f in inst && !pkg[f].equals(inst[f]));
    expect({ missing, differing }).toEqual({ missing: [], differing: [] });
    // managed Skill: installed bytes are the packaged bytes and the command it names exists and is exercised
    expect(fs.readFileSync(path.join(ctx.proj, MANAGED_SKILL)).equals(fs.readFileSync(path.join(REPO, 'template_project', MANAGED_SKILL)))).toBe(true);
    expect(skillCmdPath).not.toBeNull();
    expect(fs.existsSync(skillCmdPath)).toBe(true);
    expect(skillIndexDir).toBe(ctx.installedIndexDir);
    const skillRoot = makeRepo();
    const r = refresh(skillRoot, [], { indexDir: skillIndexDir, cwd: ctx.proj });
    expect([r.status, field(r.out, 'mode')]).toEqual([0, 'full']);
    const q = query(skillRoot, 'mergeSprocket', [], { indexDir: skillIndexDir, cwd: ctx.proj });
    expect([q.status, hits(q.out)[0]]).toEqual([0, 'src/gamma.js']);
    // parser tools at the same revision: the installed copy's exact symbol answer equals the packaged source copy's
    const viaSource = symbolRows(symbol(makeRepo(), 'mergeSprocket', { indexDir: SOURCE_INDEX_DIR }).out);
    const viaInstalled = symbolRows(symbol(skillRoot, 'mergeSprocket', installedOpts()).out);
    expect(viaInstalled).toEqual(viaSource);
    expect(viaSource).toEqual([{ name: 'mergeSprocket', file: 'src/gamma.js', line: 3 }]); // parser precision, exact row
  });

  it('[V5-18:313] parser and symbol precision is proven through the ordinary installed path: the installed CLI parses a nested-symbol fixture into exactly the same artifact as the packaged source CLI, with hand-checked line positions', () => {
    const files = {
      '.gitignore': '.cache/\n.claude/\n',
      'src/order.js': [
        'export class Dispatch {',
        '  constructor() {',
        '    this.count = 0;',
        '  }',
        '  dispatchOrder(task) {',
        '    const wrap = (n) => n + 1;',
        '    return wrap(task) + this.count;',
        '  }',
        '  async flushQueue() {',
        '    return Promise.resolve(this.count);',
        '  }',
        '}',
        'export function outerOnly() {',
        '  function deeplyNested() {',
        '    return 7;',
        '  }',
        '  return deeplyNested;',
        '}',
      ].join('\n') + '\n',
    };
    const a = makeRepo(files); // indexed by the packaged source CLI
    const b = makeRepo(files); // indexed by the ordinary installed CLI
    expect([refresh(a, [], { indexDir: SOURCE_INDEX_DIR }).status, refresh(b, [], installedOpts()).status]).toEqual([0, 0]);
    // the parsed symbol artifacts are identical, name by name, line by line (packaging changes nothing)
    const srcSymbols = idx(a, 'symbols').items.map((s) => JSON.stringify(s)).sort();
    const instSymbols = idx(b, 'symbols').items.map((s) => JSON.stringify(s)).sort();
    expect(instSymbols).toEqual(srcSymbols);
    const names = idx(a, 'symbols').items.map((s) => s.name).sort();
    expect(names).toEqual(['Dispatch', 'deeplyNested', 'dispatchOrder', 'flushQueue', 'outerOnly', 'wrap']);
    // precision: hand-checked exact positions, asserted on the INSTALLED copy's own artifact
    const byName = Object.fromEntries(idx(b, 'symbols').items.map((s) => [s.name, s]));
    expect(byName.dispatchOrder).toMatchObject({ name: 'dispatchOrder', filePath: 'src/order.js', line: 5 });
    expect(byName.flushQueue).toMatchObject({ name: 'flushQueue', filePath: 'src/order.js', line: 9 });
    expect(byName.deeplyNested).toMatchObject({ name: 'deeplyNested', filePath: 'src/order.js', line: 14 });
    // and the installed CLI answers a symbol query with exactly those rows
    expect(symbolRows(symbol(b, 'flushQueue', installedOpts()).out)).toEqual([{ name: 'flushQueue', file: 'src/order.js', line: 9 }]);
    expect(Object.keys(filesById(b))).toEqual(['src/order.js']);
  });

  it('[V5-18:348] installed-consumer evidence names the artifact version and resolves the caller from the install record before concurrent patches stay scoped and consistent', async () => {
    // artifact version clause: install.json records the shipped version and the installed entry bytes equal the packaged build
    const metaPath = path.join(ctx.proj, '.claude/ukit/.ukit/install.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    expect(meta.version).toBe(PKG_VERSION);
    const managedRecord = (meta.files ?? []).find((f) => f.p === SAFE_PATCH_REL);
    expect(managedRecord).toBeTruthy(); // the install record names the installed caller
    // caller resolution: resolved from the product's own install record (not supplied by this test)
    const installedCaller = path.join(ctx.proj, managedRecord.p);
    expect(fs.existsSync(installedCaller)).toBe(true);
    expect(fs.readFileSync(installedCaller).equals(fs.readFileSync(path.join(REPO, 'template_project', SAFE_PATCH_REL)))).toBe(true);
    // concurrent operation stays scoped and consistent as installed-consumer evidence: the recorded installed caller and
    // the template copy race on one file and both patches land through the project's shared lock dir
    const file = path.join(ctx.proj, 'shared.txt');
    fs.writeFileSync(file, 'slot-0: old\nslot-1: old\n');
    const holdSignal = path.join(ctx.proj, 'held.flag');
    const fakeTmp = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ukit-b28-r1-tmp-')));
    const env = { TMPDIR: fakeTmp, TMP: fakeTmp, TEMP: fakeTmp };
    const r = await startRace(ctx.proj, [
      { module: installedCaller, file: 'shared.txt', anchor: 'slot-0:', old: 'slot-0: old', new: 'slot-0: installed', delayMs: 700, holdSignal },
      { file: 'shared.txt', anchor: 'slot-1:', old: 'slot-1: old', new: 'slot-1: template', delayMs: 1 },
    ], env);
    r.release();
    const end = Date.now() + 15000;
    while (!fs.existsSync(holdSignal) && Date.now() < end) await sleep(5);
    const lockDir = path.join(ctx.proj, '.ukit', 'storage', 'locks', 'safe-patch');
    const during = fs.existsSync(lockDir) ? fs.readdirSync(lockDir) : [];
    const out = await r.results();
    r.cleanup();
    expect(out.map((o) => o.ok)).toEqual([true, true]); // a lockless race would refuse one as stale
    expect(fs.readFileSync(file, 'utf8')).toBe('slot-0: installed\nslot-1: template\n'); // consistent: both effects, none lost
    expect(during.length).toBe(1); // scoped: the lock lives in the project runtime storage
    expect(fs.existsSync(path.join(fakeTmp, 'ukit-safe-patch-locks'))).toBe(false);
    fs.rmSync(fakeTmp, { recursive: true, force: true });
  });

  it('[V5-18:419] the package, managed Skill and actual consumer entries all check a material input variation covered by the contract: a full refresh and a hinted incremental refresh produce the contract fields for every entry, identically', () => {
    const entries = {
      'package CLI': { indexDir: SOURCE_INDEX_DIR },
      'managed Skill command': { indexDir: skillIndexDir, cwd: ctx.proj },
      'actual consumer (installed)': installedOpts(),
    };
    const variants = { full: [], hinted: ['--changed', 'src/gamma.js'] };
    const seen = {};
    for (const [name, args] of Object.entries(variants)) {
      const results = Object.entries(entries).map(([label, opts]) => {
        const root = makeRepo();
        if (name === 'hinted') {
          expect(refresh(root, [], opts).status).toBe(0); // the hinted variant needs a prior index to merge into
          const gammaPath = path.join(root, 'src/gamma.js');
          fs.writeFileSync(gammaPath, `${fs.readFileSync(gammaPath, 'utf8')}// touched\n`); // the material input change
        }
        const r = refresh(root, args, opts);
        expect(r.status).toBe(0);
        return { label, mode: field(r.out, 'mode'), parsed: field(r.out, 'parsed'), reused: field(r.out, 'reused') };
      });
      expect(results.map((x) => x.label)).toEqual(Object.keys(entries)); // every entry really ran
      const shapes = results.map(({ label, ...rest }) => rest);
      expect(shapes[1]).toEqual(shapes[0]); // Skill entry matches the package entry
      expect(shapes[2]).toEqual(shapes[0]); // actual consumer matches too
      seen[name] = shapes[0];
    }
    expect(seen.full).toEqual({ mode: 'full', parsed: '4', reused: '0' }); // contract: full parses everything
    expect(seen.hinted).toEqual({ mode: 'incremental', parsed: '1', reused: '3' }); // contract: hint merges one file
    expect(seen.full.mode).not.toBe(seen.hinted.mode); // and the input variation is material, not two identical runs
  });
});
