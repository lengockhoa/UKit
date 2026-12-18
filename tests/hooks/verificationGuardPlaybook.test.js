import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { copyModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';

// stop-coordinator is imported lazily at module top so the recipe-consult path
// (C85 TASK-014) is exercised through the real evaluator export.
// C84 TASK-008 (BL-010):
//  - case 3: each of the six listed escalation triggers (multi-screen, public
//    API, persistent data, auth, complex state, hard-to-reverse) escalates OFF
//    the small-feature fast path — and only those triggers;
//  - case 5: on a `fastPathKind: small-feature` route, a component-create with
//    no wiring edit records a `playbook-finding` receipt in the exec-ledger
//    (advisory — the guard never hard-blocks).

import { resolvePlaybookId } from '../../src/index/playbookRegistry.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GUARD_HOOK = path.join(REPO_ROOT, 'tests', 'helpers', 'hook-cli', 'verification-guard.mjs');
const RUNTIME_DIR = path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vguard-playbook-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const frontmatter = (id, lanes) => `---\nid: ${id}\nlanes: ${lanes}\n---\n`;

async function writeFile(root, relative, content = '') {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
  return target;
}

// Task §Test Cases case 3 — the six SPEC §6-step-4 triggers verbatim, one
// natural prompt each.
const ESCALATION_FIXTURE = [
  { trigger: 'multi-screen', prompt: 'build a multi-screen onboarding flow' },
  { trigger: 'public API', prompt: 'add a public api endpoint for search' },
  { trigger: 'persistent data', prompt: 'create a persistent data store for user preferences' },
  { trigger: 'auth', prompt: 'add an auth gate to the settings page' },
  { trigger: 'complex state', prompt: 'create a dashboard with complex state handling' },
  { trigger: 'hard-to-reverse', prompt: 'add a hard-to-reverse bulk delete action' },
];

describe('small-feature escalation triggers (case 3)', () => {
  it.each(ESCALATION_FIXTURE)(
    '$trigger prompt does NOT route fastPath=small-feature',
    async ({ prompt }) => {
      const builtinDir = path.join(tmpDir, 'builtin-esc');
      await writeFile(builtinDir, 'small-feature.md',
        `${frontmatter('small-feature', '[local-fix, local-build]')}sf body\n`);
      await writeFile(builtinDir, 'feature-implementation.md',
        `${frontmatter('feature-implementation', '[local-build, shared-edit, map-impact]')}impl body\n`);

      const resolution = await resolvePlaybookId({
        promptText: prompt,
        executionMode: 'local-build',
        projectRoot: path.join(tmpDir, 'proj'),
        homeDir: path.join(tmpDir, 'home'),
        builtinDir,
      });

      expect(resolution.fastPath).not.toBe('small-feature');
      expect(resolution.playbookId).not.toBe('small-feature');
      expect(resolution.workGroup).toBe('feature-implementation');
      expect(resolution.playbookId).toBe('feature-implementation');
    },
  );

  it('non-trigger create-prompt stays on the fast path (control row)', async () => {
    const builtinDir = path.join(tmpDir, 'builtin-ctl');
    await writeFile(builtinDir, 'small-feature.md',
      `${frontmatter('small-feature', '[local-fix, local-build]')}sf body\n`);
    const resolution = await resolvePlaybookId({
      promptText: 'create a search-list component',
      executionMode: 'local-fix',
      projectRoot: path.join(tmpDir, 'proj'),
      homeDir: path.join(tmpDir, 'home'),
      builtinDir,
    });
    expect(resolution.playbookId).toBe('small-feature');
    expect(resolution.fastPath).toBe('small-feature');
    expect(resolution.path).toBe('direct');
  });
});

describe('verification-guard playbook-finding receipts (case 5)', () => {
  async function stageGuardProject(root) {
    await fs.mkdir(path.join(root, '.claude', 'ukit', 'runtime'), { recursive: true });
    for (const file of ['execution-ledger.mjs', 'async-lock.mjs', 'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs']) {
      copyModuleClosureSync(
        path.join(RUNTIME_DIR, file),
        path.join(root, '.claude', 'ukit', 'runtime', file),
      );
    }
    const execLedgerDir = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');
    await fs.mkdir(execLedgerDir, { recursive: true });
    return execLedgerDir;
  }

  async function writeSmallFeatureState(root) {
    await writeFile(root, path.join('.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({
      fingerprint: 'sf-route-1',
      ts: Date.now(),
      routeSummary: {
        playbookId: 'small-feature',
        workGroup: 'small-feature',
        path: 'direct',
        fastPathKind: 'small-feature',
      },
    }, null, 2));
  }

  function runGuard(root, extraEnv = {}) {
    return spawnSync(process.execPath, [GUARD_HOOK], {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_STAGE_MS: '15000', ...extraEnv },
      input: JSON.stringify({ tool_input: { command: 'git status' } }),
      encoding: 'utf8',
    });
  }

  function seedGitRepo(root) {
    execFileSync('git', ['init'], { cwd: root, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: root, stdio: 'ignore' });
    execFileSync('git', ['commit', '--allow-empty', '-m', 'init'], { cwd: root, stdio: 'ignore' });
  }

  it('component-create without a wiring edit records wired-into-usage + surface-check findings', async () => {
    const execLedgerDir = await stageGuardProject(tmpDir);
    await writeSmallFeatureState(tmpDir);
    seedGitRepo(tmpDir);
    await writeFile(tmpDir, 'src/components/SearchList.jsx', 'export function SearchList() {}\n');
    await fs.writeFile(path.join(execLedgerDir, 'default.json'), JSON.stringify({
      sessionKey: 'default',
      writeAttempted: true,
      verificationAttempted: false,
    }));

    const result = runGuard(tmpDir);
    expect(result.status).toBe(0);

    const ledger = JSON.parse(await fs.readFile(path.join(execLedgerDir, 'default.json'), 'utf8'));
    expect(ledger.playbookFindings?.['wired-into-usage']?.status).toBe('missing');
    expect(ledger.playbookFindings?.['surface-check']?.status).toBe('missing');
    const findings = (ledger.receipts ?? []).filter((r) => r.kind === 'playbook-finding');
    expect(findings.map((r) => r.class)).toEqual(
      expect.arrayContaining(['wired-into-usage', 'surface-check']),
    );
  });

  it('a wired component records satisfied receipts — no finding noise', async () => {
    const execLedgerDir = await stageGuardProject(tmpDir);
    await writeSmallFeatureState(tmpDir);
    seedGitRepo(tmpDir);
    // A modified tracked file beside the new component = wiring evidence.
    await writeFile(tmpDir, 'src/App.jsx', 'import { SearchList } from "./components/SearchList.jsx";\n');
    execFileSync('git', ['add', 'src/App.jsx'], { cwd: tmpDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'base'], { cwd: tmpDir, stdio: 'ignore' });
    await writeFile(tmpDir, 'src/components/SearchList.jsx', 'export function SearchList() {}\n');
    await fs.appendFile(path.join(tmpDir, 'src/App.jsx'), '// wired\n', 'utf8');
    await fs.writeFile(path.join(execLedgerDir, 'default.json'), JSON.stringify({
      sessionKey: 'default',
      writeAttempted: true,
      verificationAttempted: true,
    }));

    const result = runGuard(tmpDir);
    expect(result.status).toBe(0);

    const ledger = JSON.parse(await fs.readFile(path.join(execLedgerDir, 'default.json'), 'utf8'));
    expect(ledger.playbookFindings?.['wired-into-usage']?.status).toBe('satisfied');
    expect(ledger.playbookFindings?.['surface-check']?.status).toBe('satisfied');
  });

  it('a non-small-feature route never writes findings (false-block = 0)', async () => {
    const execLedgerDir = await stageGuardProject(tmpDir);
    await writeFile(tmpDir, path.join('.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({
      fingerprint: 'bf-route-1',
      ts: Date.now(),
      routeSummary: { playbookId: 'bug-fix', workGroup: 'bug-fix', path: 'direct', fastPathKind: 'bug-fix' },
    }, null, 2));
    seedGitRepo(tmpDir);
    await writeFile(tmpDir, 'src/utils/lonely.js', 'export function lonely() {}\n');
    await fs.writeFile(path.join(execLedgerDir, 'default.json'), JSON.stringify({
      sessionKey: 'default',
      writeAttempted: true,
      verificationAttempted: false,
    }));

    const result = runGuard(tmpDir);
    expect(result.status).toBe(0);

    const ledger = JSON.parse(await fs.readFile(path.join(execLedgerDir, 'default.json'), 'utf8'));
    expect(ledger.playbookFindings ?? {}).toEqual({});
    expect(
      (ledger.receipts ?? []).filter((r) => r.kind === 'playbook-finding'),
    ).toEqual([]);
  });

  // W2-D06 — the git read inside the small-feature observer must not park the
  // event loop inside the deadline-armed block. A fake `git` that ignores
  // SIGTERM proves the deadline timer preempts instead of waiting on the
  // child's own timeout ladder.
  it('deadline preempts a wedged `git status` — no sync IO inside the armed block', async () => {
    const execLedgerDir = await stageGuardProject(tmpDir);
    await writeSmallFeatureState(tmpDir);
    seedGitRepo(tmpDir);
    await fs.writeFile(path.join(execLedgerDir, 'default.json'), JSON.stringify({
      sessionKey: 'default',
      writeAttempted: true,
      verificationAttempted: false,
    }));
    // Fake git shadows PATH only for the hook invocation (the repo above was
    // seeded with the real git). Ignoring SIGTERM defeats the child's own
    // timeout, so only the armed deadline can end the run.
    const fakeBin = path.join(tmpDir, 'fakebin');
    await fs.mkdir(fakeBin);
    await fs.writeFile(
      path.join(fakeBin, 'git'),
      '#!/bin/bash\ntrap "" TERM\nsleep 10\n',
      { mode: 0o755 },
    );

    const started = Date.now();
    const result = runGuard(tmpDir, {
      PATH: `${fakeBin}:${process.env.PATH}`,
      UKIT_HOOK_DEADLINE_MS: '800',
    });
    const elapsed = Date.now() - started;

    expect(result.status).toBe(0);
    expect(elapsed).toBeLessThan(5_000);
    expect(result.stdout).toContain('exceeded its');
  }, 15_000);
});

// ─── C85 TASK-014 (BL-014): verification-map recipe consumption ────────────
// case 2 (falsifying bar): a deliberately unverified UI change on a small-
// feature route is BLOCKED at the stop gate, naming the missing render/IO
// receipt; case 3: a docs-only change is NOT blocked for missing tests (the
// docs recipe requires none); case 5: an unclassifiable diff resolves no
// recipe and every consumer keeps pre-map behavior. The gate path runs the
// real `evaluateCompletionPolicy` (in-process stop-coordinator → the spawned
// execution-ledger verdict child), the guard path asserts the
// advisory `recipe-evidence` findings.

// The ledger's request identity is the prompt hash — seeded receipts survive
// recordLedgerEvent's carriedEvidence merge only when promptKey matches.
const RECIPE_PROMPT_TEXT = 'create the settings panel';
const RECIPE_PROMPT_KEY = `prompt-${crypto.createHash('sha256').update(RECIPE_PROMPT_TEXT).digest('hex').slice(0, 20)}`;

const RECIPE_STATE = {
  session_id: 'default',
  requestKey: 'req-recipe-1',
  fingerprint: 'recipe-route-1',
  ts: Date.now(),
  routingContext: { lastExplicitUserPromptText: RECIPE_PROMPT_TEXT },
  routeSummary: {
    executionMode: 'local-build',
    playbookId: 'small-feature',
    fastPathKind: 'small-feature',
    executionContract: {
      completionEvidence: ['write-evidence', 'verification-evidence'],
    },
  },
};

const RUNTIME_FILES = [
  'execution-ledger.mjs',
  'async-lock.mjs',
  'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs',
  'observability-emit.mjs',
  'sensitive-value-scanner.mjs',
];

async function stageRecipeProject(root) {
  await fs.mkdir(path.join(root, '.claude', 'ukit', 'runtime'), { recursive: true });
  for (const file of RUNTIME_FILES) {
    copyModuleClosureSync(
      path.join(RUNTIME_DIR, file),
      path.join(root, '.claude', 'ukit', 'runtime', file),
    );
  }
  const execLedgerDir = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');
  await fs.mkdir(execLedgerDir, { recursive: true });
  // Project-tier verification map (precedence tier 1 of the reader contract).
  const map = {
    version: 1,
    playbooks: {
      'small-feature': {
        launch: 'l', doctor: 'd', drive: 'dr', expected: 'e',
        evidence: ['render-observation or IO-case receipt'], cleanup: 'c',
      },
    },
    artifactClasses: {
      ui: {
        check: 'render via test:ui',
        harness: { packageScript: 'test:ui' },
        fallback: 'receipt class `render-observation`',
        evidenceRequired: ['render-observation|io-case'],
      },
      docs: { check: 'skim', fallback: 'receipt class `doc-render`', evidenceRequired: [] },
    },
  };
  await writeFile(root, path.join('.ukit', 'playbooks', 'verification-map.json'), JSON.stringify(map));
  return execLedgerDir;
}

async function writeRecipeState(root, overrides = {}) {
  const state = {
    ...RECIPE_STATE,
    routeSummary: { ...RECIPE_STATE.routeSummary, ...(overrides.routeSummary ?? {}) },
  };
  await writeFile(root, path.join('.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(state));
  return state;
}

function seedStagedGitRepo(root) {
  execFileSync('git', ['init'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: root, stdio: 'ignore' });
  // Staged runtime/state/map fixtures are committed so the recipe classifier
  // sees ONLY the artifact diff the test seeds afterwards.
  execFileSync('git', ['add', '-A'], { cwd: root, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'base'], { cwd: root, stdio: 'ignore' });
}

describe('verification-guard recipe-evidence findings (cases 2 + 5 guard side)', () => {
  function runGuard(root) {
    return spawnSync(process.execPath, [GUARD_HOOK], {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_STAGE_MS: '15000' },
      input: JSON.stringify({ tool_input: { command: 'git status' } }),
      encoding: 'utf8',
    });
  }

  it('UI diff without receipts records a recipe-evidence finding naming the required class', async () => {
    const execLedgerDir = await stageRecipeProject(tmpDir);
    await writeRecipeState(tmpDir);
    seedStagedGitRepo(tmpDir);
    await writeFile(tmpDir, 'src/components/SettingsPanel.jsx', 'export function SettingsPanel() {}\n');
    await fs.writeFile(path.join(execLedgerDir, 'default.json'), JSON.stringify({
      sessionKey: 'default', promptKey: RECIPE_PROMPT_KEY,
      writeAttempted: true, verificationAttempted: false,
    }));

    const result = runGuard(tmpDir);
    expect(result.status).toBe(0);

    const ledger = JSON.parse(await fs.readFile(path.join(execLedgerDir, 'default.json'), 'utf8'));
    const finding = ledger.playbookFindings?.['render-observation|io-case'];
    expect(finding?.status).toBe('missing');
    const receipts = (ledger.receipts ?? []).filter((r) => r.kind === 'playbook-finding');
    expect(receipts.map((r) => r.class)).toContain('render-observation|io-case');
  });

  it('an attested render receipt banks the class satisfied — advisory, never a fabrication', async () => {
    const execLedgerDir = await stageRecipeProject(tmpDir);
    await writeRecipeState(tmpDir);
    seedStagedGitRepo(tmpDir);
    await writeFile(tmpDir, 'src/components/SettingsPanel.jsx', 'export function SettingsPanel() {}\n');
    await fs.writeFile(path.join(execLedgerDir, 'default.json'), JSON.stringify({
      sessionKey: 'default',
      promptKey: RECIPE_PROMPT_KEY,
      writeAttempted: true,
      verificationAttempted: true,
      receipts: [{
        ts: 1, kind: 'verification', success: true,
        command: 'node scripts/render-panel.mjs',
        evidence: { class: 'render-observation', surface: 'node scripts/render-panel.mjs' },
      }],
    }));

    const result = runGuard(tmpDir);
    expect(result.status).toBe(0);

    const ledger = JSON.parse(await fs.readFile(path.join(execLedgerDir, 'default.json'), 'utf8'));
    expect(ledger.playbookFindings?.['render-observation|io-case']?.status).toBe('satisfied');
  });

  it('case 5: unclassifiable diff writes zero recipe findings', async () => {
    const execLedgerDir = await stageRecipeProject(tmpDir);
    await writeRecipeState(tmpDir);
    seedStagedGitRepo(tmpDir);
    await writeFile(tmpDir, 'src/index/plain.js', 'export const x = 1;\n');
    await fs.writeFile(path.join(execLedgerDir, 'default.json'), JSON.stringify({
      sessionKey: 'default', promptKey: RECIPE_PROMPT_KEY, writeAttempted: true,
    }));

    const result = runGuard(tmpDir);
    expect(result.status).toBe(0);

    const ledger = JSON.parse(await fs.readFile(path.join(execLedgerDir, 'default.json'), 'utf8'));
    const recipeFindings = (ledger.receipts ?? [])
      .filter((r) => r.kind === 'playbook-finding' && String(r.class || '').includes('observation'));
    expect(recipeFindings).toEqual([]);
  });
});
