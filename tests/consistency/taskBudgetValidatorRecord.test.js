import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const VALIDATOR = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../template_project/.claude/ukit/index/task-budget-validator.mjs',
);

const OK_TASK = `# TASK-901 — record ok

## Goal

Ship a tiny green check.

## Target Files

- \`src/foo.js\` (new)

## Test Cases

| # | Loại | Tên test | Expected |
|---|------|----------|----------|
| 1 | unit | a | 1 |

## Verification Commands

\`\`\`bash
yarn vitest run tests/core/foo.test.js
\`\`\`

## Discussion

(chưa có comment)
`;

const OVER_TASK = OK_TASK.replace('- `src/foo.js` (new)', '- `a.js`\n- `b.js`\n- `c.js`\n- `d.js`');

function run(args) {
  return execFileSync(process.execPath, [VALIDATOR, ...args], { encoding: 'utf8' });
}

const TODAY = new Date().toISOString().slice(0, 10);

describe('task-budget-validator --record <task-file> (CR-08)', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tbv-record-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('appends a tool-written Validator: ok line to ## Discussion on an ok verdict', () => {
    const file = path.join(dir, 'TASK-901.md');
    fs.writeFileSync(file, OK_TASK, 'utf8');
    const out = run(['--record', file]);
    expect(out).toMatch(/VERDICT: ok/);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toMatch(new RegExp(`Validator: ok ${TODAY} \\S+`));
    // The line lives inside the Discussion section, not appended after the Acceptance block.
    const discussion = text.slice(text.indexOf('## Discussion'));
    expect(discussion).toMatch(/Validator: ok /);
  });

  it('is idempotent: a second --record on the same day does not add a duplicate line', () => {
    const file = path.join(dir, 'TASK-901.md');
    fs.writeFileSync(file, OK_TASK, 'utf8');
    run(['--record', file]);
    run(['--record', file]);
    const matches = fs.readFileSync(file, 'utf8').match(/Validator: ok /g) || [];
    expect(matches.length).toBe(1);
  });

  it('refuses to record a needs_breakdown verdict and leaves the file byte-identical', () => {
    const file = path.join(dir, 'TASK-902.md');
    fs.writeFileSync(file, OVER_TASK, 'utf8');
    const before = fs.readFileSync(file);
    const out = run(['--record', file]);
    expect(out).toMatch(/VERDICT: needs_breakdown/);
    expect(out).toMatch(/not recorded/i);
    expect(fs.readFileSync(file).equals(before)).toBe(true);
  });

  it('preserves a UTF-8 BOM and CRLF line endings', () => {
    const file = path.join(dir, 'TASK-903.md');
    const crlf = ('﻿' + OK_TASK).replace(/\n/g, '\r\n');
    fs.writeFileSync(file, crlf, 'utf8');
    run(['--record', file]);
    const buf = fs.readFileSync(file);
    expect(buf[0]).toBe(0xef);
    expect(buf[1]).toBe(0xbb);
    expect(buf[2]).toBe(0xbf);
    const text = buf.toString('utf8');
    expect(text).toMatch(/Validator: ok /);
    // Every newline is still CRLF — no bare LF introduced by the recorder.
    expect(text.replace(/\r\n/g, '')).not.toMatch(/\n/);
  });

  it('leaves no temp file behind after a successful record', () => {
    const file = path.join(dir, 'TASK-904.md');
    fs.writeFileSync(file, OK_TASK, 'utf8');
    run(['--record', file]);
    expect(fs.readdirSync(dir)).toEqual(['TASK-904.md']);
  });

  // --- Reproducer 1 (record side): a forged/legacy 2-field line is replaced, not skipped ---
  it('RED: replaces a forged 2-field `Validator: ok <date>` line with the tool-written shape', () => {
    const file = path.join(dir, 'TASK-906.md');
    const forged = OK_TASK.replace('(chưa có comment)', 'Validator: ok 2026-01-01');
    fs.writeFileSync(file, forged, 'utf8');
    const out = run(['--record', file]);
    expect(out).not.toMatch(/already recorded/);
    expect(out).toMatch(/RECORD: ok /);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toMatch(/Validator: ok 2026-01-01\s*$/m);
    expect(text).toMatch(new RegExp(`^Validator: ok ${TODAY} ukit@\\S+\\s*$`, 'm'));
    expect(text.match(/^Validator: ok /gm)?.length).toBe(1);
  });

  // --- Reproducer 3: CRLF (with/without BOM) must not gain a doubled \r or lose the blank line ---
  it('RED: CRLF Discussion record keeps a single \\r\\n per line and a blank line before the next heading', () => {
    const body = (OK_TASK.replace('(chưa có comment)', 'note') + '\n## Executor Report\n\nx\n').replace(/\n/g, '\r\n');
    for (const [label, content] of [['crlf', body], ['bom-crlf', '﻿' + body]]) {
      const file = path.join(dir, `TASK-crlf-${label}.md`);
      fs.writeFileSync(file, content, 'utf8');
      run(['--record', file]);
      const text = fs.readFileSync(file, 'utf8');
      expect(text, label).not.toMatch(/\r\r/);
      expect(text.replace(/\r\n/g, ''), label).not.toMatch(/\n|\r/);
      expect(text, label).toMatch(new RegExp(`## Discussion\\r\\n\\r\\nnote\\r\\nValidator: ok ${TODAY} ukit@\\S+\\r\\n\\r\\n## Executor Report`));
    }
  });

  it('RED: LF Discussion record keeps a blank line before the next heading', () => {
    const file = path.join(dir, 'TASK-lf.md');
    fs.writeFileSync(file, OK_TASK.replace('(chưa có comment)', 'note') + '\n## Executor Report\n\nx\n', 'utf8');
    run(['--record', file]);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toMatch(new RegExp(`note\\nValidator: ok ${TODAY} ukit@\\S+\\n\\n## Executor Report`));
  });

  it('without --record the CLI stays read-only', () => {
    const file = path.join(dir, 'TASK-905.md');
    fs.writeFileSync(file, OK_TASK, 'utf8');
    run([file]);
    expect(fs.readFileSync(file, 'utf8')).not.toMatch(/Validator: ok /);
  });
});
