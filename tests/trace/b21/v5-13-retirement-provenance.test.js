// b21 lane 6 — V5-13 managed retirement: the updater's retired-Stop-hook pass keeps custom settings and ownership
// protections, and reports each removal with its reason and the superseding owner. Real src/core code, temp dirs only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatStopRetirementReport, retireLegacyStopHooks, stripRetiredStopHooks } from '../../../src/core/retireLegacyStopHooks.js';

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b21l6-ret-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const project = (settings) => {
  const d = path.join(base, `p${n++}`);
  fs.mkdirSync(path.join(d, '.claude'), { recursive: true });
  if (settings !== undefined) fs.writeFileSync(path.join(d, '.claude', 'settings.local.json'), typeof settings === 'string' ? settings : JSON.stringify(settings, null, 2));
  return d;
};
const WATCHDOG = 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/task-watchdog.sh"';
const USER_STOP = 'node ./scripts/my-own-stop-notifier.js';
const GATE = 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/completion-gate.sh"';

describe('V5-13 updater retirement keeps custom settings and ownership protections', () => {
  it('[V5-13:120] only the retired UKit Stop registration is removed: a user hook in the same group, the current completion gate, the live PostToolUse watchdog and unrelated custom keys are kept', async () => {
    const d = project({
      permissions: { allow: ['Bash(yarn test:*)'] },
      env: { MY_FLAG: '1' },
      hooks: {
        Stop: [{ matcher: '', hooks: [{ type: 'command', command: WATCHDOG }, { type: 'command', command: USER_STOP }] }, { hooks: [{ type: 'command', command: GATE }] }],
        SubagentStop: [{ hooks: [{ type: 'command', command: WATCHDOG }] }],
        PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: WATCHDOG }] }],
      },
    });
    const r = await retireLegacyStopHooks({ projectRoot: d, includeGlobal: false });
    expect(r.removals.map((x) => [x.event, x.command])).toEqual([['Stop', WATCHDOG], ['SubagentStop', WATCHDOG]]);
    const after = JSON.parse(fs.readFileSync(path.join(d, '.claude', 'settings.local.json'), 'utf8'));
    expect(after.permissions).toEqual({ allow: ['Bash(yarn test:*)'] });
    expect(after.env).toEqual({ MY_FLAG: '1' });
    expect(after.hooks.Stop).toEqual([{ matcher: '', hooks: [{ type: 'command', command: USER_STOP }] }, { hooks: [{ type: 'command', command: GATE }] }]);
    expect(after.hooks.SubagentStop).toBeUndefined();
    expect(after.hooks.PostToolUse).toEqual([{ matcher: 'Bash', hooks: [{ type: 'command', command: WATCHDOG }] }]);
    // a restore copy of the owner's original bytes is kept; a second run changes nothing
    expect(JSON.parse(fs.readFileSync(path.join(d, '.claude', 'settings.local.json.ukit-v4-backup'), 'utf8')).hooks.SubagentStop).toHaveLength(1);
    const before2 = fs.readFileSync(path.join(d, '.claude', 'settings.local.json'), 'utf8');
    expect(await retireLegacyStopHooks({ projectRoot: d, includeGlobal: false })).toEqual({ removals: [], files: [] });
    expect(fs.readFileSync(path.join(d, '.claude', 'settings.local.json'), 'utf8')).toBe(before2);
  });

  it('[V5-13:120] a same-named script outside .claude/hooks, a malformed settings file and a symlinked settings file are each protected (kept, never rewritten, link preserved)', async () => {
    const lookalike = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'bash ./tools/task-watchdog.sh' }] }] } };
    expect(stripRetiredStopHooks(structuredClone(lookalike))).toEqual([]);
    const bad = project('{ "hooks": { "Stop": [ task-watchdog.sh');
    expect(await retireLegacyStopHooks({ projectRoot: bad, includeGlobal: false })).toEqual({ removals: [], files: [] });
    expect(fs.readFileSync(path.join(bad, '.claude', 'settings.local.json'), 'utf8')).toBe('{ "hooks": { "Stop": [ task-watchdog.sh');
    expect(fs.existsSync(path.join(bad, '.claude', 'settings.local.json.ukit-v4-backup'))).toBe(false);
    // the owner keeps settings.local.json as a symlink to a shared file: the target is edited, the link survives
    const linked = project();
    const shared = path.join(base, `shared-${n}.json`);
    fs.writeFileSync(shared, '﻿{\r\n  "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "bash .claude/hooks/task-watchdog.sh" } ] } ] }\r\n}\r\n');
    fs.symlinkSync(shared, path.join(linked, '.claude', 'settings.local.json'));
    const r = await retireLegacyStopHooks({ projectRoot: linked, includeGlobal: false });
    expect(r.removals).toHaveLength(1);
    expect(fs.lstatSync(path.join(linked, '.claude', 'settings.local.json')).isSymbolicLink()).toBe(true);
    const out = fs.readFileSync(shared, 'utf8');
    expect(out.startsWith('﻿')).toBe(true);
    expect(out).toContain('\r\n');
    expect(JSON.parse(out.slice(1))).toEqual({ hooks: {} });
  });

  it('[V5-13:107] each removal is reported with its specific reason, the superseding owner, the scope it was removed from and the backup location', async () => {
    const d = project({ hooks: { Stop: [{ hooks: [{ type: 'command', command: WATCHDOG }] }], TaskCompleted: [{ hooks: [{ type: 'command', command: WATCHDOG }] }] } });
    const r = await retireLegacyStopHooks({ projectRoot: d, includeGlobal: false });
    const file = path.join(d, '.claude', 'settings.local.json');
    expect(formatStopRetirementReport(r)).toEqual([
      'Removed 2 retired UKit Stop hook registration(s) (duplicate task-watchdog Stop entries; completion-gate.sh keeps the single Stop gate).',
      `  - Stop in ${file}`,
      `  - TaskCompleted in ${file}`,
      `Backup: ${file}.ukit-v4-backup`,
    ]);
    // nothing removed -> nothing reported (no invented removals)
    expect(formatStopRetirementReport({ removals: [], files: [] })).toEqual([]);
  });
});
