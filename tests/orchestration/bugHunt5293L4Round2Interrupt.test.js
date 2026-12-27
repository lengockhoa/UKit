import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectUserInterruption } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

const dirs = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function transcript(content) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-interrupt-'));
  dirs.push(d);
  const file = path.join(d, 't.jsonl');
  fs.writeFileSync(file, `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
  return file;
}

describe('owner pause/cancel typed as decomposed Vietnamese', () => {
  it.each([
    ['tạm dừng lại đã', 'pause'],
    ['dừng lại', 'pause'],
    ['hủy đi', 'cancel'],
  ])('%s', async (text, kind) => {
    expect(await detectUserInterruption(transcript(text.normalize('NFD')))).toEqual({ kind });
  });
});
