import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { evaluateVerificationGuard } from '../../template_project/.claude/ukit/runtime/verification-guard-core.mjs';

const RUNTIME = fileURLToPath(new URL('../../template_project/.claude/ukit/runtime', import.meta.url));
let project;

afterEach(async () => {
  if (project) await fs.rm(project, { recursive: true, force: true });
  project = null;
});

async function findingsForUnstagedEdit(file) {
  project = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vg-'));
  const git = (...args) => execFileSync('git', args, { cwd: project, stdio: 'ignore' });
  const target = path.join(project, file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, 'a\n');
  await fs.writeFile(path.join(project, '.gitignore'), '.claude/\n.ukit/\n');
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  await fs.writeFile(target, 'b\n');
  await fs.mkdir(path.join(project, '.claude', 'ukit'), { recursive: true });
  await fs.writeFile(path.join(project, '.claude', 'ukit', 'skill-router-state.json'),
    JSON.stringify({ ts: Date.now(), routeSummary: { playbookId: 'bug-fix' } }));
  await evaluateVerificationGuard({
    payload: { session_id: 's', tool_input: { command: 'ls' } }, projectRoot: project, runtimeDir: RUNTIME,
  });
  const ledger = path.join(project, '.ukit', 'storage', 'cache', 'exec-ledger', 's.json');
  return JSON.parse(await fs.readFile(ledger, 'utf8').catch(() => '{}')).receipts ?? [];
}

describe('verification-guard: an unstaged edit is classified by its real path', () => {
  it.each(['bin/tool.js', 'components/button.ts'])('records recipe findings for %s', async (file) => {
    expect((await findingsForUnstagedEdit(file)).length).toBeGreaterThan(0);
  });
});
