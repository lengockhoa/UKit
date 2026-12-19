// @test-size large — honest resource profile: one real runInstallPipeline drive into a disposable
// consumer (shared worker singleton, torn down afterAll) + real host-CLI subprocess drives
// (`<binary> --version`); everything else is in-process probes over the shipped adapter module.
// b34 lane P, families 023 + 026 — one per-workstream it() per pooled row.
//
//   023 "Read all applicable repository and project instructions along the affected normal entry
//       paths." (textSha 0fbc9f6c7195f31f, V5-09 + V5-13) — the real install pipeline entry point
//       installs the current candidate's instruction set into a disposable consumer, and the
//       installed instruction files are read back along the normal entry paths (project-root
//       CLAUDE.md / AGENTS.md, the .omp/AGENTS.md entry path, the docs context tier, and for V5-13
//       the AI_HANDOFF run-cursor instructions) — each exists, is non-empty, and cross-references
//       the entry-path artifacts.
//   026 "Identify the exact installed host or adapter and its current supported capabilities."
//       (textSha ec60e23bc10f46e6, V5-07 claude-code / V5-08 omp / V5-09 codex) — the shipped
//       detector resolves the exact host from its own env markers (and refuses to guess:
//       ambiguous/absent markers resolve null), the lane probe reports the supported status with
//       the owned completion API and the real runner primitives, the subagent-orchestration surface
//       reports the current per-capability statuses (never fabricated control), and the real
//       installed host CLI is driven on this machine.
// Per-workstream record bases are pinned in p-helpers.mjs (basis023/basis026); the ledger flip
// happens later via the auditor-gated apply script — this file produces evidence only.
// Cases: 5 (2 per-workstream 023 rows + 3 per-workstream 026 rows).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  HOST_026, ROOT, basis023, basis026, expectSentenceIdentity, makeTmpTracker,
} from './p-helpers.mjs';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import {
  HOST_NAMES, OWNED_COMPLETION_API, detectHost, listHostAdapters, probeHostAdapter, probeSubagentCapabilities,
} from '../../../src/core/agentRuntime/adapters.js';

const { tmp, teardown } = makeTmpTracker();
let installBase = null;

// One real install into a disposable consumer, lazily built and shared by both 023 rows.
let installPromise = null;
const installedConsumer = () => {
  if (!installPromise) {
    installBase = tmp('ukit-b34-p023-');
    const project = path.join(installBase, 'project');
    const home = path.join(installBase, 'home');
    fs.mkdirSync(project, { recursive: true });
    fs.mkdirSync(home, { recursive: true });
    const pathConfig = {
      projectRoot: project,
      templatesRoot: path.join(ROOT, 'template_project'),
      manifestPath: path.join(ROOT, 'manifests/platform.full.yaml'),
      userManifestPath: path.join(ROOT, 'manifests/platform.user.yaml'),
      installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'),
      backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
    };
    const quiet = () => { const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {}; return () => { console.log = l; console.warn = w; }; };
    installPromise = (async () => {
      delete process.env.UKIT_TEST_FAULT_AT; // the fault seam is inert for a plain install
      const restore = quiet();
      try {
        const r = await runInstallPipeline({ packageVersion: '0.3.0-test', pathConfig, dryRun: false, homeDir: home });
        if (r?.error) throw new Error(r.error);
        return { project, error: undefined };
      } catch (e) {
        return { project, error: String(e?.message ?? e) };
      } finally { restore(); }
    })();
  }
  return installPromise;
};

afterAll(() => {
  installPromise = null;
  if (installBase) { fs.rmSync(installBase, { recursive: true, force: true }); installBase = null; }
  teardown();
});

// The installed instruction entry paths per workstream (its own ledger gap wording).
const INSTALLED_PATHS_023 = {
  'V5-09': ['CLAUDE.md', 'AGENTS.md', path.join('.omp', 'AGENTS.md'), path.join('docs', 'PROJECT.md'), path.join('docs', 'MEMORY.md'), path.join('docs', 'CODE_MAP.md')],
  'V5-13': ['CLAUDE.md', 'AGENTS.md', path.join('.omp', 'AGENTS.md'), path.join('docs', 'PROJECT.md'), path.join('docs', 'MEMORY.md'), path.join('docs', 'CODE_MAP.md'), path.join('docs', 'AI_HANDOFF', 'RULES.md'), path.join('docs', 'AI_HANDOFF', 'ACTIVE.md')],
};

// The exact installed host CLI binary per workstream (driven on this machine).
const HOST_CLI = { 'claude-code': 'claude', 'omp': 'omp', 'codex': 'codex' };

describe('b34 process-step lane, family 023 — instructions readable along the affected normal entry paths of a real installed consumer', () => {
  const drive023 = async (ws) => {
      expectSentenceIdentity(ws, '023');
      const { project, error } = await installedConsumer();
      expect(error, `${ws}:023 the real install pipeline entry point completes into the disposable consumer`).toBeUndefined();
      // the instructions exist and are non-empty along each normal entry path
      const readBack = {};
      for (const rel of INSTALLED_PATHS_023[ws]) {
        const abs = path.join(project, rel);
        expect(fs.existsSync(abs), `${ws}:023 the installed instruction file exists on its entry path: ${rel}`).toBe(true);
        const content = fs.readFileSync(abs, 'utf8');
        expect(content.length, `${ws}:023 the installed instruction file is non-empty: ${rel}`).toBeGreaterThan(0);
        readBack[rel] = content;
      }
      // the installed CLAUDE.md cross-references the entry-path artifacts (reachable, not orphaned)
      const claude = readBack['CLAUDE.md'];
      expect(claude, `${ws}:023 the installed CLAUDE.md references the docs context tier (docs/PROJECT.md)`).toContain('docs/PROJECT.md');
      expect(claude, `${ws}:023 the installed CLAUDE.md references docs/MEMORY.md`).toContain('docs/MEMORY.md');
      expect(claude, `${ws}:023 the installed CLAUDE.md references the installed runtime instruction tier (.claude/ukit)`).toContain('.claude/ukit');
      // the pinned per-workstream record (rows-file basis) matches the fresh drive
      const basis = basis023(ws);
      expect(basis.includes(`${ws}:023 dated record (recorded 2026-12-19)`), `${ws}:023 the record is dated`).toBe(true);
      expect(basis, `${ws}:023 the record names the real install pipeline entry point`).toContain('runInstallPipeline');
      expect(basis, `${ws}:023 the record names the manifests the install drove`).toContain('manifests/platform.full.yaml');
      for (const rel of INSTALLED_PATHS_023[ws]) {
        expect(basis, `${ws}:023 the record names the entry path ${rel}`).toContain(rel.split(path.sep).join('/'));
      }
      expect(basis, `${ws}:023 the record cites the family driving test by its exact title`).toContain(`p-entrypaths-023-026.test.js#[${ws}:023]`);
  };
  // literal per-row it() titles — the rows-file refs cite them byte-exact
  it('[V5-09:023] all applicable repository and project instructions are readable along the affected normal entry paths of a real installed consumer', () => drive023('V5-09'), 30_000);
  it('[V5-13:023] all applicable repository and project instructions are readable along the affected normal entry paths of a real installed consumer', () => drive023('V5-13'), 30_000);
});

describe('b34 process-step lane, family 026 — the exact installed host identified with its current supported capabilities by real probes', () => {
  const drive026 = (ws) => {
    const host = HOST_026[ws];
      expectSentenceIdentity(ws, '026');
      // --- identification: the shipped detector resolves ${host} from its own env markers ---
      const markerKeys = { 'omp': 'OMP_HOME', 'claude-code': 'CLAUDECODE', 'codex': 'CODEX_SANDBOX' };
      expect(detectHost({ [markerKeys[host]]: '1' }), `${ws}:026 detectHost resolves ${host} from its documented env markers`).toBe(host);
      // explicit identity always wins
      expect(detectHost({ UKIT_HOST: host }), `${ws}:026 the explicit UKIT_HOST identity resolves ${host}`).toBe(host);
      // never a guess: ambiguous marker sets and absent markers resolve null
      const otherKey = { 'omp': 'CODEX_SANDBOX', 'claude-code': 'OMP_HOME', 'codex': 'CLAUDECODE' }[host];
      expect(detectHost({ [markerKeys[host]]: '1', [otherKey]: '1' }), `${ws}:026 ambiguous marker sets resolve null (never a guessed lane)`).toBeNull();
      expect(detectHost({}), `${ws}:026 absent markers resolve null`).toBeNull();

      // --- lane probe: the supported status + owned completion API + real runner primitives ---
      const probe = probeHostAdapter(host, { liveHostE2E: true });
      expect(probe.name, `${ws}:026 the lane probe names the exact host`).toBe(host);
      expect(probe.supported, `${ws}:026 the lane probe reports supported (live host E2E declared, darwin primitives present)`).toBe('supported');
      expect(probe.completionApi, `${ws}:026 the lane reports the owned completion API`).toBe(OWNED_COMPLETION_API);
      expect(probe.primitives.spawn, `${ws}:026 the spawn primitive is available`).toBe(true);
      expect(probe.primitives.processGroupKill, `${ws}:026 the processGroupKill primitive is available on darwin`).toBe(true);
      expect(probe.primitives.livenessProbe, `${ws}:026 the livenessProbe primitive is available`).toBe(true);
      // without declared live evidence the probe never claims supported (fail-closed ladder)
      const unproven = probeHostAdapter(host);
      expect(unproven.supported, `${ws}:026 without declared live E2E the probe stays unsupported-probe (never derived from primitive presence)`).toBe('unsupported-probe');

      // --- subagent-orchestration surface: the current per-capability statuses, never fabricated ---
      const caps = probeSubagentCapabilities(host);
      expect(caps.host, `${ws}:026 the capability probe resolves the same exact host`).toBe(host);
      expect(caps.capabilities.completionSignal.status, `${ws}:026 the owned completionSignal is supported`).toBe('supported');
      expect(caps.capabilities.fork.status, `${ws}:026 fork is unsupported — no host state-inheritance API`).toBe('unsupported');
      expect(caps.capabilities.fork.reason, `${ws}:026 the fork refusal carries its typed reason`).toBe('no_host_state_inheritance_api');
      if (host === 'codex') {
        for (const cap of ['toolFiltering', 'writeScope', 'modelBind', 'usageCache']) {
          expect(caps.capabilities[cap].status, `${ws}:026 the host-API-less cell ${cap} stays unsupported`).toBe('unsupported');
        }
      } else {
        for (const cap of ['toolFiltering', 'writeScope', 'modelBind']) {
          expect(caps.capabilities[cap].status, `${ws}:026 the advisory surface ${cap} stays advisory (never promised control)`).toBe('advisory');
        }
      }

      // --- the real installed host CLI, driven on this machine ---
      const cli = HOST_CLI[host];
      const versionRun = spawnSync(cli, ['--version'], { encoding: 'utf8', timeout: 30_000 });
      expect(versionRun.error ?? null, `${ws}:026 the installed host CLI ${cli} exists on this machine`).toBeNull();
      const versionOut = `${versionRun.stdout ?? ''}${versionRun.stderr ?? ''}`;
      expect(versionOut, `${ws}:026 the real ${cli} --version output is version-like`).toMatch(/\d+\.\d+/);

      // --- registry distinctness: the identified host is one of exactly three registered lanes ---
      const registry = listHostAdapters({ liveHostE2E: true });
      expect(Object.keys(registry).sort(), `${ws}:026 the registry names exactly the three host lanes`).toEqual([...HOST_NAMES].sort());
      expect(registry[host].supported, `${ws}:026 the registry entry for ${host} is supported`).toBe('supported');
      for (const other of HOST_NAMES.filter((n) => n !== host)) {
        expect(registry[other].name, `${ws}:026 the other lanes stay distinctly named (not conflated with ${host})`).toBe(other);
      }

      // --- the pinned per-workstream record (rows-file basis) matches the fresh drive ---
      const basis = basis026(ws);
      expect(basis.includes(`${ws}:026 dated record (recorded 2026-12-19)`), `${ws}:026 the record is dated`).toBe(true);
      expect(basis, `${ws}:026 the record names the exact host`).toContain(host);
      expect(basis, `${ws}:026 the record names the shipped detector`).toContain('detectHost');
      expect(basis, `${ws}:026 the record names the owned completion API`).toContain('eventStore-journal');
      expect(basis, `${ws}:026 the record names the fork refusal reason`).toContain('no_host_state_inheritance_api');
      expect(basis, `${ws}:026 the record names the real CLI drive`).toContain(`${cli} --version`);
      expect(basis, `${ws}:026 the record cites the family driving test by its exact title`).toContain(`p-entrypaths-023-026.test.js#[${ws}:026]`);
  };
  // literal per-row it() titles — the rows-file refs cite them byte-exact
  it('[V5-07:026] the exact installed host claude-code is identified with its current supported capabilities by real probes', () => drive026('V5-07'), 30_000);
  it('[V5-08:026] the exact installed host omp is identified with its current supported capabilities by real probes', () => drive026('V5-08'), 30_000);
  it('[V5-09:026] the exact installed host codex is identified with its current supported capabilities by real probes', () => drive026('V5-09'), 30_000);
});
