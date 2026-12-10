import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { npmExecAsync, npmPath } from '../helpers/npmExec.mjs';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

let tmpDir;
// Shared once-per-file fixtures: the real `npm pack` + production install happen
// once (artifact is read-only for every test); dry-run pack metadata of the
// checkout is memoised and handed out as a fresh deep copy because tests mutate it.
let sharedDir = null;
let sharedArtifactPromise = null;
let sharedDryRunPromise = null;

afterAll(async () => {
  if (sharedDir) await fs.rm(sharedDir, { recursive: true, force: true });
  sharedDir = null;
});

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-package-artifact-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function walkFiles(rootDir) {
  const stat = await fs.stat(rootDir);
  if (stat.isFile()) {
    return [rootDir];
  }

  const entries = await fs.readdir(rootDir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(fullPath)));
    } else if (entry.isFile() && entry.name !== '.DS_Store') {
      files.push(fullPath);
    }
  }

  return files;
}

// npm `files` negation matching: `**` spans whole path segments (including zero
// segments), `*` stays within one segment, everything else is literal.
function packGlobToRegExp(glob) {
  const segments = glob.split('/');
  let out = '';
  segments.forEach((segment, index) => {
    if (segment === '**') {
      out += index === segments.length - 1 ? '(?:[^/]+/)*[^/]*' : '(?:[^/]+/)*';
      return;
    }
    out += segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
    if (index < segments.length - 1) out += '/';
  });
  return new RegExp(`^${out}$`);
}

function negatedPaths(relativePaths, negationPatterns) {
  const matchers = negationPatterns.map((pattern) => packGlobToRegExp(pattern));
  return relativePaths.filter((filePath) => matchers.some((re) => re.test(filePath)));
}

// npm `files` negation matching, with LAST-MATCH-WINS ordering applied on top
// as this repo's pack contract. Empirically (npm 10.9.4 packlist, verified
// against pack output 2026-10-19): a positive entry re-includes its files even
// when declared BEFORE the negation, but this contract pins the canonical
// exclusion-first/reinclusion-after order so the declaration stays unambiguous
// and a future strict-order packlist cannot silently swallow the runtime file.
// `**` spans whole path segments (including zero segments), `*` stays within
// one segment, everything else is literal (packGlobToRegExp below).
function orderedPackPatternsFor(files) {
  return (files || []).map((entry) => ({
    pattern: entry.startsWith('!') ? entry.slice(1) : entry,
    negated: entry.startsWith('!'),
  }));
}

function lastMatchingPackPattern(relativePath, orderedPatterns) {
  let last = null;
  for (const entry of orderedPatterns) {
    if (packGlobToRegExp(entry.pattern).test(relativePath)) {
      last = entry;
    }
  }
  return last;
}

// A packed path violates the exclusion contract only when its LAST matching
// pattern is still a negation; a positive entry after the negation is an
// intentional reinclusion, governed by APPROVED_PACK_REINCLUSIONS instead.
function effectivelyExcludedPaths(relativePaths, orderedPatterns) {
  return relativePaths.filter(
    (filePath) => lastMatchingPackPattern(filePath, orderedPatterns)?.negated === true,
  );
}

// Positive entries that override an earlier negation. Each one is a deliberate
// runtime re-include and must be individually allowlisted (governance), so a
// hostile reinclusion cannot ride in behind an approved blanket exclusion.
function reinclusionPatternsFor(files) {
  const orderedPatterns = orderedPackPatternsFor(files);
  const reinclusions = [];
  orderedPatterns.forEach((entry, index) => {
    if (entry.negated) return;
    const overridesNegation = orderedPatterns
      .slice(0, index)
      .some((earlier) => earlier.negated && packGlobToRegExp(earlier.pattern).test(entry.pattern));
    if (overridesNegation) reinclusions.push(entry.pattern);
  });
  return reinclusions;
}

async function getSharedDir() {
  if (!sharedDir) sharedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-package-artifact-shared-'));
  return sharedDir;
}

async function getPackedFiles({ dryRun = true, packDestination = null, cwd = PACKAGE_ROOT }) {
  if (dryRun && !packDestination && cwd === PACKAGE_ROOT) {
    sharedDryRunPromise ??= runNpmPack({ dryRun, packDestination, cwd });
    return structuredClone(await sharedDryRunPromise);
  }
  return runNpmPack({ dryRun, packDestination, cwd });
}

async function runNpmPack({ dryRun, packDestination, cwd }) {
  const cacheDir = path.join(await getSharedDir(), 'npm-cache');
  await fs.mkdir(cacheDir, { recursive: true });

  const args = ['pack'];
  if (dryRun) {
    args.push('--dry-run');
  }
  if (packDestination) {
    args.push('--pack-destination', npmPath(packDestination));
  }
  args.push('--json');

  const { stdout } = await npmExecAsync(args, {
    cwd,
    env: {
      ...process.env,
      npm_config_cache: cacheDir,
    },
  });

  return JSON.parse(stdout);
}

function preparePackedArtifact() {
  sharedArtifactPromise ??= buildPackedArtifact();
  return sharedArtifactPromise;
}

async function buildPackedArtifact() {
  const base = await getSharedDir();
  const packDestination = path.join(base, 'pack');
  await fs.mkdir(packDestination, { recursive: true });

  const [packMeta] = await getPackedFiles({ dryRun: false, packDestination });
  const tarballPath = path.join(packDestination, packMeta.filename);
  const consumerDir = path.join(base, 'package-consumer');
  await fs.mkdir(consumerDir);
  await fs.writeFile(path.join(consumerDir, 'package.json'), JSON.stringify({ private: true }));
  // Install the tarball with only its declared production graph, never checkout dependencies.
  await npmExecAsync([
    'install', '--prefix', npmPath(consumerDir), '--omit=dev', '--ignore-scripts',
    '--no-audit', '--no-fund', '--prefer-offline', npmPath(tarballPath),
  ], {
    cwd: base,
    env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '' },
    // Windows runners install the 8-target tarball much slower (observed 48-50 s on windows-latest).
    timeout: process.platform === 'win32' ? 150_000 : 45_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return path.join(consumerDir, 'node_modules', '@ngockhoale', 'ukit');
}

async function installPackedCli({ projectDir, args = [] }) {
  const artifactRoot = await preparePackedArtifact();
  await execFileAsync('node', [path.join(artifactRoot, 'bin', 'ukit'), ...args], {
    cwd: projectDir,
  });
  return artifactRoot;
}

// skill-router.sh emits a fire-and-forget `route-task.mjs --decision-shadow`
// child per route (detached + unref + ignored stdio) whenever the resolved
// decision-plane stage is not 'off'. That child is unreachable from the test
// process, so it can still be running against the tmp project while afterEach
// rm's it and later assertions re-read state — nondeterministic. The tests
// here verify packaging/install contracts, not the shadow (covered by
// tests/decision/* and the memoryE2e decisionPlane lanes), so they disable the
// plane with its documented global emergency switch. resolveDecisionPlaneStage
// then returns 'off' and fireRouteDecisionShadow returns BEFORE any spawn:
// zero detached children by construction — deterministic completion, no
// bounded-poll/retry cleanup needed. Merge over whatever install wrote so the
// rest of the installed config stays byte-for-byte the shipped default.
async function disableDecisionPlane(projectDir) {
  const configPath = path.join(projectDir, '.ukit', 'storage', 'config.json');
  let config = {};
  try {
    config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    if (!config || typeof config !== 'object' || Array.isArray(config)) config = {};
  } catch {
    config = {};
  }
  config.decisionPlane = { ...(config.decisionPlane ?? {}), enabled: false };
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config, null, 2));
}

describe('release artifact smoke', { timeout: process.platform === 'win32' ? 180_000 : 60_000 }, () => {
  it('resolves packed CLI dependencies without repository node_modules', async () => {
    const artifactRoot = await preparePackedArtifact();
    const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', `
      import { createRequire } from 'node:module';
      import fs from 'node:fs';
      const require = createRequire(process.argv[1]);
      // .native = same resolver as fs.promises.realpath below (win32: expands 8.3 names like RUNNER~1).
      console.log(JSON.stringify(fs.realpathSync.native(require.resolve('yaml'))));
    `, path.join(artifactRoot, 'package.json')], {
      cwd: tmpDir,
      env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '' },
    });
    const resolved = JSON.parse(stdout);
    expect(resolved.startsWith(`${await fs.realpath(sharedDir)}${path.sep}`), resolved).toBe(true);
    expect(resolved.startsWith(`${await fs.realpath(PACKAGE_ROOT)}${path.sep}`), resolved).toBe(false);
  });

  it('ships and installs the handoff planning gates and frozen-scope helpers', async () => {
    const projectDir = path.join(tmpDir, 'handoff-consumer');
    await fs.mkdir(projectDir);
    const artifactRoot = await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    const helpers = [
      'index/source-snapshot.mjs',
      'index/ready-gate.mjs',
      'index/amend-guard.mjs',
      'index/plan-count.mjs',
      'runtime/handoff-task-scope.mjs',
      'index/land-worktree.mjs',
      'runtime/task-record-reconciliation.mjs',
      'index/allocate-task-worktree.mjs',
      'runtime/worktree-allocation.mjs',
      'runtime/async-lock.mjs',
      'runtime/resumable-run.mjs',
    ];
    for (const helper of helpers) {
      const shipped = await fs.readFile(path.join(artifactRoot, 'template_project', '.claude', 'ukit', helper));
      const installed = await fs.readFile(path.join(projectDir, '.claude', 'ukit', helper));
      expect(installed.equals(shipped), helper).toBe(true);
    }
    const { stdout: landingUsage } = await execFileAsync('node', [
      path.join(projectDir, '.claude', 'ukit', 'index', 'land-worktree.mjs'), '--help',
    ], { cwd: projectDir });
    expect(landingUsage).toContain('--reconcile-metadata');
    const gateRoot = path.join(projectDir, 'gate-probe');
    await fs.mkdir(gateRoot);
    await fs.writeFile(path.join(gateRoot, 'INDEX.md'), '# Empty planning probe\n');
    const { stdout } = await execFileAsync('node', [
      path.join(projectDir, '.claude', 'ukit', 'index', 'ready-gate.mjs'), gateRoot,
    ], { cwd: projectDir });
    expect(stdout).toContain('READY_GATE: ok');
  });

  it('preserves Vietnamese repair orders through packed install and project refresh', async () => {
    const projectDir = path.join(tmpDir, 'vietnamese-consumer');
    await fs.mkdir(projectDir);
    const artifactRoot = await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    const resolverPath = path.join(projectDir, '.claude', 'ukit', 'index', 'route-resolver.mjs');
    const probe = `
      import { pathToFileURL } from 'node:url';
      const { classifyTaskSemantics } = await import(pathToFileURL(process.argv[1]));
      console.log(JSON.stringify(process.argv.slice(2).map(promptText => classifyTaskSemantics({ promptText }).taskKind)));
    `;
    const prompts = [
      'Sửa đúng nguồn gây lỗi nếu xác định được; kiểm tra payload cuối cùng.',
      'Chỉ điều tra. Vui lòng đừng sửa code.',
      'Chỉ điều tra. Xin đừng sửa code.',
      'Kiểm tra log. Không sửa code.',
    ];
    const assertClassification = async () => {
      for (const modulePath of [resolverPath, path.join(artifactRoot, 'src', 'core', 'executionContracts.js')]) {
        const { stdout } = await execFileAsync('node', ['--input-type=module', '-e', probe, modulePath, ...prompts], { cwd: projectDir });
        expect(JSON.parse(stdout), modulePath).toEqual(['CODE_IMPLEMENTATION', 'READ_ONLY', 'READ_ONLY', 'READ_ONLY']);
      }
    };
    await assertClassification();
    // Refresh uses the install path shared by ukit update; no global npm mutation here.
    const ownerPath = path.join(projectDir, 'owner-notes.txt');
    const ownerBytes = Buffer.from('Owner data must survive refresh.\r\n', 'utf8');
    await fs.writeFile(ownerPath, ownerBytes);
    const installedResolver = await fs.readFile(resolverPath, 'utf8');
    expect(installedResolver).toContain('export');
    await fs.writeFile(resolverPath, '// stale managed runtime before refresh\n');
    await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    await assertClassification();
    expect(await fs.readFile(ownerPath)).toEqual(ownerBytes);
    for (const relativePath of ['ukit/index/route-resolver.mjs', 'hooks/skill-router.sh']) {
      const shipped = await fs.readFile(path.join(artifactRoot, 'template_project', '.claude', relativePath));
      expect(await fs.readFile(path.join(projectDir, '.claude', relativePath)), relativePath).toEqual(shipped);
    }
  });

  it('preserves exact Round4 contracts through packed install, neutral legacy Stop shim and refresh', async () => {
    const projectDir = path.join(tmpDir, 'semantic-consumer');
    await fs.mkdir(projectDir);
    await fs.writeFile(path.join(projectDir, 'package.json'), JSON.stringify({ name: 'semantic-consumer' }));
    await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    await disableDecisionPlane(projectDir);
    const cases = [
      ['round4-final-acceptance-review-owner.txt', 'READ_ONLY'],
      ['round4-current-task-implementation-owner.txt', 'CODE_IMPLEMENTATION'],
    ];
    const replay = async () => {
      for (const [fixture, kind] of cases) {
        const prompt = await fs.readFile(path.join(PACKAGE_ROOT, 'tests/fixtures/p1', fixture), 'utf8');
        const session_id = fixture;
        const options = { cwd: projectDir, env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir }, maxBuffer: 4 * 1024 * 1024 };
        // execFile rejects a nonzero native exit; semantic Stop decisions are checked separately.
        const invoke = `import {spawnSync} from 'node:child_process'; const r=spawnSync('bash',[process.argv[1]],{input:process.argv[2],encoding:'utf8',env:process.env}); if(r.error) throw r.error; process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status??1);`;
        await execFileAsync(process.execPath, ['--input-type=module', '-e', invoke, '.claude/hooks/skill-router.sh', JSON.stringify({ session_id, prompt })], options);
        const state = JSON.parse(await fs.readFile(path.join(projectDir, '.claude/ukit/skill-router-state.json'), 'utf8'));
        expect(state.routeSummary.executionContract.taskKind).toBe(kind);
        expect(state.semanticIdentity.promptFingerprint).toBeTruthy();
        const { stdout, stderr: stopStderr } = await execFileAsync(process.execPath, ['--input-type=module', '-e', invoke, '.claude/hooks/completion-gate.sh', JSON.stringify({ session_id, hook_event_name: 'Stop', stop_hook_active: false })], options);
        const stopDiag = `Stop stdout=${stdout.slice(0, 600)} stderr=${String(stopStderr).slice(0, 600)}`;
        // UKit v4: the packed legacy completion-gate.sh is a neutral shim — empty stdout/stderr for every
        // task kind, never a block or a continuation request, even with write evidence missing.
        expect(stdout, stopDiag).toBe('');
        expect(String(stopStderr), stopDiag).toBe('');
      }
    };
    await replay();
    await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    await disableDecisionPlane(projectDir);
    await replay();
  });

  it('keeps the packed artifact lean enough for fast one-command installs while preserving the built-in canvas font lane', async () => {
    const [packMeta] = await getPackedFiles({ dryRun: true });
    // v4 native prebuilds (prebuilds/<target>/ukit-native[.exe]) are a separate binary payload with
    // their own budget below; the JS/runtime ceilings exclude them so neither budget silently absorbs
    // the other. Packed credit = gzip size of each binary (what it adds to the tarball).
    const prebuildEntries = (packMeta.files || []).filter((e) => /^prebuilds\/[^/]+\/ukit-native(\.exe)?$/.test(e.path));
    expect(prebuildEntries.length).toBeLessThanOrEqual(8);
    let prebuildPacked = 0;
    let prebuildUnpacked = 0;
    for (const e of prebuildEntries) {
      const bytes = await fs.readFile(path.join(PACKAGE_ROOT, e.path));
      expect(bytes.length, e.path).toBeLessThan(4_000_000);
      prebuildUnpacked += Number(e.size ?? bytes.length);
      prebuildPacked += zlib.gzipSync(bytes).length;
    }
    packMeta.size = Number(packMeta.size ?? 0) - prebuildPacked;
    packMeta.unpackedSize = Number(packMeta.unpackedSize ?? 0) - prebuildUnpacked;
    // Keep the release artifact tight while allowing a modest budget for runtime/router
    // + approach-selector/continuation-rescue helper surfaces + compact route audit/execute-first guidance
    // + 1.5.0 safe-patch advisory-mode hook surfaces.
    // + 1.5.5 handoff quality gate: task template, agent files, config block.
    // + 1.5.24 handoff-fullstack command added to manifest + templates.
    // + Cycle4 TASK-002 extract-image.mjs (source + templates mirror).
    // + Cycle4 vision lane, combined: extract-image.mjs + unic-gateway.mjs (each source + mirror)
    //   + ukit-vision-analyst.md agent + handoff-model-guard.sh vision branch.
    //   TASK-002 and TASK-003 each sized this budget against their own files alone; the combined
    //   wave pushed unpackedSize to 5,207,598, so it is raised once here for the whole wave.
    // + Cycle4 wave 2: vision-router.sh (source + mirror) + route-task.mjs vision lane took
    //   size to 1,657,630. Raised once for the rest of the cycle (vision-gate.sh + hook wiring).
    // + Cycle6: unic-gateway.mjs rescoping + vision-router.sh remedy branching + handoff-model-guard.sh
    //   override handling (each source + templates mirror) took unpackedSize to 5,254,173.
    // + v2.0.0 wave (skill-quality skill + audit-skill.mjs tooling, executing-plans/handoff-planner/
    //   RULES.md/_TEMPLATE.md/code-reviewer edits, project pattern-learning schema + CLI wiring in
    //   store.js/memory.js, more tasks to follow in the same wave): raised once for the whole wave to
    //   5,283,000.
    // + Task 13 of the v2.0.1 plan trimmed ~5,300 words out of template_project/.claude/skills SKILL.md
    //   files via companion-file extraction and in-place dedup, and removed 3 orphaned barrel
    //   index.js re-export files (src/core/router, src/core/validation, src/core/memory). Net effect
    //   on the packed artifact was small: most of the package is binary assets (canvas fonts, OOXML
    //   XSD schemas) that trimming can't touch, and relocated skill content ships in companion .md
    //   files rather than disappearing.
    // + Task 15 (v2.0.0 release docs): CHANGELOG.md is a packaged file, and its new "2.0.0" entry
    //   took packed size to 1,684,771 / unpacked to 5,292,105. Raised once here, with headroom for
    //   the CHANGELOG entries the v2.0.1 signoff/patch release (Tasks 16-17) will still add, to
    //   1,690,000 / 5,300,000.
    // + Compact hard-cap wave: context-hardcap-gate.sh + reset-compact-pressure.sh (each source +
    //   templates mirror), plus settings.json hook wiring and compact-threshold.mjs/reinject-context.mjs
    //   changes, took packed to 1,689,746 / unpacked to 5,301,369. The previous packed limit had only
    //   254 bytes of headroom left, so both are raised here with real room to breathe.
    // + v2.0.4 context/vision wave: context-window-guard.sh (source + templates mirror) plus
    //   vision-gate.sh/vision-router.sh simplification and the handoff batching docs took packed
    //   to 1,699,791 / unpacked to 5,329,227. Packed had only 209 bytes of headroom left — the
    //   release's own CHANGELOG entry would have broken it — so both are raised here with room
    //   for that entry and the next small wave.
    // + Handoff autonomy wave: the four handoff command templates gained an Autonomy Contract,
    //   run cursor and auto-fix loop; the planner/implementer/reviewer agents gained grounding,
    //   self-audit and short-return contracts; plus a new handoff-resume.sh hook and its manifest
    //   entry. Prose-only growth across already-packaged files took packed to 1,721,220 — 1,220
    //   bytes over the previous limit — and unpacked to 5,389,293, likewise over. Both raised
    //   with room for this release's CHANGELOG entry and the next small wave.
    // + Cycle 7 handoff wall-clock wave: a new packaged module (provision-worktree.mjs), the
    //   worktree early-exit guard in skill-router.sh/stale-spec-guard.sh, and the test-selection
    //   policy paragraphs in RULES.md — each with its templates mirror — took packed to 1,731,274
    //   and unpacked to 5,423,206, 3,206 bytes over the previous unpacked limit. Packed had 8,726
    //   bytes left, which this release's CHANGELOG entry would have eaten, so both are raised.
    // + omp (Oh My Pi) adapter wave: the new template_project/.omp/ tree — AGENTS.md, RULES.md, config.yml
    //   and six ported task agents — added ~51,000 bytes unpacked on its own, taking packed to
    //   1,736,913 and unpacked to 5,482,619, i.e. 22,619 bytes over the previous unpacked limit.
    //   Packed had 23,087 bytes left, which this cycle's remaining work would have eaten: the hook
    //   bridge (hooks/pre/ukit-bridge.js) plus its templates mirror, the omp manifest entries, and
    //   the release's own README/CHANGELOG entries are all still to come. Removing the Antigravity
    //   adapter gives some of that back (two adapter-preset files), but far less than omp adds.
    //   Both limits are raised once for the whole cycle, with room for the tasks still outstanding.
    // + Context-budget single-source wave: src/core/compact/contextBudget.js plus the README
    //   section and config _help prose describing the three knobs took unpacked to 5,600,792 —
    //   792 bytes over. Unpacked is raised for this and the release's CHANGELOG entry; packed
    //   still had headroom and is left alone.
    // + Cycle 9 silent-stall wave (TASK-005): the 2.2.10 CHANGELOG entry documenting the three
    //   omp silent-stall root causes took unpacked to 5,610,753 — 753 bytes over. Raised once here
    //   with modest headroom; packed still had headroom and is left alone.
    // + 2.2.11 same-day follow-up: the two source-verified TODO(verify) comments in
    //   template_project/.omp/hooks/pre/ukit-bridge.js plus the 2.2.11 CHANGELOG entry took unpacked to
    //   5,612,846 — 846 bytes over. Raised once here with modest headroom; packed still had
    //   headroom and is left alone.
    // + Broken-hook auto-repair wave: src/core/repairBrokenHooks.js (generic detection +
    //   removal of hook registrations that emit hookSpecificOutput without hookEventName,
    //   run from the install pipeline so `ukit install`/`ukit update` clear it for teams who
    //   do not configure Claude Code themselves) took unpacked to 5,621,131 — 7,131 bytes
    //   over. Raised once here with modest headroom for this release's CHANGELOG entry;
    //   packed still had headroom and is left alone.
    // + Q&A informational-lane wave: isInformationalPrompt refinement (là-gì question
    //   pattern, strong-question bypass) in skill-router.sh + route-task.mjs, SQL symbol
    //   extraction in index-core.mjs + src/index, and handoff-model-guard in-place
    //   model-revalidation took unpacked to 5,634,228 — 6,228 bytes over. Raised once here
    //   with modest headroom; packed still had headroom and is left alone.
    // + Sensitive-data gate wave: template_project/.claude/hooks/sensitive-data-guard.sh (~8 KB,
    //   blocks secrets/keys/private files from reaching the AI on Read/Grep/Bash/prompt
    //   lanes) took unpacked to 5,650,108 — 108 bytes over. Raised once here with modest
    //   headroom; packed still had headroom and is left alone.
    // + Long-context recovery wave: session-bound route isolation, bounded ordinary-task
    //   hard-cap grace, redacted resume intents, and compact recovery hooks took unpacked to
    //   5,662,646. Raise the unpacked ceiling once for this wave; packed size remains below
    //   the existing 1,800,000 limit.
    // + False-stop/vibecode wave: vibecode continuous-execution policy in route-task.mjs +
    //   execution-ledger.mjs, structured dangerous-command decisions in block-dangerous.sh +
    //   the omp bridge ask translation, and the combined 2.3.3 CHANGELOG entry took packed to
    //   1,800,401 (401 over) and unpacked to 5,670,686 (686 over). Raised both once here with
    //   modest headroom.
    // + Silent-stall audit + compact-recovery wave (2.3.3 follow-up): per-segment rm
    //   target analysis + jq fallbacks in block-dangerous.sh/protect-files.sh/
    //   auto-allow-bash.sh, sentinel-based hard-cap grace slots + structured systemMessages
    //   in context-hardcap-gate.sh/context-window-guard.sh/handoff-model-guard.sh/
    //   sensitive-data-guard.sh, post-compact shrink check + land/defer/delegate directives,
    //   and the omp bridge temp-file payload lane took packed to 1,807,634 (5,634 over)
    //   and unpacked to 5,690,144 (18,144 over). Raised both once here with modest headroom.
    // + Source-audit fix wave (post-2.3.4): atomic tmp+rename index artifact writes in
    //   buildIndex.js + index-core.mjs, tolerant status/memory JSON readers, nested /tests/
    //   recognition, and their regression tests took unpacked to 5,695,158 (158 over).
    //   Raised once here with modest headroom; packed still had headroom and is left alone.
    // + Long-Run Continuity wave (2.3.6): the new anti-stall/compact-recovery section added
    //   to template_project/CLAUDE.md + template_project/AGENTS.md took unpacked to 5,700,756 (756 over).
    //   Raised once here with modest headroom; packed still had headroom and is left alone.
    // + State-file lock wave (post-2.3.6): withFileLock in src/core/fileOps.js + the
    //   token-utils.mjs mirror (shared with compact-threshold.mjs / output-compression.mjs),
    //   the unguarded uninstall symlink-parent check, atomic mirror state writes, and their
    //   regression tests took packed to 1,814,163 (2,163 over) and unpacked to 5,709,959.
    //   Raised both once here with modest headroom.
    // + Freeze-sweep wave (2.3.8): session-scoped compact-pressure document layer in
    //   compact-threshold.mjs + src twin, locked+atomic permission/usage/cache/progress
    //   writes (auto-allow-bash.sh, auto-prune-bash.sh, verification-guard.sh,
    //   cache-utils.mjs, execution-ledger counters), the session-aware reset hook, and
    //   their regression tests took unpacked to 5,732,428 (7,428 over). Raised once here
    //   with modest headroom; packed still had headroom and is left alone.
    // + Mid-run-freeze wave 7: pipe/redirect-aware targeted verification matching,
    //   delivery-only routing (EN+VI) across all three routing copies, promptKey-keyed
    //   continuation budgets, the omp reentrant-stop valve + visible verification-loop
    //   blocker, locked receipt writes with sessionless-wipe protection, and hook-budget-safe
    //   lock waits in execution-ledger.mjs took packed to 1,830,339 (5,339 over) and
    //   unpacked to 5,761,875 (16,875 over). Raised both once here with modest headroom.
    // + Mid-run-freeze sweep wave 8: session-owned hard-cap grace slots, persisted
    //   transcript-boundary probe coalescing, owner-token locks, map-impact clean-analysis
    //   release valve, OMP timeout/mutation recovery, and regression coverage took unpacked
    //   to 5,773,755 (3,755 over). Raise only the unpacked ceiling once with modest headroom.
    // + Mid-run-freeze wave 11: atomic tmp+rename state writes plus the owner-token audit
    //   lock in skill-router.sh, and the handoff-resume.sh wall-clock watchdog with its
    //   regression coverage took unpacked to 5,786,278 (1,278 over). Raise only the
    //   unpacked ceiling once with modest headroom.
    // + Vision-lane freeze-sweep (post-2.3.11, handoff cycle 10): the 2.3.12 CHANGELOG entry
    //   documenting the four vision-lane fixes (absolute-path resolution, marker/image
    //   contract, session discovery + handoff, lane fallback at both consumers) plus the
    //   agent-file mode hygiene note took packed to 1,842,856 (2,856 over) and unpacked to
    //   5,808,797 (8,797 over). Raise both once here with modest headroom.
    // + Gateway-stall root cause part 5 (post-2.3.15, handoff cycle 11): wave 1 landed
    //   src/core/gatewayResilienceEnv.js + src/core/gatewayProbe.js + their unit suites +
    //   diffPlan.js merge_env_overwrite_with_backup + doctor.js / install.js /
    //   runInstallPipeline.js wiring, and the 2.3.16 CHANGELOG entry documenting both fixes
    //   plus docs/GATEWAY.md took unpacked to 5,854,016 (34,016 over). Raise only the
    //   unpacked ceiling once with modest headroom (docs/GATEWAY.md is repo-only and not in
    //   the publish files allowlist; packed stays under 1,860,000).
    // + Long-task resilience (post-2.3.16, handoff cycle 12): task-watchdog.sh +
    //   task-watchdog.mjs runtime + their 16-check suite, the recreated task-budget-validator.mjs
    //   CLI twin, the updated handoff-planner/feature-implementer/bridge templates, and the
    //   2.3.17 CHANGELOG entry took packed to 1,874,889 (14,889 over) and unpacked to
    //   5,913,705 (33,705 over). Raise both ceilings once with modest headroom.
    // + Consultation-question routing fix (post-2.3.21): the consultationOnlySignal guard
    //   (question-shaped prompts with no implement signal carry no completion contract) added
    //   to src/index/taskRouting.js plus the route-task.mjs and skill-router.sh embedded
    //   copies, with the 2.3.22 CHANGELOG entry, took unpacked to 5,943,915 (3,915 over).
    //   Raise only the unpacked ceiling once with modest headroom.
    // + Self-install doc-clobber fix (post-2.3.22): the downgradeSelfInstallDocOverwrites guard
    //   in src/core/buildPlan.js plus its buildPlan regression tests, with the 2.3.23 CHANGELOG
    //   entry, took packed to 1,890,314 (314 over). Raise only the packed ceiling once with
    //   modest headroom.
    // + Post-2.3.23 routing/self-install audit: the isInformationalPrompt helper ported into
    //   src/index/taskRouting.js (parity with the shipped route-task.mjs + skill-router.sh
    //   copies) plus the isSelfInstall path-signal narrowing in src/core/buildPlan.js and their
    //   regression tests took unpacked to 5,952,395 (2,395 over). Raise only the unpacked
    //   ceiling once with modest headroom.
    // + Solution-discipline wave (2.4.0): the delivery ladder + carve-out wording, the
    //   feature-implementer ladder (Claude + omp), the code-reviewer solution-fit rubric, and
    //   this release's CHANGELOG entry took unpacked to 5,964,424 (4,424 over the previous
    //   5,960,000). The offline instruments themselves live under tests/ and ship nothing.
    //   Raise only the unpacked ceiling once with modest headroom; packed stays under 1,900,000.
    // + C19 wave 1 (post-2.4.2): H01 bounded stdin transport shipped hook-input.sh/.mjs
    //   runtime helpers plus bounded-staging fallback blocks in all 16 wrapper templates,
    //   and the gateway-resilience 2.4.2 CHANGELOG entry grew CHANGELOG.md to 198 KB. Both
    //   ceilings went over together (packed 1,905,051, unpacked 6,018,694). Raise both once
    //   with modest headroom.
    // + C19 W5 close: packed 1,952,802 after the telemetry + OMP payload runtime; W7 close:
    //   packed 1,962,893 after the liveness suite. Raise once more (final wave of the cycle).
    // + C19 TASK-023 fix round 1: the review-fix hardening on the shipped index runtime grew
    //   packed to 1,975,555 (555 over 1,975,000). Raise only the packed ceiling once with
    //   modest headroom; the unpacked ceiling is left alone (it is already exceeded by other
    //   lanes' merged runtime in this worktree and is not this task's growth to absorb).
    // + C20 Phase 9 regression gate (TASK-046): same measurement note as the unpacked
    //   ceiling below — packed 2,000,788 on the merged waves 1-5 tree, raised once to
    //   measured delta plus ~1% headroom.
    // + C21 R4.5 regression gate: §8 degraded-input announcements added to all 18 hook
    //   templates (fail-closed ask-JSON + advisory systemMessage blocks) plus SIGKILL
    //   timeout hardening grew packed to 2,028,878 (8,878 over 2,020,000). Raise once to
    //   measured delta plus ~1% headroom.
    // + C24 documentation wave (DOC-001..006): manifests/documentation.yaml +
    //   adapter README edits grew packed to 2,050,447 (447 over 2,050,000).
    //   Raised once to measured delta plus ~1% headroom.
    // + C26 code-intel + memory-v2 wave (TASK-001..011): shipped runtime modules
    //   src/core/codeintel/{packet,freshness,providers,router,manifest,retriever,compiler}.js,
    //   src/core/memory/{records,storeV2,storeV2Loader,migrate}.js, src/cli/commands/code.js,
    //   and scripts/bench/ grew packed to 2,096,438 (24,438 over 2,072,000). Raise only the
    //   packed ceiling once to measured delta plus ~1% headroom.
    // + C27/C28/C29 code-intel P1 + docs wave (TASK-201..217): semanticProvider,
    //   impact, invalidation, diagnostics, docContracts modules grew packed to
    //   2,120,884 (884 over 2,120,000). Raised once to measured delta + ~1.4% headroom.
    // + C33 freeze+perf wave (TASK-001..005, TASK-233..236): omp bridge ask→block
    //   surfacing, hook-input salvage, chain-runner --emit-verdict + :N budgets,
    //   and project-important fast path grew packed to 2,179,954 (29,954 over
    //   2,150,000). scripts/perf/ excluded via .npmignore (dev tooling). Raise
    //   only the packed ceiling once to measured delta plus ~1% headroom.
    // + C38 TASK-005: src/core/permissionPolicy.js (semantic permission compiler)
    //   grew packed to 2,200,879 (879 over 2,200,000). Raise only the packed
    //   ceiling once to measured delta plus ~1% headroom.
    // + C42 wave (TASK-001..011): the hook-chain decision short-circuit +
    //   `:N` warning, the hook-telemetry arm path and its four newly-wired
    //   hooks, hookChainDoctor escalation, the sync-installed-mirror tool, and
    //   `scripts/perf/*` (which DO ship — see the note below) grew packed to
    //   2,239,946 (14,946 over 2,225,000 on the merged tree; the C41 commit
    //   measured 2,219,467 and was the last one under the old ceiling). Raise
    //   only the packed ceiling once to measured + ~1% headroom.
    // NOTE (C42): the C33 note above claims `scripts/perf/` is "excluded via
    //   .npmignore". It is not, and never has been — with a `files` field
    //   present npm treats it as the allowlist and `.npmignore` cannot
    //   subtract from it, so `scripts/perf/**` has shipped since the v2.7.2
    //   tarball (verified against that tag's pack output). Re-verify with
    //   `npm pack --dry-run --json` before trusting either file.
    // + C48 template split: templates/ → template_project/ + template_user/ (user-layer
    //   seeds now ship in the tarball). Measured 2,301,432; ceiling = measured + ~1%.
    // + C52 pstack completion wave: src/decision/* (protocol/client/registry/preflight/
    //   lease/shadow evaluator), resumable-run.mjs, learning candidates + delta overlays,
    //   unic-decision.mjs CLI mirror, conformance matrix + experiments grew packed to
    //   2,387,871 (62,871 over 2,325,000). Raise only the packed ceiling once to
    //   measured delta plus ~1% headroom.
    // + C54 TASK-011: support-bundle import lane (src/core/observability/support/
    //   {manifest,renderer,import}.js) grew packed to 2,466,398 (54,398 over
    //   2,412,000). Raise only the packed ceiling once to measured delta plus
    //   ~1% headroom.
    // + C62 ukit-memory W6 (TASK-002): measured packed 2,557,701 on the merged
    //   tree (65,701 over 2,492,000 — growth from the memory/decision waves
    //   landed since the C54 raise, not this task's test-only change). Raise
    //   only the packed ceiling once to measured delta plus ~1% headroom.
    // + C69 decision-first-runtime wave (TASK-001/002): 17 src/core/agentRuntime/*
    //   modules (diagnostics, runtimeSupport, supervisor, recovery, …) measured
    //   packed 2,622,129 (39,129 over 2,583,000). Raise only the packed ceiling
    //   once to measured delta plus ~1% headroom.
    // + C80 bug-sweep fix cycle: 23 execution-path fixes (index-core ensureIndexFresh,
    //   composables, skill scripts, supervisor) measured packed 2,655,721 (7,721 over
    //   2,648,000). Raise only the packed ceiling once to measured delta plus ~1% headroom.
    // + C81 TASK-009: telemetry CLI command (src/cli/commands/telemetry.js +
    //   cli/index.js dispatch) measured packed 2,695,026 (11,026 over
    //   2,684,000). Raise only the packed ceiling once to measured delta plus
    //   ~1% headroom.
    // + UNIC_DECISION_MIGRATION S1-S4 (3.1.1): review-verdict.mjs +
    //   sidecar-decision.mjs adapters + src/decision/reviewVerdict.js measured
    //   packed 2,735,385 (13,385 over 2,722,000). Raise only the packed
    //   ceiling once to measured delta plus ~1% headroom.
    // + AGENT_VM_RUNTIME V-wave (V-03 stage machinery, V-04 planLibrary,
    //   V-05 decision nodes, V-06 support bundle: readJournalExcerpt +
    //   buildTraceExcerpt + exportSupportBundle + export-run CLI) measured
    //   packed 2,774,582 (11,582 over 2,763,000). Raise only the packed
    //   ceiling once to measured delta plus ~1% headroom for the wave.
    // + C84–C89 backlog waves (16→27 playbooks incl. sub-playbook set + manifest
    //   seeds, session-history-extractor.mjs, fix-loop-escalation.mjs,
    //   tier-selection.mjs, review-policy.mjs, verification-map.json, resumable-run/
    //   reinject-context, worktree-sweep.mjs, ukit vm run + promotion evidence,
    //   subagent telemetry + contract/artifacts/context-manifest machinery,
    //   delegation advice, eval + corpus bench scripts): measured packed
    //   3,030,938 (226,938 over 2,804,000). Raise once with ~2% headroom.
    // + v3.4.13 handoff-intent.mjs + create/fullstack command contracts: measured packed
    //   3,092,529 (2,529 over 3,090,000). Raise once with ~1% headroom.
    // + v3.4.18 block-breaker.mjs (repeated-block circuit breaker) + planner/guard contracts: measured
    //   packed 3,127,971 (2,971 over 3,125,000). Raise once with ~1% headroom.
    // + C99 sub-agent cost audit tooling (scripts/audit/subagent-cost/*.mjs, 6 files, +40,528 raw
    //   bytes; dev-only like the already-shipped scripts/bench/* and scripts/perf/*) landed on
    //   main without raising this budget: origin/main packed 3,180,952 (10,952 over 3,170,000).
    //   3.4.25 Stop-hook hotfix adds stop-coordinator.mjs +6,027 raw: packed 3,184,842
    //   (14,842 over). Raise once to measured delta plus ~1% headroom. Budget only, not a
    //   technical limit; packaging unchanged.
    // + C100 loop-breaker: eviction that keeps terminal (released) records, so a released Stop
    //   loop cannot be re-armed by churn. Packed 3,220,099 (99 over 3,220,000). Raised once to
    //   3,230,000 by owner decision (~9.9 KB headroom); no safety code removed to fit.
    // + 3.4.28 release safety: updateSafety.js (ukit update preflight/snapshot/restore),
    //   runtimeConfigMerge.js + settings ownership merge, OMP bridge fail-closed/eval deny,
    //   CHANGELOG entry. Packed 3,230,637 (637 over 3,230,000). Raised once to 3,260,000
    //   (~29 KB headroom); no safety code removed to fit.
    // + orchestration wave (3.4.30 candidate): greeting fast-path + reference/clone/SQL/reuse routing
    //   signals, symbol resolver + SQL/global symbol extraction + fallback search, goal-status/claims/
    //   quota pause, playbook trace. Packed 3,279,780 (19,780 over 3,260,000). Raised once to
    //   3,310,000 (~30 KB headroom); no safety code removed to fit.
    // + OMP project compaction ownership (ompProjectConfig.js, ownership-aware uninstall).
    //   Packed 3,312,932 (2,932 over 3,310,000). Raised once to 3,340,000 (~27 KB headroom);
    //   no safety code removed to fit.
    // 3.4.36: Completion Gate durability (sealed completion, release receipts, wakeup lineage) packed 3,340,384;
    //   raised once to 3,360,000, no safety code removed to fit.
    // + main-orchestrator ownership (main-tier resolver, OMP session model selection, settings default
    //   migration, orchestration audit block). Packed 3,360,690 (690 over 3,360,000). Raised once to
    //   3,390,000 (~29 KB headroom); no safety code removed to fit.
    // Handoff fix-to-release (post-3.4.67): ready/amend/plan-count gates, source-snapshot, handoff-task-scope,
    //   Stop-authority needs-planning + pause release, explicit-resume pause lift, auto-allow denylist +
    //   --sanitize, managed_template sidecar strategy. Packed 3,418,380 (28,380 over 3,390,000); every added
    //   byte is shipped source/instructions (no stray state, duplicates or fixtures — verified against the
    //   pack file list). Raised once to 3,450,000 (~32 KB headroom); no safety code removed to fit.
    // 2026-10-26 owner-approved 3.4.70: 740 files, 12 intended deltas, no stray payload;
    // measured 3,464,022 packed after identical-reader dedup. No further increase authorized.
    // 2026-10-30 owner authorization (one-time): route publication protocol + handoff provenance authority.
    //   Packed ceiling 3,470,000 -> 3,500,000; measured 3,476,336 (HEAD 3,464,577, +11,759), 746 files vs 745
    //   (new shipped handoff-provenance.mjs). No further increase authorized; no safety code removed to fit.
    expect(Number(packMeta.size ?? 0)).toBeLessThan(3_500_000);
    // + C19 wave 3: liveness hardening runtime grew the package again — transcript-tail.mjs,
    //   hook-process.mjs, async-lock.mjs, and the route-task hot-cache API. Unpacked hit
    //   6,083,374 (3,374 over the 6,080,000 set at wave 1). Raise only the unpacked ceiling
    //   once with modest headroom; packed stays under 1,950,000.
    // + C19 TASK-023: incremental `--changed` refresh grew the shipped index runtime
    //   (src/index/buildIndex.js + its index-core.mjs mirror + refresh CLIs) with the
    //   validated-hint merge/delete path. Unpacked hit 6,124,369 (4,369 over the 6,120,000
    //   set at wave 3). Raise only the unpacked ceiling once with modest headroom; packed
    //   stays under 1,950,000.
    // + C19 W4 note: wave tasks land from separate worktrees, so each task sees only its
    //   own growth; measured on the merged tree the combined W3+W4 runtime landed at
    //   6,130,424 (424 over the 6,130,000 a single-task worktree measured). Raise only the
    //   unpacked ceiling once with modest headroom; packed stays under 1,950,000.
    // + C19 W4 close: TASK-027 ledger journal (bounded, route-scoped) grew unpacked to
    //   6,148,674. Raise only the unpacked ceiling once with modest headroom; packed
    //   stays under 1,950,000.
    // + C19 W5 close (TASK-019 latency telemetry + TASK-031 OMP payload store): the shipped
    //   runtime grew again — hook-telemetry.mjs/.sh, hook-payload-store.mjs, 18 wrapper
    //   telemetry arms, plus their tests. Measured on the merged tree: packed 1,952,802
    //   (2,802 over 1,950,000), unpacked 6,184,891 (24,891 over 6,160,000). Raise BOTH once
    //   with modest headroom.
    // + C19 TASK-025: the Stop coordinator (stop-coordinator.mjs, shipped through the
    //   ukit-runtime-scripts directory scan) plus the extracted evaluateStopWatchdog path
    //   in task-watchdog.mjs grew unpacked to 6,206,729. Raise only the unpacked ceiling
    //   once with modest headroom; packed (1,956,991) stays under 1,960,000.
    // + C19 W7 close (TASK-032 liveness suite + classifier): the final gate added
    //   src/diagnostics/classifyHang.js, two tests/liveness suites, and the test:liveness
    //   script. Measured on the merged tree: unpacked 6,219,269. Raise only the unpacked
    //   ceiling once with modest headroom — packed is raised above.
    // + C20 Phase 9 regression gate (TASK-046): PROJECT_IMPORTANT.md owner-file lane —
    //   template_project/PROJECT_IMPORTANT.md seed, project-important.sh hook, and the
    //   project-important.mjs + sensitive-value-scanner.mjs runtime modules. Measured on
    //   the merged waves 1-5 tree: packed 2,000,788 (20,788 over the previous 1,980,000),
    //   unpacked 6,355,774 (125,774 over the previous 6,230,000 — the merged C20 runtime
    //   growth from waves 1-5 lands here, not just the four Phase-9 files). Both ceilings
    //   raised once to the measured delta plus ~5% headroom for the remaining C20
    //   review/release tasks (TASK-047/048), never a guessed limit (spec bug #44).
    //   Correction (post-C20 advisory): real headroom at raise time was ~0.22%
    //   (6,362,430 vs 6,370,000) and is ~0.1% now — the "~5%" note above overstated it;
    //   the ceiling itself is measured and correct.
    // + handoff-fullstack v2 wave: SPEC.md template (both trees), handoff-cursor Stop lane
    //   in stop-coordinator.mjs (source + mirror), RULES/CLAUDE/AGENTS/omp-RULES handoff-loop
    //   sections, command edits, and config handoff.fullstack keys took unpacked to
    //   6,392,526 — 22,526 over. Raised once for the wave, measured not guessed.
    // + C21 R4.5 regression gate: same wave as the packed raise above — §8 announce
    //   blocks in all 18 hook templates took unpacked to 6,450,009 (30,009 over).
    //   Raised once to measured delta plus ~1% headroom.
    // + C24 documentation wave (DOC-001..006): manifests/documentation.yaml +
    //   adapter README edits took unpacked to 6,528,239 (8,239 over). Raised once
    //   to measured delta plus ~1% headroom.
    // + C26 code-intel + memory-v2 wave (TASK-001..011): the merged code-intel
    //   plane + memory v2 runtime grew unpacked to 6,694,952 (99,952 over
    //   6,595,000). Raise only the unpacked ceiling once to measured delta plus
    //   ~1% headroom.
    // + C27/C28 code-intel P1 + docs wave (TASK-201..212): semantic provider,
    //   RRF retriever, impact/invalidation/diagnostics modules, docContracts +
    //   consolidated bug docs took unpacked to 6,762,913 (913 over 6,762,000).
    //   Raised once to measured delta plus ~0.6% headroom.
    // + C30 code-intel scale wave (TASK-218..222): vectorProvider, analogy,
    //   cochange modules + tests took unpacked to 6,808,652 (8,652 over
    //   6,800,000). Raised once to measured delta plus ~1.3% headroom.
    // + C33 freeze+perf wave (TASK-001..005, TASK-233..236): omp bridge ask→block
    //   surfacing, hook-input salvage, chain-runner --emit-verdict + :N budgets,
    //   project-important fast path + tests took unpacked to 6,986,412 (86,412
    //   over 6,900,000). Raise only the unpacked ceiling once with ~1% headroom.
    // + C38 TASK-005: permissionPolicy module + tests took unpacked to
    //   7,061,390 (1,390 over 7,060,000). Raise only the unpacked ceiling once
    //   with ~1% headroom.
    // + C42 wave (same growth as the packed ceiling above): unpacked 7,198,807
    //   on the merged tree (63,807 over 7,135,000; 7,125,457 at the C41 commit).
    //   Raised once to measured + ~1% headroom.
    //   C48 template split added template_user/ (user-layer seeds) to the tarball:
    //   unpacked 7,399,267. Raised once to measured + ~1% headroom.
    // + C52 pstack completion wave (same growth as the packed ceiling above):
    //   unpacked 7,685,651 (210,651 over 7,475,000). Raised once to measured
    //   delta plus ~1% headroom.
    // + C54 data-foundation wave (lands on TASK-011, the first task gating
    //   test:artifact): src/core/observability/* (schema/privacy/emit/segments/
    //   analytics/adapters/support incl. the new bundle-import lane) plus
    //   scripts/bench/data-foundation.mjs took unpacked to 7,944,229
    //   (179,229 over 7,765,000). Raise only the unpacked ceiling once to
    //   measured delta plus ~1% headroom.
    // + C62 ukit-memory W6 (TASK-002): measured unpacked 8,263,714 on the
    //   merged tree (239,714 over 8,024,000 — same memory/decision wave
    //   growth as the packed raise above). Raised once to measured delta
    //   plus ~1% headroom.
    // + C69 decision-first-runtime wave (TASK-001/002): the same 17
    //   src/core/agentRuntime/* modules plus their unit tests took unpacked to
    //   8,500,681 (154,681 over 8,346,000). Raise only the unpacked ceiling once
    //   to measured delta plus ~1% headroom.
    // + C80 bug-sweep fix cycle: same 23-bug fix wave took unpacked to 8,612,641
    //   (26,641 over 8,586,000). Raise only the unpacked ceiling once to measured
    //   delta plus ~1% headroom.
    // + C81 TASK-009: telemetry CLI command (src/cli/commands/telemetry.js +
    //   cli/index.js dispatch) measured unpacked 8,732,616 (32,616 over
    //   8,700,000). Raise only the unpacked ceiling once to measured delta plus
    //   ~1% headroom.
    // + UNIC_DECISION_MIGRATION S1-S4 (3.1.1): same adapter wave measured
    //   unpacked 8,887,558 (67,558 over 8,820,000). Raise only the unpacked
    //   ceiling once to measured delta plus ~1% headroom.
    // + AGENT_VM_RUNTIME V-wave: the same merged tree measured unpacked
    //   9,017,328 (40,328 over 8,977,000) — V-03/V-04/V-05 modules plus the
    //   V-06 bundle/excerpt surfaces. Raise once with ~1% headroom.
    // + C84–C89 backlog waves (same wave attribution as the packed raise above):
    //   measured unpacked 9,877,983 (769,983 over 9,108,000). Raise once with
    //   ~1% headroom.
    // + C91+C92 bug-fix wave (39 handoff tasks): measured unpacked 10,025,802
    //   (45,802 over 9,980,000). Raise once with ~1% headroom.
    // + C94 advisor-plan release (3.4.14): skill + create-scope guard + CHANGELOG
    //   measured unpacked 10,130,558 (558 over 10,130,000); after the review auto-fix rounds
    //   10,143,904 (~6 KB headroom under 10,150,000). Raise once, minimal margin.
    // + v3.4.18 block-breaker + worktree/skeleton/shell-mask guard fixes: measured unpacked
    //   10,164,807 (14,807 over 10,150,000). Raise once with ~1% headroom.
    // + C98 token-usage slice (3.4.24): usageReadiness module + telemetry usage CLI + docs +
    //   CHANGELOG measured unpacked 10,299,570 (9,570 over 10,290,000). Raise once with ~1% headroom.
    // + /ukit:ci-check (manual-only CI command): ci-check.mjs helper + command doc + design/CHANGELOG
    //   measured unpacked 10,419,319 (19,319 over 10,400,000). Raise once with ~1% headroom.
    // + orchestration wave (3.4.30 candidate): measured unpacked 10,666,899 (136,899 over
    //   10,530,000). Raise once to 10,780,000 (~1% headroom).
    // + OMP project compaction ownership: unpacked 10,782,063; raised once to 10,810,000.
    // + adaptive task-graph executor (plan-dispatch), layered estimator, per-agent OMP overrides:
    //   unpacked 10,820,996; raised once to 10,850,000.
    // + 3.4.34 P1 hook-interference fixes (operation evidence, heredoc scrub, containment reporting)
    //   + CHANGELOG: measured unpacked 10,850,042 (42 over 10,850,000). Raised once to 10,880,000.
    // + 3.4.35-3.4.41 Completion Gate fixes, regressions' changelog: measured unpacked 10,881,379. Raised once to 10,910,000.
    // + P1 correctness repair (READ_ONLY negation, release-identity drift, incremental intent scan): measured 10,919,431 (+28,473 B, all shipped runtime/src code; no test or stray files packed). Raised once to 10,940,000.
    // + Handoff fix-to-release (see packed-size note above): measured unpacked 11,029,791 (+168 KB vs the
    //   published 3.4.67 payload, all shipped gates/hooks/instructions/src; stray state removed, no duplicates).
    //   Raised once to 11,080,000 (~50 KB headroom).
    // + Reviewed hardening tail: measured 11,094,241 unpacked / 3,437,439 packed, 738 files.
    //   Net +232,764 bytes vs HEAD: claim/terminal lifecycle, reconciliation, gates and adapters;
    //   no runtime state, tests, transcripts or cache packed. Keep the packed ceiling unchanged;
    //   allow ~26 KB unpacked headroom for final release metadata.
    // Same owner decision: measured 11,176,873 unpacked; preserve all safety/runtime/docs.
    // 2026-10-30 owner authorization (one-time): unpacked ceiling 11,200,000 -> 11,300,000; measured 11,247,641
    //   (HEAD 11,199,608, +48,033) — the same shipped-source delta as the packed note above.
    // 2026-12-04 3.8.0 /ukit:security (owner mission: enterprise security assurance): measured 11,334,022
    //   unpacked / 3,235,610 packed, 798 files. The new shipped security runtime (15 zero-dep modules,
    //   command, skill + 5 lazy references, batch guard hook) is 352,340 bytes; no tests, fixtures, bench
    //   or state packed. Raised once 11,300,000 -> 11,380,000; packed ceiling unchanged.
    // 2026-12-05 3.9.0 /ukit:uiux (owner missions: UI/UX design intelligence phases 1-3): measured 11,659,454
    //   unpacked / 3,363,277 packed, 835 files. New shipped uiux skill + 24 lazy references, zero-dep helper
    //   runtime and command = 305,620 bytes; frontend-design removed (-4,275). No tests/fixtures/eval packed.
    //   Raised once 11,380,000 -> 11,700,000; packed ceiling unchanged.
    // 2026-12-05 3.10.0 project-intelligence + tier orchestration (owner missions): measured 11,760,335
    //   unpacked / 3,397,693 packed, 839 files. New shipped project-intel.mjs helper (40,837) + skill and
    //   4 lazy references (19,997) + ukit-deep-reasoner agents; 3 skills and 4 playbooks merged away.
    //   No tests/fixtures/eval/snapshots packed. Raised once 11,700,000 -> 11,830,000; packed unchanged.
    // 2026-12-05 3.10.2 v4 M6 (owner mission): new shipped in-proc hooks/compress-output.mjs (~2.4 KB) +
    //   3.10.x CHANGELOG entries; measured 11,829,968 before the 3.10.2 entry. Raised once -> 11,845,000.
    // 2026-12-05 v4 M6 Edit|Write in-proc port: new shipped hooks/stale-spec-guard.mjs + pre-edit-backup.mjs
    //   (~4.4 KB) + runHook exports in the index scripts; measured 11,848,078. Raised once -> 11,860,000.
    // 2026-12-09 5.2.22: ceiling kept at 11,860,000 (not raised); CHANGELOG 3.5.9-3.5.20 moved to
    //   docs/archive/ to make room for the EXEC-05 rules/playbooks.
    // 2026-12-10 5.2.36 V5 gap-closing waves 3-4: ~34 KB of new shipped runtime (verification-plan Cargo
    //   dependents, pending-confirmation options, mission plan scope/conflict/reported, sol-advisor revs,
    //   memory trust/scope diagnosis). CHANGELOG 5.2.26-5.2.35 moved to docs/archive/ first (-17 KB);
    //   remaining older sections are pinned by release-doc tests. Measured 11,876,653 before the 5.2.36
    //   entry grew. Raised once 11,860,000 -> 11,905,000; packed ceiling unchanged.
    // 2026-12-11 5.2.38 wave 7: ~7 KB of new shipped runtime (staged-release packaged/published/usable summary,
    //   unique prebuild install temp, closure/restore missing-master-material notes, worker English view).
    //   Measured 11,912,150 with the 5.2.38 entry. Raised once 11,905,000 -> 11,925,000; packed ceiling unchanged.
    expect(Number(packMeta.unpackedSize ?? 0)).toBeLessThan(11_925_000);

    const canvasFontFiles = (packMeta.files || [])
      .map((entry) => entry.path)
      .filter((filePath) => filePath.startsWith('template_project/.claude/skills/canvas-design/canvas-fonts/'));
    const canvasFontBinaries = canvasFontFiles.filter((filePath) => filePath.endsWith('.ttf'));

    expect(canvasFontFiles).toContain('template_project/.claude/skills/canvas-design/canvas-fonts/Outfit-Regular.ttf');
    expect(canvasFontBinaries.length).toBeLessThanOrEqual(5);
  });

  // MB-1 exclusion contract: npm `files` negations (`!`-prefixed) subtract from
  // the publish allowlist. The previous checker ignored negations entirely,
  // which made file-level exclusions unrepresentable and recreated the C42 trap
  // (an exclusion that was assumed but never actually effective). The three
  // checks below are strictly stronger than the old single assertion.
  const APPROVED_PACK_EXCLUSIONS = new Set([
    // pre-existing: SMB/network-copy temp files must never ship
    '!template_project/**/.smbdelete*',
    '!template_project/.smbdelete*',
    // Generated runtime state from the maintainer checkout's own template_project
    // sandbox (session route state, hook-latency transcripts, observability
    // segments). Consumers must seed a clean install and generate their own
    // state via hooks — shipping maintainer session state leaks session IDs
    // and pollutes fresh installs. The install pipeline never reads these
    // files from the artifact; installed projects regenerate them at runtime.
    // NOTE: this must NOT match template_project/ukit/... (shipped storage
    // seeds like template_project/ukit/storage/memory/user.json) — the
    // leading dot keeps the segment distinct, covered by the no-overmatch
    // regression below.
    '!template_project/.ukit/**',
    // Session-scoped skill-router owner-control state regenerated per project
    // by template_project/.claude/hooks/skill-router.sh. Any file with this
    // name under template_project/ is generated state (never authored), so the
    // filename-scoped pattern excludes generated state without removing its
    // neighbouring runtime files.
    '!template_project/**/skill-router-state.json',
    // 5.2.3: CPython bytecode generated when the Python gate tests import shipped skill scripts
    // (CI runs them before test:artifact). Always generated, never authored; the .py sources still
    // ship (tests/integration/packPycacheExclusion.test.js).
    '!**/__pycache__/**',
    '!**/*.pyc',
    // MB-1 (user-approved): C100 dev-only audit extractors, not runtime
    '!scripts/audit/c100/attribution-gap.mjs',
    '!scripts/audit/c100/implementer-attribution.mjs',
    '!scripts/audit/c100/trees-lifetimes.mjs',
    '!scripts/audit/c100/usage-provenance.mjs',
    // Repository-only coverage scanner; its docs allowlist is not distributed.
    '!scripts/audit/decision-coverage.mjs',
    // Offline maintainer transcript analysis; no consumer/runtime imports.
    '!scripts/audit/subagent-cost/**',
    // Round 5 closure: repo-only perf audit tooling (documented dev-only in .npmignore, no
    // src/bin/manifests/runtime import; its tests run from the repo checkout).
    '!scripts/perf/**',
    // Dev-only benchmark harnesses (decision A/B runs, eval + corpus scripts): nothing
    // shipped imports them — except decision-runtime-metrics.mjs, which a shipped src
    // module imports and which is re-included by the ordered entry after this negation
    // (see APPROVED_PACK_REINCLUSIONS).
    '!scripts/bench/**',
    // UVE maintainer-only benchmarks/probes (bench-impact imports tests/ helpers; salsa-probe is a Rust probe)
    '!scripts/uve/**',
    '!scripts/native/bench-*.mjs',
    '!scripts/native/salsa-probe/**',
    // Round4 size recovery: repo-only maintainer tooling (generator for the embedded router engine,
    // release progress reporter, dev benchmarks/stall capture). No shipped src/bin/runtime import;
    // referenced only by repo tests, package.json dev scripts and docs.
    '!scripts/dev/benchmark-verification-currency.mjs',
    '!scripts/dev/capture-omp-stall.mjs',
    '!scripts/install/generate-semantic-engine.mjs',
    // Checkout-only test, mirror, documentation and developer CLI wrappers;
    // installed projects use the separately shipped .claude/ukit helpers.
    '!scripts/install/sync-installed-mirror.mjs',
    '!scripts/test/run-handoff-isolated.mjs',
    '!scripts/docs/render-instructions.mjs',
    '!scripts/index/build-index.mjs',
    '!scripts/index/query-index.mjs',
    '!scripts/index/refresh-index.mjs',
    '!scripts/bug/triage.mjs',
    '!scripts/skill/audit-skill.mjs',
    '!scripts/release/progress-reporter.mjs',
    // maintainer-only real v3->v4 migration harness (spawns npm against the live registry)
    '!scripts/release/migration-e2e.mjs',
    // maintainer-only registry consumer e2e (npm CLI against the public registry, isolated HOME; registry-consumer.yml)
    '!scripts/e2e/registry-consumer.mjs',
    // maintainer-only predecessor->candidate migration check (V5-11; loopback registry, isolated HOME)
    '!scripts/release/migration-check.mjs',
    '!scripts/release/audit-template-skills.mjs',
    '!scripts/install/generate-v3-provenance.mjs',
    // 3.4.72 release gate: only the small prepublishOnly dispatcher ships. The full gate core
    // is repo-only maintainer tooling — npm publish happens from the development checkout, and
    // in an installed copy the shipped dispatcher fails closed with a clear refusal.
    // (release-steps.mjs is deliberately NOT excluded: the shipped verify-release.mjs imports
    // it, and `--post-publish` registry parity must load from installed copies.)
    '!scripts/release/publish-guard-core.mjs',
    // P0 size reduction (owner-approved, ceilings unchanged): repo-only maintainer tooling with no shipped src/bin/runtime
    // import. worktree-preflight backs the `worktree:preflight` dev script (a checkout-only command), measure-decision-gateway
    // is a benchmark harness run from tests, and codex-capability-probe is cited only by docs/manifest notes as the way the
    // c84 evidence was produced (consumers read the manifest, never run the probe).
    '!scripts/dev/worktree-preflight.mjs',
    '!scripts/dev/dead-code-check.mjs',
    '!scripts/audit/dead-modules.mjs',
    // twin-trace: repo-only audit tool (imports dead-modules, itself excluded); no shipped src/bin/runtime import.
    '!scripts/audit/twin-trace.mjs',
    // Live Codex acceptance runner for the UKit Advisor; imports tests/helpers, never shipped.
    '!scripts/dev/advisor-live-eval.mjs',
    '!scripts/measure-decision-gateway.mjs',
    '!scripts/probe/codex-capability-probe.mjs',
    // 5.2.14 size recovery (ceilings unchanged): repo-only maintainer tooling — V5 trace generator and
    // field-telemetry/replay + test-speed inventory audits; imported only by each other and repo tests.
    '!scripts/release/trace-master.mjs',
    '!scripts/audit/field-telemetry.mjs',
    '!scripts/audit/field-replay.mjs',
    '!scripts/audit/test-speed-inventory.mjs',
    // 3.5.3: the repo-only Release Policy overlay (rendered into this checkout's own CLAUDE.md/AGENTS.md).
    // It must never reach installed projects; the renderer skips the overlay when the file is absent.
    '!template_project/instructions/overlays/repo.md',
    // 3.5.5 size reduction: read only by tests (instructionRules/instructionRender/payloadDocs); no src, bin,
    // scripts, template_project or manifest reader ships it.
    '!manifests/instructionRules.yaml',
    // 3.5.3 size reduction (ceilings unchanged): src modules whose only importers are repo-only scripts
    // (themselves excluded above) or tests; no shipped src/bin/template module imports them.
    // instructionRenderer: scripts/docs/render-instructions.mjs; ompStallSnapshot: scripts/dev/capture-omp-stall.mjs;
    // auditSkill: scripts/skill/audit-skill.mjs; perturbation: scripts/bench/data-foundation.mjs;
    '!src/render/instructionRenderer.js',
    '!src/diagnostics/ompStallSnapshot.js',
    '!src/skill/auditSkill.js',
    '!src/core/observability/evaluation/perturbation.js',
    // 3.5.4: no importer in the packed graph (bin, src/cli, template_project, packed scripts);
    // reachable only from tests and repo-only scripts/bench. Flag-wired modules (decisionRuntime.*,
    // experiments.*, learning.overlays/candidates) have a config key but no loader in the package.
    '!src/core/observability/evaluation/scorecard.js',
    '!src/core/observability/evaluation/replay.js',
    '!src/index/sensitivePath.js',
  ]);

  // Ordered reinclusions: positive package.json entries declared AFTER a matching
  // negation. The blanket exclusion is dev-only hygiene, so only files a shipped
  // runtime module actually imports may override it — every override must be
  // individually approved here, and a hostile extra reinclusion behind the same
  // blanket negation fails governance instead of silently shipping.
  const APPROVED_PACK_REINCLUSIONS = new Set([
    // src/core/agentRuntime/evaluation.js (G6 gate comparison; imported by
    // src/core/agentRuntime/promotion.js) does
    // `import { UNKNOWN } from '../../../scripts/bench/decision-runtime-metrics.mjs'`.
    // Drop the reinclusion and every published install throws
    // ERR_MODULE_NOT_FOUND the first time the agent-runtime evaluation gate
    // loads; reorder it above the negation and the leak check rejects the
    // declaration order.
    'scripts/bench/decision-runtime-metrics.mjs',
  ]);

  it('includes every non-excluded file from package.json publish directories in npm pack output', async () => {
    const packageJson = JSON.parse(
      await fs.readFile(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'),
    );
    const packedFiles = new Set(
      (await getPackedFiles({ dryRun: true }))[0].files.map((entry) => entry.path),
    );
    const orderedPatterns = orderedPackPatternsFor(packageJson.files);

    const requiredRootFiles = ['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE'];
    const requiredPublishFiles = [];
    for (const publishDir of (packageJson.files || []).filter((entry) => !entry.startsWith('!'))) {
      const absoluteDir = path.join(PACKAGE_ROOT, publishDir);
      const files = await walkFiles(absoluteDir);
      for (const filePath of files) {
        const relativePath = path.relative(PACKAGE_ROOT, filePath).replace(/\\/g, '/');
        if (path.posix.basename(relativePath) === '.npmignore') {
          continue;
        }
        requiredPublishFiles.push(relativePath);
      }
    }

    // Ordered npm semantics: only files whose LAST matching pattern is a
    // negation are exempt from shipping. A file re-included by a later positive
    // entry is REQUIRED here — that is what makes the agent-runtime reinclusion
    // load-bearing instead of decorative.
    const missing = [...requiredRootFiles, ...requiredPublishFiles]
      .filter((relativePath) => !packedFiles.has(relativePath))
      .filter(
        (relativePath) => effectivelyExcludedPaths([relativePath], orderedPatterns).length === 0,
      )
      .sort();

    expect(missing).toEqual([]);
  });

  it('keeps every declared package.json exclusion out of the npm pack output', async () => {
    const packageJson = JSON.parse(
      await fs.readFile(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'),
    );
    const packedFiles = (await getPackedFiles({ dryRun: true }))[0].files.map(
      (entry) => entry.path,
    );
    const orderedPatterns = orderedPackPatternsFor(packageJson.files);
    expect(
      orderedPatterns.filter((entry) => entry.negated).length,
      'no !-negations declared in package.json files — the negative-completeness check is vacuous',
    ).toBeGreaterThan(0);

    // Ordered npm semantics: a packed file violates the contract only when its
    // last matching pattern is still a negation. A file deliberately
    // re-included by a later positive entry is governed by the
    // APPROVED_PACK_REINCLUSIONS governance check below instead.
    expect(effectivelyExcludedPaths(packedFiles, orderedPatterns)).toEqual([]);
  });

  it('allowlists every package.json pack exclusion (governance)', async () => {
    const packageJson = JSON.parse(
      await fs.readFile(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'),
    );
    const declared = (packageJson.files || []).filter((entry) => entry.startsWith('!'));
    const unapproved = declared.filter((entry) => !APPROVED_PACK_EXCLUSIONS.has(entry));
    expect(
      unapproved,
      'unapproved pack exclusions — review them and add to APPROVED_PACK_EXCLUSIONS before shipping',
    ).toEqual([]);
  });

  it('allowlists every ordered reinclusion overriding a pack exclusion (governance)', async () => {
    const packageJson = JSON.parse(
      await fs.readFile(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'),
    );
    const reinclusions = reinclusionPatternsFor(packageJson.files);
    const unapproved = reinclusions.filter((entry) => !APPROVED_PACK_REINCLUSIONS.has(entry));
    expect(
      unapproved,
      'unapproved ordered reinclusions — a positive files entry overriding a negation must be added to APPROVED_PACK_REINCLUSIONS with a runtime-import justification before shipping',
    ).toEqual([]);
  });

  // G6 runtime lane: shipped src code imports exactly one scripts/bench module.
  // Only a real pack proves the reinclusion survived — dropping the line from
  // package.json silently breaks every published install's agent-runtime
  // evaluation gate. (Declaring the entry above the negation would still pack
  // on npm 10.9.4, but is rejected by the leak check's pinned ordering.)
  it('ships the ordered reinclusion imported by the agent-runtime evaluation gate', async () => {
    const packedFiles = new Set(
      (await getPackedFiles({ dryRun: true }))[0].files.map((entry) => entry.path),
    );

    expect(packedFiles.has('src/core/agentRuntime/evaluation.js')).toBe(true);
    expect(packedFiles.has('scripts/bench/decision-runtime-metrics.mjs')).toBe(true);
    const artifactRoot = await preparePackedArtifact();
    // Membership alone cannot prove the runtime dependency graph loads from the artifact.
    await execFileAsync(process.execPath, ['--input-type=module', '-e',
      "await import('./src/core/agentRuntime/evaluation.js');"], { cwd: artifactRoot });
  });

  describe('pack exclusion contract regression (MB-1)', () => {
    const regNegations = [
      'scripts/audit/c100/attribution-gap.mjs',
      'template_project/**/.smbdelete*',
    ];

    it('an approved exclusion subtracts exactly its target file', () => {
      const required = [
        'scripts/release/verify-release.mjs',
        'scripts/audit/c100/attribution-gap.mjs',
      ];
      const remaining = required.filter(
        (p) => negatedPaths([p], regNegations).length === 0,
      );
      expect(remaining).toEqual(['scripts/release/verify-release.mjs']);
    });

    it('an exclusion does not overmatch neighbouring files', () => {
      expect(negatedPaths(['scripts/audit/c100/attribution-gap.mjs.map'], regNegations)).toEqual([]);
      expect(negatedPaths(['scripts/audit/c100/sub/attribution-gap.mjs'], regNegations)).toEqual([]);
    });

    it('a file that leaks into the pack despite exclusion is flagged', () => {
      const packed = ['bin/ukit', 'scripts/audit/c100/attribution-gap.mjs'];
      expect(negatedPaths(packed, regNegations)).toEqual([
        'scripts/audit/c100/attribution-gap.mjs',
      ]);
    });

    it('a normal publish file missing from the pack is still flagged', () => {
      const packed = new Set(['bin/ukit']);
      const required = ['bin/ukit', 'src/cli/commands/install.js'];
      const missing = required.filter(
        (p) => !packed.has(p) && negatedPaths([p], regNegations).length === 0,
      );
      expect(missing).toEqual(['src/cli/commands/install.js']);
    });

    it('a required runtime file is never treated as excludable', () => {
      const missing = ['bin/ukit'].filter(
        (p) => negatedPaths([p], regNegations).length === 0,
      );
      expect(missing).toEqual(['bin/ukit']);
    });

    it('a negation outside the approved allowlist is rejected', () => {
      const declared = [
        '!scripts/audit/c100/attribution-gap.mjs',
        '!scripts/some-new-tool.mjs',
      ];
      expect(declared.filter((e) => !APPROVED_PACK_EXCLUSIONS.has(e))).toEqual([
        '!scripts/some-new-tool.mjs',
      ]);
    });

    it('double-star negations match nested and zero-segment paths only', () => {
      const pattern = ['template_project/**/.smbdelete*'];
      expect(negatedPaths(['template_project/a/b/.smbdeleteABC'], pattern).length).toBe(1);
      expect(negatedPaths(['template_project/.smbdeleteA'], pattern).length).toBe(1);
      expect(negatedPaths(['template_project/.claude/x'], pattern).length).toBe(0);
    });
  });

  // Generated runtime state (maintainer-checkout sentinels): running hooks inside
  // the repo's own template_project/ sandbox writes session-scoped state
  // (.ukit/storage/*, .claude/ukit/skill-router-state.json). package.json must
  // exclude exactly those generated paths — without shipping maintainer session
  // state in the release tarball, and without overmatching the REQUIRED shipped
  // runtime under template_project/ukit/ and template_project/.claude/ukit/.
  describe('generated runtime state exclusion contract (maintainer-checkout sentinels)', () => {
    const sentinelNegations = [
      'template_project/.ukit/**',
      'template_project/**/skill-router-state.json',
    ];

    it('every observed generated sentinel path is excluded', () => {
      const generated = [
        'template_project/.ukit/storage/cache/compact-pressure.json',
        'template_project/.ukit/storage/cache/hook-latency/session.jsonl',
        'template_project/.ukit/storage/cache/route-state/session.json',
        'template_project/.ukit/storage/observability/segments/active.jsonl',
        'template_project/.claude/ukit/skill-router-state.json',
      ];
      expect(negatedPaths(generated, sentinelNegations).sort()).toEqual(generated.sort());
    });

    it('the negations never overmatch required shipped runtime', () => {
      // template_project/ukit/ (storage seeds shipped on purpose) and the
      // .claude/ukit runtime tree must stay out of every negation's reach;
      // the filename-scoped router-state pattern must not swallow neighbours
      // or lookalike suffixes.
      expect(
        negatedPaths(
          [
            'template_project/ukit/storage/memory/user.json',
            'template_project/ukit/storage/config.json',
            'template_project/.claude/ukit/index/route-task.mjs',
            'template_project/.claude/ukit/runtime/async-lock.mjs',
            'template_project/.claude/hooks/skill-router.sh',
            'template_project/.claude/ukit/skill-router-state.json.bak',
            'template_project/.claude/ukit/skill-router-state.mjs',
          ],
          sentinelNegations,
        ),
      ).toEqual([]);
    });
  });

  it('keeps generated maintainer-checkout sentinel files out of a real pack while required template runtime stays in', async () => {
    // Fully disposable: the pack runs against a throwaway COPY of the pack
    // surface (package.json, .npmignore, and every positive `files` entry)
    // inside tmpDir. The exact sentinel class observed leaking into the
    // artifact is regenerated inside the copy only — the live checkout's
    // generated state is never a precondition, never overwritten, and never
    // cleaned up by this test; afterEach removes the whole fixture.
    const fixtureRoot = path.join(tmpDir, 'pack-fixture');
    await fs.mkdir(fixtureRoot);
    const packageJson = JSON.parse(
      await fs.readFile(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'),
    );
    const surfaceEntries = ['.npmignore', 'package.json'].concat(
      (packageJson.files || [])
        .filter((entry) => !entry.startsWith('!'))
        .map((entry) => entry.replace(/\/+$/, '')),
    );
    for (const entry of surfaceEntries) {
      await fs.cp(path.join(PACKAGE_ROOT, entry), path.join(fixtureRoot, entry), {
        recursive: true,
      });
    }

    const generatedPaths = [
      'template_project/.ukit/storage/cache/hook-latency/pack-sentinel.jsonl',
      'template_project/.ukit/storage/cache/route-state/pack-sentinel.json',
      'template_project/.ukit/storage/observability/segments/active.jsonl',
      'template_project/.claude/ukit/skill-router-state.json',
    ];
    const sentinelBytes = Buffer.from('{"generated":true}\n');
    for (const relativePath of generatedPaths) {
      const absolutePath = path.join(fixtureRoot, relativePath);
      await fs.mkdir(path.dirname(absolutePath), { recursive: true });
      await fs.writeFile(absolutePath, sentinelBytes);
    }

    const [packMeta] = await getPackedFiles({ dryRun: true, cwd: fixtureRoot });
    const packedPaths = new Set((packMeta.files || []).map((entry) => entry.path));

    const leaked = generatedPaths.filter((relativePath) => packedPaths.has(relativePath));
    expect(leaked, 'generated runtime state leaked into the pack').toEqual([]);

    // Live generated state the copy carried in (a maintainer checkout's real
    // session files) must be excluded as well — the sweep never assumes the
    // fixture only contains this test's own sentinels.
    const sweptGenerated = [...packedPaths].filter(
      (relativePath) =>
        relativePath.startsWith('template_project/.ukit/')
        || (relativePath.startsWith('template_project/')
          && path.posix.basename(relativePath) === 'skill-router-state.json'),
    );
    expect(sweptGenerated, 'pre-existing generated runtime state leaked into the pack').toEqual([]);

    const requiredRuntime = [
      'template_project/ukit/storage/memory/user.json',
      'template_project/.claude/ukit/index/route-task.mjs',
      'template_project/.claude/ukit/runtime/async-lock.mjs',
      'template_project/.claude/hooks/skill-router.sh',
      'template_project/CLAUDE.md',
    ];
    const missing = requiredRuntime.filter((relativePath) => !packedPaths.has(relativePath));
    expect(missing, 'required template runtime dropped by the sentinel exclusions').toEqual([]);
  });

  // Ordered reinclusion contract (G6 runtime lane): this repo requires the LAST
  // matching pattern to win (stricter than npm 10.9.4), so the runtime reinclusion
  // of scripts/bench/decision-runtime-metrics.mjs behind !scripts/bench/** is
  // intentional and effective — while any OTHER file re-included behind the same
  // blanket negation must stay governed.
  describe('ordered reinclusion contract (G6 runtime lane)', () => {
    const orderedReinclusion = [
      { pattern: 'scripts/bench/**', negated: true },
      { pattern: 'scripts/bench/decision-runtime-metrics.mjs', negated: false },
    ];
    const invertedOrder = [
      { pattern: 'scripts/bench/decision-runtime-metrics.mjs', negated: false },
      { pattern: 'scripts/bench/**', negated: true },
    ];

    it('a reincluded runtime file is not treated as an exclusion leak', () => {
      expect(
        effectivelyExcludedPaths(['scripts/bench/decision-runtime-metrics.mjs'], orderedReinclusion),
      ).toEqual([]);
    });

    it('contract pins the order: a negation after the reinclusion marks the runtime file excluded', () => {
      // npm 10.9.4 packs the file either way; the contract deliberately does
      // not — the reinclusion must stay declared AFTER the blanket negation.
      expect(
        effectivelyExcludedPaths(['scripts/bench/decision-runtime-metrics.mjs'], invertedOrder),
      ).toEqual(['scripts/bench/decision-runtime-metrics.mjs']);
    });

    it('sibling bench files stay excluded under the blanket negation', () => {
      expect(
        effectivelyExcludedPaths(
          [
            'scripts/bench/decision-runtime-baseline.mjs',
            'scripts/bench/decision-runtime-variant.mjs',
          ],
          orderedReinclusion,
        ),
      ).toEqual([
        'scripts/bench/decision-runtime-baseline.mjs',
        'scripts/bench/decision-runtime-variant.mjs',
      ]);
    });

    it('only positive entries overriding an earlier negation count as reinclusions', () => {
      expect(
        reinclusionPatternsFor([
          'src/',
          '!scripts/bench/**',
          'scripts/bench/decision-runtime-metrics.mjs',
        ]),
      ).toEqual(['scripts/bench/decision-runtime-metrics.mjs']);
      // ordinary publish directories declared after a negation are not reinclusions
      expect(
        reinclusionPatternsFor(['!scripts/audit/subagent-cost/**', 'template_project/']),
      ).toEqual([]);
    });

    it('a hostile reinclusion behind the approved bench exclusion fails governance', () => {
      const hostile = reinclusionPatternsFor([
        '!scripts/bench/**',
        'scripts/bench/decision-runtime-metrics.mjs',
        'scripts/bench/decision-runtime-variant.mjs',
      ]).filter((entry) => !APPROVED_PACK_REINCLUSIONS.has(entry));
      expect(hostile).toEqual(['scripts/bench/decision-runtime-variant.mjs']);
    });

    it('runtime absence: a required reincluded file missing from the pack is flagged', () => {
      // mirrors the completeness filter: a reincluded file is REQUIRED to ship,
      // never silently skipped as "excluded"
      const packed = new Set(['bin/ukit']);
      const required = ['bin/ukit', 'scripts/bench/decision-runtime-metrics.mjs'];
      const missing = required.filter(
        (p) => !packed.has(p) && effectivelyExcludedPaths([p], orderedReinclusion).length === 0,
      );
      expect(missing).toEqual(['scripts/bench/decision-runtime-metrics.mjs']);
    });
  });

  it('ships readable regular files and executable entrypoints in the packed artifact metadata', async () => {
    const [packMeta] = await getPackedFiles({ dryRun: true });
    const modeByPath = new Map(packMeta.files.map((entry) => [entry.path, Number(entry.mode ?? 0)]));

    const readableFiles = [
      'src/cli/commands/install.js',
      'template_project/CLAUDE.md',
      'template_project/AGENTS.md',
      'manifests/platform.full.yaml',
    ];
    for (const filePath of readableFiles) {
      const mode = modeByPath.get(filePath);
      expect(mode, `missing packed mode for ${filePath}`).toBeTypeOf('number');
      expect(mode & 0o004, `${filePath} should be world-readable in the published tarball`).toBe(0o004);
    }

    const executableFiles = [
      'bin/ukit',
      'template_project/.claude/hooks/skill-router.sh',
      'template_project/.claude/hooks/task-watchdog.sh',
    ];
    for (const filePath of executableFiles) {
      const mode = modeByPath.get(filePath);
      expect(mode, `missing packed mode for ${filePath}`).toBeTypeOf('number');
      // Windows has no POSIX exec bit, so npm pack there records none; releases are packed on POSIX.
      if (process.platform !== 'win32') {
        expect(mode & 0o001, `${filePath} should be executable in the published tarball`).toBe(0o001);
      }
    }
  });

  it('can install a project from the packed artifact and run the shipped index/router helpers', async () => {
    const projectDir = path.join(tmpDir, 'project');
    await fs.mkdir(path.join(projectDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'release-smoke-app',
        packageManager: 'yarn@1.22.22',
        dependencies: { react: '^18.2.0' },
        scripts: { test: 'vitest' },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(projectDir, 'src', 'components', 'App.jsx'),
      'export function App() { return <div>Hello</div>; }\n',
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install', '--tools=codex'] });

    await expect(fs.access(path.join(projectDir, 'CLAUDE.md'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, 'AGENTS.md'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.codex', 'settings.local.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'settings.local.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, 'opencode.json'))).rejects.toThrow();
    await expect(fs.access(path.join(projectDir, '.claude', 'ukit', 'index', 'build-index.mjs'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.ukit', 'storage', 'config.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'))).resolves.toBeUndefined();

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], {
      cwd: projectDir,
    });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Package this app into Docker with docker compose',
        '--target',
        'src/components/App.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: projectDir },
    );

    expect(stdout).toContain('docker-packaging');
  });

  it('supports the default packed install path with codex adapter intact', async () => {
    const projectDir = path.join(tmpDir, 'default-install-project');
    await fs.mkdir(path.join(projectDir, 'src', 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'default-install-project',
        packageManager: 'yarn@1.22.22',
        dependencies: { react: '^18.2.0' },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(projectDir, 'src', 'lib', 'feature.js'),
      'export const feature = true;\n',
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install'] });

    await expect(fs.access(path.join(projectDir, '.codex', 'settings.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'settings.local.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', 'research', 'REFERENCE.md'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', 'pptx', 'html2pptx.md'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', '_shared', 'ooxml', 'scripts', 'validate.py'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', 'pdf', 'scripts', 'fill_fillable_fields.py'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', 'canvas-design', 'canvas-fonts', 'Outfit-Regular.ttf'))).resolves.toBeUndefined();

    const pptxOoxmlStat = await fs.lstat(path.join(projectDir, '.claude', 'skills', 'pptx', 'ooxml'));
    expect(pptxOoxmlStat.isSymbolicLink()).toBe(true);
  });

  it('installs and routes the hidden DuraOne lane from the packed artifact on nested monorepo layouts', async () => {
    const projectDir = path.join(tmpDir, 'duraone-packed-project');
    await fs.mkdir(path.join(projectDir, 'apps', 'web', 'FE_DuraOne', 'src', 'composables'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'duraone-packed-project',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(projectDir, 'apps', 'web', 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      'export function useAgreement() { return true; }\n',
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install'] });

    await expect(
      fs.access(path.join(projectDir, '.claude', 'skills', 'duraone', 'SKILL.md')),
    ).resolves.toBeUndefined();

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: projectDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Làm theo kiểu của thằng duraone cho agreement composable này',
        '--target',
        'apps/web/FE_DuraOne/src/composables/useAgreement.js',
        '--adapter',
        'codex',
      ],
      { cwd: projectDir },
    );

    expect(stdout).toContain('duraone');
  });

  // case 10: template_project/.omp/** is force-added into git, so it is easy for it to be
  // tracked locally yet absent from the tarball. Only a real pack proves it ships.
  // TASK-046 / spec §17 Phase 9: the PROJECT_IMPORTANT.md owner-file lane must ship in
  // the tarball — the seed, the SessionStart hook, and both runtime modules the hook
  // shells out to. All four live under packaged dirs, so only a real pack proves it.
  it('ships all four Phase-9 PROJECT_IMPORTANT.md assets in the npm tarball', async () => {
    const [packMeta] = await getPackedFiles({ dryRun: true });
    const packedPaths = new Set(packMeta.files.map((entry) => entry.path));

    const required = [
      'template_project/PROJECT_IMPORTANT.md',
      'template_project/.claude/hooks/project-important.sh',
      'template_project/.claude/ukit/runtime/project-important.mjs',
      'template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs',
    ];
    const missing = required.filter((filePath) => !packedPaths.has(filePath));
    expect(missing).toEqual([]);

    const modeByPath = new Map(packMeta.files.map((entry) => [entry.path, Number(entry.mode ?? 0)]));
    expect(modeByPath.get('template_project/.claude/hooks/project-important.sh')).toBeTypeOf('number');
    if (process.platform !== 'win32') { // no POSIX exec bit on Windows (see above)
      expect(modeByPath.get('template_project/.claude/hooks/project-important.sh') & 0o001).toBe(0o001);
    }
  });

  it('seeds PROJECT_IMPORTANT.md and wires the project-important hook from a packed install', async () => {
    const projectDir = path.join(tmpDir, 'pi-packed-project');
    await fs.mkdir(path.join(projectDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ name: 'pi-packed-project', packageManager: 'yarn@1.22.22' }, null, 2),
      'utf8',
    );

    const artifactRoot = await installPackedCli({ projectDir, args: ['install'] });

    // Seed created with exact template bytes.
    const expected = await fs.readFile(path.join(artifactRoot, 'template_project', 'PROJECT_IMPORTANT.md'));
    const seeded = await fs.readFile(path.join(projectDir, 'PROJECT_IMPORTANT.md'));
    expect(seeded.equals(expected)).toBe(true);

    // Runtime hook installed + executable, plus the runtime modules it resolves.
    const hookPath = path.join(projectDir, '.claude', 'hooks', 'project-important.sh');
    const hookStat = await fs.stat(hookPath);
    expect(hookStat.isFile()).toBe(true);
    if (process.platform !== 'win32') expect(hookStat.mode & 0o111).not.toBe(0); // no exec bit on Windows
    await expect(
      fs.access(path.join(projectDir, '.claude', 'ukit', 'runtime', 'project-important.mjs')),
    ).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(projectDir, '.claude', 'ukit', 'runtime', 'sensitive-value-scanner.mjs')),
    ).resolves.toBeUndefined();

    // Settings wiring: SessionStart carries the hook command.
    const settings = JSON.parse(
      await fs.readFile(path.join(projectDir, '.claude', 'settings.json'), 'utf8'),
    );
    const sessionStartCommands = (settings.hooks?.SessionStart ?? [])
      .flatMap((entry) => entry.hooks || [])
      .map((hook) => hook.command || '');
    expect(sessionStartCommands.some((command) => command.includes('project-important.sh'))).toBe(true);
    // Spec: project-important.sh must run FIRST in SessionStart so the owner
    // instruction reaches the context before any other hook output.
    expect(sessionStartCommands[0]).toContain('project-important.sh');
  });

  it('keeps owner edits to PROJECT_IMPORTANT.md byte-identical across a packed reinstall', async () => {
    const projectDir = path.join(tmpDir, 'pi-reinstall-project');
    await fs.mkdir(path.join(projectDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ name: 'pi-reinstall-project', packageManager: 'yarn@1.22.22' }, null, 2),
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install'] });

    const ownerBytes = Buffer.from('# Owner rules — do not overwrite.\ncustom line\n', 'utf8');
    await fs.writeFile(path.join(projectDir, 'PROJECT_IMPORTANT.md'), ownerBytes);

    await installPackedCli({ projectDir, args: ['install'] });

    const after = await fs.readFile(path.join(projectDir, 'PROJECT_IMPORTANT.md'));
    expect(after.equals(ownerBytes)).toBe(true);
  });

  it('ships the omp bridge mapping for project-important.sh in a packed omp install', async () => {
    const projectDir = path.join(tmpDir, 'pi-omp-packed-project');
    await fs.mkdir(path.join(projectDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ name: 'pi-omp-packed-project', packageManager: 'yarn@1.22.22' }, null, 2),
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install', '--tools=omp'] });

    const bridge = await fs.readFile(
      path.join(projectDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js'),
      'utf8',
    );
    expect(bridge).toContain('project-important.sh');
    expect(bridge).toMatch(/session_start[^\n]*project-important\.sh/);
  });

  it('installs the omp adapter from the packed artifact', async () => {
    const projectDir = path.join(tmpDir, 'omp-packed-project');
    await fs.mkdir(path.join(projectDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'omp-packed-project',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(projectDir, 'src', 'feature.js'), 'export const x = 1;\n', 'utf8');

    await installPackedCli({ projectDir, args: ['install', '--tools=omp'] });

    await expect(fs.access(path.join(projectDir, '.omp', 'config.yml'))).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(projectDir, '.omp', 'agents', 'code-reviewer.md')),
    ).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(projectDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js')),
    ).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.antigravity'))).rejects.toThrow();
  });

  // TASK-004 / SPEC §12 — the OpenCode lane is removed; the release tarball must
  // ship zero adapter-presets/opencode entries (regression net for package.json
  // `files` + .npmignore drift).
  it('ships zero adapter-presets/opencode entries in the npm tarball', async () => {
    const packedFiles = (await getPackedFiles({ dryRun: true }))[0].files.map(
      (entry) => entry.path,
    );
    const opencodeEntries = packedFiles.filter((filePath) =>
      filePath.includes('adapter-presets/opencode'),
    );
    expect(opencodeEntries).toEqual([]);
  });

  it('ships the OMP dispatch guard and its bridge/runtime dependencies', async () => {
    const [packMeta] = await getPackedFiles({ dryRun: true });
    const packedPaths = new Set(packMeta.files.map((entry) => entry.path));
    for (const file of [
      'template_project/.omp/hooks/pre/ukit-bridge.js',
      'template_project/.claude/ukit/runtime/omp-task-dispatch-guard.mjs',
      'template_project/.claude/ukit/runtime/async-lock.mjs',
      'template_project/.claude/ukit/runtime/execution-ledger.mjs',
    ]) expect(packedPaths.has(file), file).toBe(true);
  });

  // TASK-002 (M06-02) — the memory stack must ship complete in the release
  // tarball: src/core/memory modules, the decision client, and the shipped
  // .mjs runtime mirrors the installed hooks shell out to. All live under
  // packaged dirs, so only a real pack proves it.
  it('ships the memory modules and .mjs mirrors in the npm tarball', async () => {
    const [packMeta] = await getPackedFiles({ dryRun: true });
    const packedPaths = new Set(packMeta.files.map((entry) => entry.path));

    const required = [
      'src/core/memory/storeV2.js',
      'src/core/memory/storeV2Loader.js',
      'src/core/memory/recordStore.js',
      'src/core/memory/records.js',
      'src/core/memory/mutateMemory.js',
      'src/core/memory/storeBackup.js',
      'src/core/memory/migrate.js',
      'src/core/memory/userMemory.js',
      'src/core/memory/writeGuard.js',
      'src/core/memory/writeClassification.js',
      'src/core/memory/memoryFreshness.js',
      'src/core/memory/policy.js',
      'src/decision/client.js',
      'src/decision/protocol.js',
      'src/cli/commands/memory.js',
      'template_project/.claude/ukit/runtime/memory-freshness.mjs',
      'template_project/.claude/ukit/runtime/memory-policy.mjs',
      'template_project/.claude/ukit/runtime/memory-recall.mjs',
      'template_project/.claude/ukit/runtime/memory-check.mjs',
      'template_project/.claude/ukit/runtime/memory-validity.mjs',
      'src/core/memory/recallEngine.js',
      'src/core/memory/memoryCheck.js',
      'src/core/memory/memoryCheckRun.js',
      'src/core/memory/writeGate.js',
      'template_project/.claude/hooks/session-episode.sh',
      'template_project/.claude/hooks/session-episode-start.mjs',
      'template_project/ukit/storage/memory/user.json',
    ];
    const missing = required.filter((filePath) => !packedPaths.has(filePath));
    expect(missing).toEqual([]);
  });
});
