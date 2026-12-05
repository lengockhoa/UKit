// UKit v4 Stop retirement migration: v3 project layouts (real shipped settings.json from v3.0.12,
// v3.5.3, v3.10.4 tags) upgrade to the same managed hooks as a fresh install; user and third-party
// hooks survive; settings.local.json / user-global settings lose only retired UKit Stop entries.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { mergeSettingsJson } from '../../src/core/diffPlan.js';
import { retireLegacyStopHooks, isRetiredUkitStopHook } from '../../src/core/retireLegacyStopHooks.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TEMPLATE = fs.readFileSync(path.join(ROOT, 'template_project/.claude/settings.json'), 'utf8');
const FIXTURES = path.join(ROOT, 'tests/fixtures/v3-settings');
const LAYOUTS = ['v3.0.12', 'v3.5.3', 'v3.10.4'];
const read = (v) => fs.readFileSync(path.join(FIXTURES, `settings-${v}.json`), 'utf8');
const STOP_EVENTS = ['Stop', 'SubagentStop', 'TaskCompleted', 'TeammateIdle'];
const allCommands = (settings) => Object.values(settings.hooks || {}).flat().flatMap((g) => (g.hooks || []).map((h) => h.command));

const USER_STOP = { hooks: [{ type: 'command', command: 'afplay /System/Library/Sounds/Glass.aiff' }] };
const THIRD_PARTY_PRE = { matcher: 'Bash', hooks: [{ type: 'command', command: 'node "$HOME/.vendor/guard.js"' }] };

describe('settings.json template merge retires UKit Stop', () => {
  it.each(LAYOUTS)('%s layout: merged hooks equal a fresh install (no Stop-family UKit entry)', (v) => {
    const merged = JSON.parse(mergeSettingsJson(read(v), TEMPLATE));
    const fresh = JSON.parse(TEMPLATE);
    expect(merged.hooks).toEqual(fresh.hooks);
    for (const e of STOP_EVENTS) expect(merged.hooks[e]).toBeUndefined();
    expect(allCommands(merged).join('\n')).not.toMatch(/completion-gate\.sh/);
  });

  it('customized v3.10.4 project: user Stop hook, third-party PreToolUse hook and user keys survive', () => {
    const custom = JSON.parse(read('v3.10.4'));
    custom.hooks.Stop.push(USER_STOP);
    custom.hooks.PreToolUse.push(THIRD_PARTY_PRE);
    custom.model = 'haiku';
    custom.myTool = { on: true };
    const merged = JSON.parse(mergeSettingsJson(JSON.stringify(custom), TEMPLATE));
    expect(merged.hooks.Stop).toEqual([USER_STOP]);
    expect(merged.hooks.PreToolUse).toContainEqual(THIRD_PARTY_PRE);
    expect(merged.model).toBe('haiku');
    expect(merged.myTool).toEqual({ on: true });
    expect(allCommands(merged).join('\n')).not.toMatch(/completion-gate\.sh/);
  });

  it('a user hook mixed into a UKit Stop group keeps only the user hook', () => {
    const custom = JSON.parse(read('v3.5.3'));
    custom.hooks.Stop[0].hooks.push(USER_STOP.hooks[0]);
    const merged = JSON.parse(mergeSettingsJson(JSON.stringify(custom), TEMPLATE));
    expect(merged.hooks.Stop).toEqual([{ ...custom.hooks.Stop[0], hooks: [USER_STOP.hooks[0]] }]);
  });

  it('repeated updates are idempotent (no duplicated registrations, no resurrected gate)', () => {
    const custom = JSON.parse(read('v3.10.4'));
    custom.hooks.Stop.push(USER_STOP);
    const once = mergeSettingsJson(JSON.stringify(custom), TEMPLATE);
    expect(mergeSettingsJson(once, TEMPLATE)).toBe(once);
  });
});

describe('retireLegacyStopHooks (settings.local.json + user-global settings)', () => {
  const dirs = [];
  afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
  const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-ret-')); dirs.push(d); return d; };

  it('removes only retired UKit Stop entries, keeps others, backs up outside discovery, is idempotent', async () => {
    const project = tmp();
    const home = tmp();
    fs.mkdirSync(path.join(project, '.claude'));
    fs.mkdirSync(path.join(home, '.claude'));
    const legacy = JSON.parse(read('v3.10.4')).hooks.Stop[0];
    const local = { permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [legacy, USER_STOP], PreToolUse: [THIRD_PARTY_PRE] } };
    const globalSettings = { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'bash "/old/proj/.claude/hooks/task-watchdog.sh"' }] }] } };
    fs.writeFileSync(path.join(project, '.claude/settings.local.json'), JSON.stringify(local, null, 2));
    fs.writeFileSync(path.join(home, '.claude/settings.json'), JSON.stringify(globalSettings, null, 2));

    const first = await retireLegacyStopHooks({ projectRoot: project, homeDir: home });
    expect(first.removals).toHaveLength(2);
    const afterLocal = JSON.parse(fs.readFileSync(path.join(project, '.claude/settings.local.json'), 'utf8'));
    expect(afterLocal).toEqual({ permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [USER_STOP], PreToolUse: [THIRD_PARTY_PRE] } });
    const afterGlobal = JSON.parse(fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8'));
    expect(afterGlobal).toEqual({ theme: 'dark', hooks: {} });
    expect(fs.existsSync(path.join(project, '.claude/settings.local.json.ukit-v4-backup'))).toBe(true);

    const second = await retireLegacyStopHooks({ projectRoot: project, homeDir: home });
    expect(second.removals).toEqual([]);
  });

  it('never rewrites malformed settings or non-UKit look-alikes', async () => {
    const project = tmp();
    fs.mkdirSync(path.join(project, '.claude'));
    fs.writeFileSync(path.join(project, '.claude/settings.local.json'), '{ "hooks": { "Stop": [ broken');
    const r = await retireLegacyStopHooks({ projectRoot: project, homeDir: tmp() });
    expect(r.removals).toEqual([]);
    expect(isRetiredUkitStopHook({ command: 'bash my-completion-gate.sh' })).toBe(false);
    expect(isRetiredUkitStopHook({ command: 'bash ./scripts/completion-gate.sh' })).toBe(false);
    expect(isRetiredUkitStopHook({ command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/completion-gate.sh"' })).toBe(true);
    const watchdog = { command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/task-watchdog.sh"' };
    expect(isRetiredUkitStopHook(watchdog, 'Stop')).toBe(true);
    expect(isRetiredUkitStopHook(watchdog, 'PostToolUse')).toBe(false);
  });
});
