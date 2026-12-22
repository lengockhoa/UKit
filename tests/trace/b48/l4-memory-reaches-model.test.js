// V5-17: an approved project rule reaches the model through the lanes the hosts call, not only through the CLI.
// Real bin/ukit, a project it installed, and that project's own hook copies; isolated HOME and CODEX_HOME.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { envFor, hook, mkProject, mkWorld, prompt, sh, ukit } from '../../../scripts/e2e/lib/update-world.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const RULE = 'The shop release train leaves on Tuesday at nine'; const ASK = 'when does the shop release train leave';
let base; let w; let p; let id; const o = {};
const count = (text, part) => String(text).split(part).length - 1;
const route = (q, extra = {}) => sh('node', ['.claude/ukit/index/route-task.mjs', q], { cwd: p, env: envFor(w, extra) }).out;
const compact = (s) => { hook(w, p, 'PreCompact', '', { session_id: s, trigger: 'auto' }); return hook(w, p, 'SessionStart', '', { session_id: s, source: 'compact' }).map((x) => x.out).join('\n'); };
const approve = (text) => { ukit(w, p, ['memory', 'propose', text]); const pc = ukit(w, p, ['memory', 'list', '--pending']).out.match(/^(\S+) \[/m)[1]; ukit(w, p, ['memory', 'approve', pc]); return JSON.parse(fs.readFileSync(path.join(p, '.ukit/storage/memory/v2/records.json'), 'utf8')).records.find((r) => r.text === text).id; };

beforeAll(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-reach-'))); w = mkWorld(base, 'w'); fs.mkdirSync(path.join(w.home, 'Documents'), { recursive: true });
  fs.mkdirSync(path.join(w.prefix, 'bin'), { recursive: true }); fs.writeFileSync(path.join(w.prefix, 'bin/ukit'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(REPO, 'bin/ukit')}" "$@"\n`, { mode: 0o755 });
  p = mkProject(w, 'shop'); if (ukit(w, p, ['install']).exit !== 0) throw new Error('install failed'); prompt(w, p, 's1', ASK); id = approve(RULE); // approved after the prompt: only the compaction itself can find it
  o.compact = compact('s1'); o.route = route(ASK); o.other = route('rename the css colour token');
  // the project summary says the same sentence: it is shown once, not twice
  const f = path.join(p, '.ukit/storage/memory/projects/shop.json'); const saved = fs.readFileSync(f, 'utf8'); o.summary = JSON.parse(saved);
  fs.writeFileSync(f, JSON.stringify({ ...o.summary, activeRules: [RULE] })); o.twin = route(ASK); fs.writeFileSync(f, saved);
  ukit(w, p, ['memory', 'forget', id]); o.forgotten = route(ASK); o.forgottenCompact = compact('s1');
}, 240000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }));

describe('V5-17 an approved rule on the way to the model', () => {
  it('V5-17:109 the installed task route carries the approved rule of a project that also has a summary file', () => {
    expect(o.summary.conventions).toEqual([RULE]); expect(o.route.match(/^previous-context: .*/m)?.[0]).toContain(RULE); expect(o.other).not.toContain(RULE);
  });
  it('V5-17:109 the context rebuilt after a compaction finds a rule approved after the last prompt', () => { expect(o.compact).toMatch(new RegExp(`Previous context: [^\\n]*${RULE}`)); });
  it('V5-17:109 a rule the project summary already says is shown once', () => { expect(count(o.twin.match(/^previous-context: .*/m)?.[0], 'release train leaves')).toBe(1); });
  it('V5-17:109 a forgotten rule leaves both lanes although the summary file still lists it', () => { expect(o.forgotten).not.toContain('release train leaves'); expect(o.forgottenCompact).not.toContain('Tuesday at nine'); });
});
