import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { evaluateHandoffCursor } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { bindHandoffRun, resolveCursorApplicability } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';

// A closed (owner-abandoned) cycle must never become completion debt for the live run, and ARCHIVED must never
// be read as DONE. The predicate is not weakened: a live cursor over non-terminal rows still blocks; a cleared
// cursor (no RUN.md) or a genuinely finished index releases.
const HEAD = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n';
const row = (id, status) => `| ${id} | t | - | M | ${status} | - | - | tasks/${id}.md |\n`;
const RUN = (phase = 'done') => `Command: handoff-fullstack\nRunId: fixture-run\nGoal: x\nBase: main\nPhase: ${phase}\nCursor: c\nNext: none\nExitPredicate: all(index:all-done, git:clean)\nQuietScans: 2/2\n`;
let root;
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const commit = () => { execFileSync('git', ['add', '-A'], { cwd: root }); execFileSync('git', ['commit', '-qm', 'x'], { cwd: root }); };
const verdict = async () => (await evaluateHandoffCursor({ projectRoot: root, ownership: await resolveCursorApplicability({ projectRoot: root, sessionId: 'fixture-session' }) })).kind;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-handoff-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['config', 'user.email', 'a@b'], { cwd: root });
  execFileSync('git', ['config', 'user.name', 'n'], { cwd: root });
  write('.gitignore', '.ukit/\n');
  const identity = { sessionId: 'fixture-session', taskInstanceId: 'fixture-task', routeGeneration: 'fixture-generation', runId: 'fixture-run' };
  await bindHandoffRun({ projectRoot: root, ...identity });
  write('.ukit/storage/cache/route-state/fixture-session.json', JSON.stringify({ ...identity, handoffRunId: identity.runId }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('handoff-cursor scope', () => {
  it('live cursor over abandoned-but-"archived" rows -> BLOCK (archived is not done)', async () => {
    write('docs/AI_HANDOFF/RUN.md', RUN()); write('docs/AI_HANDOFF/INDEX.md', HEAD + row('TASK-C100-001', 'archived'));
    commit();
    expect(await verdict()).toBe('block');
  });
  it('same index, cursor cleared (RUN.md removed) -> release; records stay intact', async () => {
    write('docs/AI_HANDOFF/INDEX.md', HEAD + row('TASK-C100-001', 'archived'));
    commit();
    expect(await verdict()).toBe('none');
    expect(fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/INDEX.md'), 'utf8')).toMatch(/TASK-C100-001.*archived/);
  });
  it('current run genuinely finished (done / cancelled_superseded) + clean -> release; stable on repeat', async () => {
    write('docs/AI_HANDOFF/RUN.md', RUN()); write('docs/AI_HANDOFF/INDEX.md', HEAD + row('TASK-X-1', 'done') + row('TASK-X-2', 'cancelled_superseded') + row('TASK-X-2-R1', 'done'));
    commit();
    expect(await verdict()).toBe('none'); expect(await verdict()).toBe('none');
  });
  it('current run incomplete -> BLOCK; dirty tree when git:clean required -> BLOCK; live phase -> BLOCK', async () => {
    write('docs/AI_HANDOFF/RUN.md', RUN()); write('docs/AI_HANDOFF/INDEX.md', HEAD + row('TASK-X-1', 'done') + row('TASK-X-2', 'ready'));
    commit();
    expect(await verdict()).toBe('block');
    write('docs/AI_HANDOFF/INDEX.md', HEAD + row('TASK-X-1', 'done')); commit();
    expect(await verdict()).toBe('none');
    write('stray.txt', 'x');
    expect(await verdict()).toBe('block');
    fs.rmSync(path.join(root, 'stray.txt'));
    write('docs/AI_HANDOFF/RUN.md', RUN('P3')); commit();
    expect(await verdict()).toBe('block');
  });
});
