import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const IDX = path.resolve('template_project/.claude/ukit/index');
const { scanTranscriptTail } = await import(path.join(RT, 'transcript-tail.mjs'));
const { compressLine } = await import(path.join(RT, 'token-utils.mjs'));
const { parseTaskFile } = await import(path.join(RT, 'task-watchdog.mjs'));

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r1-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

describe('transcript-tail: a window that starts exactly on a line boundary keeps its first record', () => {
  it('maxBytes == length of the last two lines returns both', async () => {
    const f = path.join(tmp(), 't.jsonl');
    fs.writeFileSync(f, '{"a":1}\n{"a":2}\n{"a":3}\n');
    const r = await scanTranscriptTail(f, { maxBytes: 16 });
    expect(r.entries).toEqual([{ a: 2 }, { a: 3 }]);
  });
  it('a window starting mid-line still drops the partial first line', async () => {
    const f = path.join(tmp(), 't.jsonl');
    fs.writeFileSync(f, '{"a":1}\n{"a":2}\n{"a":3}\n');
    const r = await scanTranscriptTail(f, { maxBytes: 18 });
    expect(r.entries).toEqual([{ a: 2 }, { a: 3 }]);
  });
});

describe('compressLine does not corrupt digit-adjacent separators', () => {
  it('keeps times and thousands separators intact', () => {
    expect(compressLine('Deploy at 12:30 and budget 1,000 tokens')).toBe('Deploy at 12:30 and budget 1,000 tokens');
  });
  it('still normalizes spaced punctuation', () => {
    expect(compressLine('note : one , two')).toBe('note: one, two');
  });
});

describe('task-watchdog parseTaskFile picks the chronologically newest progress entry', () => {
  it('compares instants, not strings, across timezone offsets', () => {
    const md = '# TASK-001 x\n- Status: in_progress\n## Progress\n- 2026-01-01T10:00+07:00 · milestone: a\n- 2026-01-01T08:00Z · milestone: b\n';
    // 10:00+07:00 = 03:00Z, so 08:00Z is newer
    expect(parseTaskFile(md).lastProgressIso).toBe('2026-01-01T08:00Z');
  });
});

describe('test-batches never reports PASS for an empty inventory', () => {
  it('run -- <nonexistent file> is INCOMPLETE (exit 2), not a false green', () => {
    const r = spawnSync(process.execPath, [path.join(IDX, 'test-batches.mjs'), 'run', '--json', '--root', path.resolve('.'), '--', 'tests/hooks/__no_such_file__.test.js'], { encoding: 'utf8', cwd: path.resolve('.') });
    const out = r.stdout ? JSON.parse(r.stdout) : {};
    expect(out.inventory?.files).toBe(0);
    expect(out.verdict).not.toBe('PASS');
    expect(r.status).not.toBe(0);
  });
});
