// @test-size large
// b37 lane-4 caller inventory (V5-13:041-052) — 5 rows, one literal it() each.
//
// Real drives only: npm pack of this worktree + an isolated global install; the installed-copy
// walk over the six caller families (commands, runtime, hooks, adapters, generated assets,
// tests); installed CLI drives + the installed src/core modules driven in-process. No network,
// no registry reads. Resource profile: npm pack + global install (~2-4 min once), real fixture
// installs, all state under os.tmpdir().
// Split from lane4-inventory.test.js (Group C): every it() block moved byte-identical;
// lane4-helpers.mjs and the module-level pack+install memo untouched (re-paid per worker).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

import {
  ROOT,
  SENTENCES,
  expectGapTie,
  expectRowIdentity,
  gitHead,
  publishRecord,
  installMetaPathOf,
  makeProject,
  runInstalled,
  runInstalledPipeline,
  importInstalled,
  ensureInstalled,
  disposeInstalled,
  installedPackageJson,
  installedWalk,
  inventoryFixture,
  convergeFixture,
  measuredScanDrive,
  decideAdoption,
  driveRecord,
  envOf,
  parseDeliveryStdout,
  ledgerFile,
  ledgerRow,
  kill,
  semverAtLeast,
  versionAtLeast,
  TREE_PACKAGE,
} from './lane4-helpers.mjs';

import {
  baselineRecord,
  captureResource,
  comparisonRecord,
  repeatedWorkClaim,
  repeatedWorkRecord,
  resourceClaim,
  speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';

const deliveryModuleUrl = pathToFileURL(path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs')).href;
const delivery = await import(deliveryModuleUrl);

let ctx;
const withCtx = async () => {
  if (!ctx) ctx = await ensureInstalled();
  return ctx;
};

beforeAll(async () => {
  await withCtx();
}, 600_000);

afterAll(() => {
  disposeInstalled();
});

// Silence the in-process module chatter (pipelines/uninstall warn by design); restores always.
const silenced = async (fn) => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    return await fn();
  } finally {
    log.mockRestore();
    warn.mockRestore();
    err.mockRestore();
  }
};

// Row identity binding: sentence byte-check against the ledger + flip-safe gap tie.
const bindRow = (ws, id) => {
  const row = expectRowIdentity(ws, id);
  expect(expect.getState().currentTestName).toContain(SENTENCES[`${ws}:${id}`]);
  const tie = expectGapTie(ws, id);
  expect(['partial', 'done']).toContain(tie);
  return row;
};

const record = (drive, invocation, expected, observed, terminal) => {
  const rec = driveRecord({
    drive,
    environment: envOf(),
    invocation,
    expected,
    observed,
    terminal: terminal ?? { exitCode: 0, signal: null, ms: 0 },
  });
  expect(Object.keys(rec).sort()).toEqual(['drive', 'environment', 'expected', 'invocation', 'observed', 'terminal']);
  expect(rec.environment.platform).toBe(process.platform);
  return rec;
};

const relOf = (root, abs) => path.relative(root, abs);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const genCache = new Map();
const gen = (ctxValue, args) => {
  const key = JSON.stringify(args);
  if (!genCache.has(key)) genCache.set(key, parseDeliveryStdout(ctxValue, args));
  return genCache.get(key);
};
// ---------------------------------------------------------------------------
// Group C — caller and ownership inventory (V5-13:041-052)
// ---------------------------------------------------------------------------
describe('b37 lane4 — caller and ownership inventory (V5-13:041-052)', () => {
  it('[V5-13:041] "[Implement Caller and ownership inventory] Establish the current implementation and expected effect of commands, runtime, hooks, adapters, generated assets, and tests." — installed-copy walk drives the six-family caller inventory', { timeout: 300_000 }, async () => {
    bindRow('V5-13', '041');
    const ctxValue = await withCtx();
    const walk = await installedWalk(ctxValue);
    const fixture = await inventoryFixture(ctxValue);

    // commands
    expect(walk.commands.files.length).toBeGreaterThan(8);
    expect(walk.commands.dispatchSource).toContain("command === 'install'");
    expect(walk.commands.dispatchSource).toContain("command === 'diff'");
    expect(walk.commands.dispatchSource).toContain("command === 'uninstall'");
    const importing = Object.entries(walk.commands.imports).filter(([, imports]) => imports.length > 0);
    expect(importing.length, 'command modules importing core modules').toBeGreaterThan(8);
    // runtime + hooks
    expect(walk.hooks.events.length).toBeGreaterThan(10);
    expect(walk.runtime.files).toContain('hook-chain-runner.mjs');
    expect(walk.hooks.refs.length).toBeGreaterThan(20);
    for (const ref of walk.hooks.refs) {
      expect(walk.hooks.files, `hook ${ref} referenced by settings but not shipped`).toContain(ref);
    }
    for (const ref of walk.runtime.refs) {
      expect(walk.runtime.files, `runtime ${ref} referenced by settings but not shipped`).toContain(ref);
    }
    // adapters
    expect(walk.adapters.keys).toContain('codex');
    expect(walk.adapters.keys).toContain('omp');
    // generated assets (npm never packs a .gitignore — that one template is legitimately absent)
    expect(walk.generated.manifestFiles).toContain('platform.full.yaml');
    expect(walk.generated.itemCount).toBeGreaterThan(200);
    expect(walk.generated.missingTemplates).toEqual(['.gitignore']);
    // tests (repo-owned; not shipped to npm)
    expect(walk.tests.fileCount).toBeGreaterThan(0);

    // expected effect: a real consumer project received the shipped families
    expect(fs.existsSync(path.join(fixture.root, '.claude/settings.json'))).toBe(true);
    expect(fs.existsSync(path.join(fixture.root, '.claude/ukit/runtime/hook-chain-runner.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(fixture.root, '.claude/commands'))).toBe(true);
    expect(fs.readdirSync(path.join(fixture.root, '.claude/skills')).length).toBeGreaterThan(5);
    expect(fs.existsSync(path.join(fixture.root, 'CLAUDE.md'))).toBe(true);

    record(
      'installed-copy walk over src/cli commands + template settings registrations + adapters registry + manifest items + repo vitest config, with a real consumer project as the effect',
      { families: ['commands', 'runtime', 'hooks', 'adapters', 'generated assets', 'tests'], installedRoot: ctxValue.pkgRoot },
      { shipped: 'every referenced hook/runtime file exists; every manifest sourceTemplate exists', effect: 'consumer project received settings/runtime/commands/skills/CLAUDE.md' },
      { commands: walk.commands.files.length, hookRefs: walk.hooks.refs.length, manifestItems: walk.generated.itemCount, testFiles: walk.tests.fileCount },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it('[V5-13:047] "Group actual duplicates by behavior rather than by filename similarity." — behavior pairs and a near-name non-duplicate drive the grouping', { timeout: 300_000 }, async () => {
    bindRow('V5-13', '047');
    const ctxValue = await withCtx();
    const fixture = await inventoryFixture(ctxValue);
    const walk = await installedWalk(ctxValue);
    const imports = walk.commands.imports;

    // behavior group: project materialization — both command modules import the SAME core owner
    expect(imports['install.js']).toContain('../../core/runInstallPipeline.js');
    expect(imports['diff.js']).toContain('../../core/runInstallPipeline.js');
    // filename-similar but behaviorally distinct: uninstall.js belongs to a different owner
    expect(imports['uninstall.js']).toContain('../../core/uninstall.js');
    expect(imports['uninstall.js']).not.toContain('../../core/runInstallPipeline.js');
    expect(imports['install.js']).not.toContain('../../core/uninstall.js');

    // real drives of the two behaviorally-duplicate callers on the same project
    const metaBefore = fs.readFileSync(installMetaPathOf(fixture.root));
    const diff = runInstalled(ctxValue, fixture.root, ['diff'], { timeout: 180_000 });
    expect(diff.status, `diff stderr: ${String(diff.stderr).slice(0, 500)}`).toBe(0);
    expect(String(diff.stdout)).toContain('[UKit] Diff preview:');
    expect(String(diff.stdout)).toMatch(/Summary: create=\d+, update=\d+, unchanged=\d+, skip=\d+/);
    expect(fs.readFileSync(installMetaPathOf(fixture.root)).equals(metaBefore)).toBe(true);
    const dryRun = runInstalled(ctxValue, fixture.root, ['uninstall', '--dry-run'], { timeout: 120_000 });
    expect(dryRun.status).toBe(0);
    expect(String(dryRun.stdout)).toContain('[UKit] Dry-run: the following paths would be removed:');

    await kill('grouping by filename instead of behavior (install vs uninstall lumped together)', async () => {
      expect(imports['uninstall.js']).toContain('../../core/runInstallPipeline.js');
    });

    record(
      'parsed import edges of installed command modules + real CLI drives (ukit diff, ukit uninstall --dry-run) on the same installed project',
      { importsParsed: Object.keys(imports).length, drives: [['diff'], ['uninstall', '--dry-run']], registry: 'install.json bytes hashed before/after the diff drive' },
      { duplicatesByBehavior: 'install.js + diff.js share runInstallPipeline', nonDuplicateByName: 'uninstall.js shares the name family but imports core/uninstall.js' },
      { diffPreview: true, diffNonMutating: true, uninstallDryRun: true },
      { exitCode: diff.status, signal: diff.signal, ms: 0 },
    );
  });

  it('[V5-13:048] "Follow commands, runtime, hooks, adapters, generated assets, and tests from the package or installed entry point to the caller that actually owns the operation." — each family followed to its owning caller by real drives', { timeout: 300_000 }, async () => {
    bindRow('V5-13', '048');
    const ctxValue = await withCtx();
    const fixture = await inventoryFixture(ctxValue);
    const walk = await installedWalk(ctxValue);
    const { ADAPTER_BY_KEY } = await importInstalled(ctxValue, 'src/cli/adapters.js');

    // commands -> dispatch -> core owners
    const binSource = fs.readFileSync(path.join(ctxValue.pkgRoot, 'bin/ukit'), 'utf8');
    expect(binSource).toContain('runCli');
    expect(walk.commands.dispatchSource).toContain('./commands/install.js');
    expect(walk.commands.imports['install.js']).toContain('../../core/runInstallPipeline.js');
    // runtime -> the chain runner owns every registered hook invocation
    for (const groups of Object.values(JSON.parse(walk.hooks.settingsSource).hooks ?? {})) {
      for (const g of groups) for (const h of g.hooks ?? []) {
        expect(String(h.command)).toContain('hook-chain-runner.mjs');
      }
    }
    // hooks -> settings registrations reference real shipped files
    for (const ref of walk.hooks.refs) expect(walk.hooks.files).toContain(ref);
    // adapters -> owned by the adapter registry; a real tools-flag drive resolves it
    expect(ADAPTER_BY_KEY.get('omp').itemIds.length).toBeGreaterThan(0);
    const tools = runInstalled(ctxValue, fixture.root, ['diff', '--tools=omp'], { timeout: 180_000 });
    expect(tools.status, `tools diff stderr: ${String(tools.stderr).slice(0, 500)}`).toBe(0);
    expect(String(tools.stdout)).toContain('[UKit] Tools selected:');
    expect(String(tools.stdout)).toContain('Oh My Pi (omp)');
    // generated assets -> owned by the pipeline rendering manifest items into the project
    expect(walk.generated.itemCount).toBeGreaterThan(200);
    expect(fs.existsSync(path.join(fixture.root, 'CLAUDE.md'))).toBe(true);
    expect(fs.existsSync(path.join(fixture.root, '.claude/settings.json'))).toBe(true);
    // tests -> owned by the repo runner; never shipped to npm
    expect(walk.tests.fileCount).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(ctxValue.pkgRoot, 'tests'))).toBe(false);

    await kill('a runtime hook command bypassing the owning chain runner', async () => {
      const settings = JSON.parse(walk.hooks.settingsSource);
      const someCommand = Object.values(settings.hooks)[0][0].hooks[0].command;
      expect(String(someCommand)).not.toContain('hook-chain-runner.mjs');
    });

    record(
      'installed bin/ukit + dispatch + hook registrations + adapter registry + manifest rendering + repo vitest config, each followed to its owning caller with a real --tools=omp drive',
      { chain: ['bin/ukit', 'src/cli/index.js', 'src/cli/commands/install.js', 'src/core/runInstallPipeline.js'], drive: ['diff', '--tools=omp'] },
      { runtime: 'every hook command invokes hook-chain-runner.mjs', hooks: 'settings references only shipped hook files', adapters: 'registry owns tool selection', assets: 'manifest items rendered into the project', tests: 'repo-owned, not shipped' },
      { adapterResolved: true, hookChain: true, manifestItems: walk.generated.itemCount, testsShipped: false },
      { exitCode: tools.status, signal: tools.signal, ms: 0 },
    );
  });

  it('[V5-13:049] "Use the repository’s real schema and entry points for caller and ownership inventory where their semantics are sufficient." — real manifest, registry, hooks and adapter schemas drive the walk', { timeout: 300_000 }, async () => {
    bindRow('V5-13', '049');
    const ctxValue = await withCtx();
    const fixture = await inventoryFixture(ctxValue);
    const walk = await installedWalk(ctxValue);
    const { loadManifest } = await importInstalled(ctxValue, 'src/manifest/loadManifest.js');
    const { ADAPTER_BY_KEY, OPTIONAL_ADAPTERS } = await importInstalled(ctxValue, 'src/cli/adapters.js');

    // manifest schema from the real entry point
    const manifest = await loadManifest(walk.generated.manifestPath);
    const items = manifest.items ?? [];
    expect(items.length).toBeGreaterThan(200);
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of items.slice(0, 50)) {
      expect(typeof item.id).toBe('string');
      expect(typeof item.targetPath).toBe('string');
    }
    // registry schema from the real installer output: every entry is {p,t} plus a 64-hex
    // hash for hash-bearing kinds (link/native entries legitimately have no h)
    const registryText = fs.readFileSync(fixture.metaPath, 'utf8');
    let raw;
    try {
      raw = JSON.parse(registryText);
    } catch (e) {
      throw new Error(`install.json unparseable: ${e.message}; head=${JSON.stringify(registryText.slice(0, 120))}`);
    }
    for (const entry of raw.files.slice(0, 50)) {
      expect(typeof entry.p).toBe('string');
      expect(typeof entry.t).toBe('string');
      if (typeof entry.h === 'string') expect(entry.h).toMatch(/^[0-9a-f]{64}$/);
    }
    // hooks schema from the real settings file
    const settings = JSON.parse(walk.hooks.settingsSource);
    for (const groups of Object.values(settings.hooks)) {
      expect(Array.isArray(groups)).toBe(true);
      for (const g of groups) {
        expect(Array.isArray(g.hooks)).toBe(true);
        for (const h of g.hooks) {
          expect(h.type).toBe('command');
          expect(typeof h.command).toBe('string');
        }
      }
    }
    // adapters schema from the real registry
    expect(ADAPTER_BY_KEY).toBeInstanceOf(Map);
    expect(OPTIONAL_ADAPTERS.length).toBeGreaterThan(0);
    // negative tooth: the real entry point refuses a fabricated schema source
    await expect(loadManifest(path.join(ctxValue.pkgRoot, 'manifests/does-not-exist-b37.yaml'))).rejects.toThrow();
    await kill('a fabricated inventory path passing the on-disk check', async () => {
      expect(fs.existsSync(path.join(ctxValue.pkgRoot, 'src/cli/commands/__fabricated_b37__.js'))).toBe(true);
    });

    record(
      'installed loadManifest + install.json registry + template settings hooks + adapter registry driven as the real schemas of the caller inventory',
      { schemas: ['manifest items (id/targetPath/sourceTemplate, unique ids)', 'install.json files {p,t,h}', 'settings hooks (event -> groups -> {type,command})', 'ADAPTER_BY_KEY registry'] },
      { entryPoints: ['src/manifest/loadManifest.js', 'src/cli/adapters.js', 'install.json'], refusal: 'loadManifest rejects a nonexistent manifest path' },
      { manifestItems: items.length, uniqueIds: new Set(ids).size === ids.length, trackedSampled: 50 },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it('[V5-13:052] "Scope caller and ownership inventory to the smallest actual code or configuration change that fulfills its acceptance contract." — read-set containment and clean surfaces scope the audit', { timeout: 300_000 }, async () => {
    bindRow('V5-13', '052');
    const ctxValue = await withCtx();
    const walk = await installedWalk(ctxValue);
    const fixture = await inventoryFixture(ctxValue);

    // the inventory's read set stayed on the inventory surfaces (installed copy + repo test config)
    const allowedPrefixes = [
      path.join(ctxValue.pkgRoot, 'src'),
      path.join(ctxValue.pkgRoot, 'manifests'),
      path.join(ctxValue.pkgRoot, 'template_project'),
      path.join(ROOT, 'tests'),
    ];
    const allowedExact = [path.join(ROOT, 'vitest.config.js')];
    for (const p of walk.readSet) {
      const onSurface = allowedPrefixes.some((prefix) => p.startsWith(prefix)) || allowedExact.includes(p);
      expect(onSurface, `inventory read outside its surfaces: ${p}`).toBe(true);
    }
    // the lane's write set is confined to tmp fixtures + the one lane directory
    const fixtureRoots = [fixture.root];
    for (const root of fixtureRoots) {
      expect(root.startsWith(os.tmpdir())).toBe(true);
    }
    const { spawnSync } = await import('node:child_process');
    const surfaces = ['src', 'bin', 'manifests', 'template_project', 'package.json', 'scripts/release', 'docs/release/v5-trace'];
    const st = spawnSync('git', ['status', '--porcelain', '--', ...surfaces], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    expect(st.status).toBe(0);
    expect(String(st.stdout).trim()).toBe('');
    const laneStatus = spawnSync('git', ['status', '--porcelain', '--', 'tests/trace/b37'], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    expect(laneStatus.status).toBe(0);
    // durable post-commit form: the lane dir may be clean (everything committed); if anything is dirty,
    // it must be confined to tests/trace/b37 — the audited surfaces above are already asserted clean.
    for (const line of String(laneStatus.stdout).split('\n')) {
      if (!line.trim()) continue;
      // raw line, never trimmed: porcelain prefixes are fixed-width ('XY ' + path);
      // an unstaged entry ' M path' loses its path offset if the line is trimmed
      expect(line.slice(3).startsWith('tests/trace/b37')).toBe(true);
    }

    await kill('an invented surface path accepted by the containment gate', async () => {
      const invented = path.join(ctxValue.pkgRoot, 'invented-b37-surface', 'x.js');
      const onSurface = allowedPrefixes.some((prefix) => invented.startsWith(prefix)) || allowedExact.includes(invented);
      expect(onSurface).toBe(true);
    });

    record(
      'walk read-set containment + git status over audited surfaces + lane write-set confinement',
      { readSet: walk.readSet.length, surfaces, laneDir: 'tests/trace/b37' },
      { reads: 'installed src/manifests/template_project + repo vitest.config.js + repo tests only', writes: 'tmp fixtures + tests/trace/b37 only; audited surfaces clean' },
      { readsOnSurface: true, surfacesClean: true, laneDirCleanOrConfined: true },
      { exitCode: st.status, signal: st.signal, ms: 0 },
    );
  });
});
