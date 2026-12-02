import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RT = '../../template_project/.claude/ukit/runtime';
const sc = await import(`${RT}/stop-coordinator.mjs`);

const HEAD = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n';
const dirs = [];
function tmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r8sc-')); dirs.push(d); return d; }
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
function write(root, rel, text) { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
const owned = { status: 'OWNED' };

describe('evaluateHandoffCursor: Phase done with only outer-pipe-less task rows', () => {
  it('does not release as header-only INDEX (default predicate must fail on the unsupported row)', async () => {
    const root = tmp();
    write(root, 'docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\n');
    write(root, 'docs/AI_HANDOFF/INDEX.md', HEAD + 'TASK-001 | t | - | M | ready | - | - | x |\n');
    const r = await sc.evaluateHandoffCursor({ projectRoot: root, ownership: owned });
    expect(r.kind).toBe('block');
    expect(r.reason).toMatch(/unsupported task row/i);
  });
});

describe('evaluateHandoffCursor: Phase done with unreadable INDEX', () => {
  it('fails closed when INDEX.md exists but cannot be read', async () => {
    const root = tmp();
    write(root, 'docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\n');
    fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF/INDEX.md'), { recursive: true });
    const r = await sc.evaluateHandoffCursor({ projectRoot: root, ownership: owned });
    expect(r.kind).toBe('block');
  });
});
