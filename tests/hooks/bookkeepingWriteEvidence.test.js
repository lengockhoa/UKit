// Round 4 P1: an incidental bookkeeping edit (docs/WORKLOG.md etc.) is housekeeping the project rules
// require after every task. It must never satisfy the write-evidence an implementation contract owes —
// yet a request that explicitly names that file keeps working, and a real source edit still counts.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const SID = 'bookkeeping-sess';
let tmp; let n = 0;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bookkeeping-'));
  for (const d of ['.claude/skills', '.claude/ukit/index', 'docs', 'src']) fs.mkdirSync(path.join(tmp, d), { recursive: true });
  for (const f of ['docs/WORKLOG.md', 'docs/STATUS.md', 'README.md', 'src/a.js']) fs.writeFileSync(path.join(tmp, f), 'x\n');
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const route = (prompt) => {
  execFileSync('node', [CLI, '--root', tmp, '--session-id', SID, prompt], { cwd: tmp, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, '.h'), USERPROFILE: path.join(tmp, '.h') } });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
};
const edit = (file) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name: 'Edit', tool_input: { file_path: path.join(tmp, file) }, tool_response: {}, tool_use_id: `tu-${++n}` } });
const gate = async (state) => evaluateCompletion({ state, ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp });

const IMPL = 'Fix the bug in src/a.js';

describe('bookkeeping edits are not implementation evidence', () => {
  it('a WORKLOG-only edit leaves write-evidence unmet for an implementation request (negative)', async () => {
    const s = route(IMPL);
    expect(s.routeSummary.executionContract.completionEvidence).toContain('write-evidence');
    await edit('docs/WORKLOG.md');
    const r = await gate(s);
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('write-evidence');
  });
  it('every living doc is covered: STATUS, TASKS, MEMORY', async () => {
    for (const doc of ['docs/STATUS.md', 'docs/TASKS.md', 'docs/MEMORY.md']) {
      fs.writeFileSync(path.join(tmp, doc), 'x\n');
      await edit(doc);
    }
    expect((await gate(route(IMPL))).missingEvidence).toContain('write-evidence');
  });
  it('a real source edit satisfies write-evidence, in either order relative to the WORKLOG edit', async () => {
    const s = route(IMPL);
    await edit('docs/WORKLOG.md');
    await edit('src/a.js');
    expect((await gate(s)).missingEvidence).not.toContain('write-evidence');
  });
  it('other documentation (README) still counts as a write', async () => {
    const s = route('Update the install section of README.md');
    await edit('README.md');
    expect((await gate(s)).missingEvidence ?? []).not.toContain('write-evidence');
  });
  it('a request that names the bookkeeping file keeps satisfying write-evidence with it', async () => {
    const s = route('Update docs/STATUS.md with the current release state');
    await edit('docs/STATUS.md');
    expect((await gate(s)).missingEvidence ?? []).not.toContain('write-evidence');
  });
  it('the bookkeeping edit does not cross tasks either: a new request starts with no write debt satisfied', async () => {
    route(IMPL);
    await edit('src/a.js');
    const next = route('Implement a retry helper in src/b.js');
    await edit('docs/WORKLOG.md');
    expect((await gate(next)).missingEvidence).toContain('write-evidence');
  });
});
