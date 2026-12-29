// V5-04 / V5-12 / V5-13 wave 8: installed-consumer evidence (part D); harness and rationale in w81ConsumerHarness.js.
/* eslint-disable no-unused-vars */
import { describe, it, expect } from 'vitest';
import { useInstalledConsumer, consumer, PKG_VERSION, MISSION_REL, sha, treeHashes, ROOT, ukit, readSettings, TIMEOUT, fs, path, crypto, spawnSync, pathToFileURL } from './w81ConsumerHarness.js';

useInstalledConsumer();

describe('valid prior state, installed contents and coverage', { timeout: TIMEOUT }, () => {
  // V5-04 #444
  it('valid prior state: re-running ukit install keeps the existing mission journal and the user orchestration caps', () => {
    const c = consumer({ maxConcurrentSubagents: 3, heavyJobCap: 2 });
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    const before = sha(path.join(c.missionDir(), 'events.jsonl'));
    const r = ukit(c.s, ['install', '--tools=claude,codex,omp']);
    expect(r.status).toBe(0);
    expect(sha(path.join(c.missionDir(), 'events.jsonl'))).toBe(before);
    const cfg = JSON.parse(fs.readFileSync(path.join(c.root, '.ukit/storage/config.json'), 'utf8'));
    expect([cfg.orchestration.maxConcurrentSubagents, cfg.orchestration.heavyJobCap]).toEqual([3, 2]);
    expect(c.agent('d2', 'Edit src/b.js').deny).toBeNull();
    expect(c.dispatches().map((d) => d.toolUseId)).toEqual(['d1', 'd2']);
  });
  // V5-12 #444
  it('valid prior state: a mission recorded before reinstall is restored by the reinstalled CLI', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    expect(ukit(c.s, ['install', '--tools=claude,codex,omp']).status).toBe(0);
    expect(c.cli('status').out).toMatch(/mission ready: T-1 Add a CSV export/);
  });
  // V5-13 #444
  it('valid prior state: a locally modified runtime file is restored to the package copy on reinstall', () => {
    const c = consumer();
    const f = path.join(c.root, MISSION_REL, 'schedule.mjs');
    fs.appendFileSync(f, '\n// local edit\n');
    expect(ukit(c.s, ['install', '--tools=claude,codex,omp']).status).toBe(0);
    expect(sha(f)).toBe(sha(path.join(ROOT, 'template_project', MISSION_REL, 'schedule.mjs')));
  });
  // V5-13 #185
  it('installed contents: claude, codex and omp entry points exist and settings wire mission-capture for every event it handles', () => {
    const c = consumer();
    for (const f of ['.claude/settings.json', '.claude/hooks/mission-capture.mjs', '.claude/ukit/runtime/hook-chain-runner.mjs', '.omp/hooks/pre/ukit-bridge.js', 'AGENTS.md']) expect(fs.existsSync(path.join(c.root, f))).toBe(true);
    const wired = Object.entries(c.settings.hooks).filter(([, groups]) => groups.some((m) => m.hooks.some((h) => h.command.includes('mission-capture.mjs')))).map(([ev]) => ev);
    expect(wired).toEqual(expect.arrayContaining(['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'UserPromptSubmit', 'Notification', 'SessionEnd']));
  });
  // V5-13 #365
  it('correct binding in installed packages: settings invoke the project-local runner through CLAUDE_PROJECT_DIR, not the package path', () => {
    const c = consumer();
    const cmds = Object.values(c.settings.hooks).flat().flatMap((m) => m.hooks.map((h) => h.command)).filter((x) => x.includes('mission-capture'));
    expect(cmds.length).toBeGreaterThan(3);
    for (const cmd of cmds) {
      expect(cmd).toContain('"${CLAUDE_PROJECT_DIR}/.claude/ukit/runtime/hook-chain-runner.mjs"');
      expect(cmd).not.toContain(ROOT);
    }
  });
  // V5-04 #455
  it('installed versus fixture: the result comes from the installed copy; removing it disables the hook path', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    expect(c.agent('d1', 'Edit src/a.js').deny).toBeNull();
    fs.rmSync(path.join(c.root, MISSION_REL), { recursive: true, force: true });
    c.agent('d2', 'Edit src/b.js');
    expect(c.dispatches().map((d) => d.toolUseId)).toEqual(['d1']);
  });
  // V5-12 #455
});
