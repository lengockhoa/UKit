// V5-01: master file reference for /ukit:sol-review (--master|@path, root-confined) + approximate spans for reworded requirements.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { approxSpan } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { parseMasterRef, readMasterFile } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

afterEach(cleanRoots);
const gate = await import(pathToFileURL(path.resolve('template_project/.claude/hooks/sol-review-gate.mjs')).href);
const expand = (root, args) => gate.runHook({ projectRoot: root, env: { CLAUDE_PROJECT_DIR: root }, payload: { hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: args, session_id: 'sx1' } });

describe('parseMasterRef', () => {
  it.each([
    ['--master docs/m.md finish it', 'docs/m.md', 'finish it'],
    ['--master=docs/m.md', 'docs/m.md', ''],
    ['do this @docs/m.md now', 'docs/m.md', 'do this now'],
    ['--master "my dir/m.md"', 'my dir/m.md', ''],
  ])('%s', (a, ref, rest) => { expect(parseMasterRef(a)).toEqual({ ref, rest }); });
  it('plain goal has no master ref', () => { expect(parseMasterRef('fix the login bug')).toBeNull(); });
});

describe('readMasterFile', () => {
  it('reads a file inside the root and refuses outside / traversal / symlink escape / directory', async () => {
    const c = await setup();
    fs.writeFileSync(path.join(c.projectRoot, 'm.md'), '  Add export button.  ');
    expect(readMasterFile(c.projectRoot, 'm.md')).toMatchObject({ ok: true, text: 'Add export button.', rel: 'm.md' });
    const outside = path.join(path.dirname(c.projectRoot), `outside-${path.basename(c.projectRoot)}.md`);
    fs.writeFileSync(outside, 'secret');
    try {
      expect(readMasterFile(c.projectRoot, outside)).toEqual({ ok: false, reason: 'outside-project-root' });
      expect(readMasterFile(c.projectRoot, `../${path.basename(outside)}`).reason).toBe('outside-project-root');
      fs.symlinkSync(outside, path.join(c.projectRoot, 'link.md'));
      expect(readMasterFile(c.projectRoot, 'link.md').reason).toBe('outside-project-root');
    } finally { fs.rmSync(outside, { force: true }); }
    fs.mkdirSync(path.join(c.projectRoot, 'd'));
    expect(readMasterFile(c.projectRoot, 'd').reason).toBe('not-a-file');
    expect(readMasterFile(c.projectRoot, 'missing.md').ok).toBe(false);
  });
});

describe('sol-review expansion hook with a master ref', () => {
  it('blocks (exit 2) a master path outside the project root before any state write', async () => {
    const c = await setup();
    const r = await expand(c.projectRoot, '--master /etc/hosts');
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/outside-project-root/);
  });
});

describe('approxSpan', () => {
  const text = 'Background about things. The report page should get a button for exporting CSV files. Other notes here.';
  it('locates a reworded requirement by token overlap and marks it approx', () => {
    const sp = approxSpan(text, 'Add CSV export button to report page');
    expect(sp?.kind).toBe('approx');
    expect(text.slice(sp.start, sp.end)).toContain('exporting CSV');
  });
  it('returns nothing below the threshold', () => { expect(approxSpan(text, 'Migrate the payment database schema nightly')).toBeUndefined(); });
});
