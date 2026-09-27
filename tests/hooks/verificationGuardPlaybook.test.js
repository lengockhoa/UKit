import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// C84 TASK-008 (BL-010):
//  - case 3: each of the six listed escalation triggers (multi-screen, public
//    API, persistent data, auth, complex state, hard-to-reverse) escalates OFF
//    the small-feature fast path — and only those triggers;
//  - case 5: on a `fastPathKind: small-feature` route, a component-create with
//    no wiring edit records a `playbook-finding` receipt in the exec-ledger
//    (advisory — the guard never hard-blocks).

import { resolvePlaybookId } from '../../src/index/playbookRegistry.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GUARD_HOOK = path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'verification-guard.sh');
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
      await writeFile(builtinDir, 'issue-implementation.md',
        `${frontmatter('issue-implementation', '[local-build, shared-edit, map-impact]')}impl body\n`);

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
    for (const file of ['execution-ledger.mjs', 'async-lock.mjs', 'token-utils.mjs']) {
      await fs.copyFile(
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

  function runGuard(root) {
    return spawnSync(GUARD_HOOK, [], {
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '15000' },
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
    await writeFile(tmpDir, 'src/components/Lonely.jsx', 'export function Lonely() {}\n');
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
});
