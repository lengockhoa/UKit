import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/block-dangerous.mjs';

// Placeholders keep the literal commands out of the files: @ = the delete tool, % = git, ^ = pipe.
const decode = (s) => s.replaceAll('@', 'r' + 'm').replaceAll('%', 'g' + 'it ').replaceAll('^', '|');
const GROUPS = JSON.parse(fs.readFileSync(new URL('./fixtures/bugHunt5293L3Followup.json', import.meta.url), 'utf8'));

describe('block-dangerous: follow-up of the 5.2.93 bug hunt', () => {
  let project;
  beforeAll(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-fu-'));
    for (const dir of ['dist', 'build', 'node_modules', 'src']) fs.mkdirSync(path.join(project, dir));
  });
  afterAll(() => fs.rmSync(project, { recursive: true, force: true }));

  const verdict = async (command, deadlineMs = 10_000) => (await runHook({
    payload: { tool_input: { command: decode(command) } }, projectRoot: project, env: {}, deadlineMs,
  })).stdout;

  describe.each(Object.entries(GROUPS))('%s', (_name, { block, allow }) => {
    it('blocks what runs', async () => {
      const missed = [];
      for (const command of block) if (!(await verdict(command))) missed.push(command);
      expect(missed).toEqual([]);
    });
    it('allows the rest', async () => {
      const refused = [];
      for (const command of allow) if (await verdict(command)) refused.push(command);
      expect(refused).toEqual([]);
    });
  });

  // Each took 1.3 to 5.5 s; a scan that outlives the deadline protects nobody.
  it.each(['(', 'dd ', '%restore ', 'xargs ', '\n', '(@ ', 'for d in dist; do @ -rf "$d"; done; ', "<<'X' "])('judges 100 KB of %j quickly', async (unit) => {
    const command = `echo ${unit.repeat(Math.ceil(100_000 / unit.length))}\nx`;
    // The fastest of three: a busy shared machine slows one run, a slow scan slows all of them.
    let fastest = Infinity;
    for (let i = 0; i < 3 && fastest >= 1000; i += 1) {
      const started = Date.now();
      await verdict(command);
      fastest = Math.min(fastest, Date.now() - started);
    }
    expect(fastest).toBeLessThan(1000);
  });

  it('refuses when the scan itself outlived the deadline', async () => {
    // The old race let about one late call in three through, so one call proves nothing.
    const command = `echo ${'a'.repeat(400_000)}`;
    let passed = 0;
    for (let i = 0; i < 20; i += 1) if (!(await verdict(command, 1))) passed += 1;
    expect(passed).toBe(0);
  });
});
