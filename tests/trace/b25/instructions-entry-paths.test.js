// @test-size medium
// Proves: the project-owner instructions (PROJECT_IMPORTANT.md) reach the agent on every normal entry path of an INSTALLED
// project (real `ukit install --tools=all` into a project that already owns an AGENTS.md) -- Claude session, Claude
// subagent (SubagentStart wired in installed settings), omp session_start (installed bridge), Codex (installed AGENTS.md
// pointer, inspectProjectImportantWiring) -- and are not re-injected on tool/Stop paths. Cases: 5 (journey, sol-advisor bundle, recovery sources).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const UKIT_BIN = path.resolve('bin', 'ukit');
const MARK = 'OWNER-MARKER-7f3a-ship-order';
const HEADER = '<ukit_project_important source="PROJECT_IMPORTANT.md"';
let root; let home;
afterEach(() => {
  for (const d of [root, home]) if (d) fs.rmSync(d, { recursive: true, force: true });
  root = null; home = null;
});

// Real installer into a temp git project that already has its own AGENTS.md; HOME isolated so user-level side
// effects (support folder, codex plugin) stay in a temp dir. Then the owner file gets a marker.
function installProject(userRules = '# my own agents\nUSER-AGENTS-LINE\n', claudeRules = null) {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b25-instr-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b25-home-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'AGENTS.md'), userRules, 'utf8');
  if (claudeRules) fs.writeFileSync(path.join(root, 'CLAUDE.md'), claudeRules, 'utf8');
  const r = spawnSync(process.execPath, [UKIT_BIN, 'install', '--tools=all'], {
    cwd: root, encoding: 'utf8', timeout: 120_000, input: '',
    env: { ...process.env, HOME: home, USERPROFILE: home, UKIT_DECISION_BASE_URL: 'http://127.0.0.1:9' },
  });
  expect(r.status, r.stdout + r.stderr).toBe(0);
  fs.writeFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), `Owner rule ${MARK}: always ship.\n`, 'utf8');
}

describe('instructions are read along each affected normal entry path', () => {
  it('Claude session, Claude subagent, omp session_start and Codex AGENTS.md each load the owner instructions, and tool/Stop paths do not re-inject them', async () => {
    installProject();
    const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    const runner = path.join(root, '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');

    // Installed wiring: Claude, omp and Codex wired; user's AGENTS.md kept and carries the owner pointer (Codex).
    const { inspectProjectImportantWiring } = await import(pathToFileURL(path.resolve('src', 'core', 'projectImportant.js')).href);
    const wiring = await inspectProjectImportantWiring(root);
    expect(wiring.claude.wired).toBe(true);
    expect(wiring.omp).toEqual({ installed: true, wired: true });
    expect(wiring.codex).toEqual({ installed: true, wired: true });
    expect(wiring.agentsFallback).toBe(true);
    const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
    expect(agents).toContain('USER-AGENTS-LINE');
    expect(agents).toContain('PROJECT_IMPORTANT.md');

    // Claude session: installed SessionStart chain runs the installed hook; hook is wired first.
    const settings = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
    // two entries: the host caps the output of each entry on its own
    const chain = settings.hooks.SessionStart[0].hooks.map((h) => h.command).join('\n');
    expect(chain.indexOf('project-important.mjs')).toBeGreaterThan(-1);
    expect(chain.indexOf('project-important.mjs')).toBeLessThan(chain.indexOf('auto-prune-bash.sh'));
    const session = spawnSync('node', [runner, '--emit-verdict', '-', `${path.join(root, '.claude', 'hooks', 'project-important.mjs')}:8`], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: root }), env, encoding: 'utf8', timeout: 20_000,
    });
    expect(session.status).toBe(0);
    expect(session.stdout).toContain(HEADER);
    expect(session.stdout).toContain(MARK);

    // Claude subagent: installed settings wire SubagentStart to the hook, and the installed hook hands the marker over.
    const subCmds = settings.hooks.SubagentStart.flatMap((e) => e.hooks.map((h) => h.command));
    expect(subCmds.some((c) => c.includes('project-important-subagent.mjs'))).toBe(true);
    const sub = spawnSync('node', [runner, '--emit-verdict', '-', `${path.join(root, '.claude', 'hooks', 'project-important-subagent.mjs')}:8`], {
      input: JSON.stringify({ hook_event_name: 'SubagentStart', agent_type: 'bug-debugger', cwd: root }), env, encoding: 'utf8', timeout: 20_000,
    });
    expect(sub.status).toBe(0);
    const ctx = JSON.parse(sub.stdout).hookSpecificOutput.additionalContext;
    expect(ctx).toContain(HEADER);
    expect(ctx).toContain(MARK);

    // omp: the installed bridge session_start lane runs the installed chain; the marker is delivered as hook context.
    const bridge = await import(pathToFileURL(path.join(root, '.omp', 'hooks', 'pre', 'ukit-bridge.js')).href);
    const sent = [];
    const pi = {
      exec: async (cmd, args, opts = {}) => {
        const r = spawnSync(cmd, args, { cwd: opts.cwd || root, env, encoding: 'utf8' });
        return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
      },
      sendMessage: (m) => sent.push(m), logger: { warn() {}, info() {} },
    };
    const ctxObj = { cwd: root, sessionManager: { getSessionId: () => 'o-1', getSessionFile: () => path.join(root, 'o-1.jsonl'), getBranch: () => [] } };
    await bridge.runSessionStart(pi, {}, { projectRoot: root, context: ctxObj });
    expect(sent.map((m) => String(m.content)).join('\n')).toContain(MARK);

    // Codex: the owner file the installed AGENTS.md points at exists and holds the instructions.
    expect(fs.readFileSync(path.join(root, 'PROJECT_IMPORTANT.md'), 'utf8')).toContain(MARK);

    // Applicable only: not re-injected on tool, prompt or Stop paths (installed settings and omp chains).
    for (const ev of ['PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'Stop']) {
      expect(JSON.stringify(settings.hooks[ev] ?? [])).not.toContain('project-important');
    }
    for (const lane of ['tool_call', 'tool_result', 'before_agent_start', 'session_stop']) {
      expect(JSON.stringify(bridge.HOOK_EVENT_MAP[lane] ?? [])).not.toContain('project-important');
    }
  });
  it('[V5-07:023] sol-review entry: the installed Sol advisor bundle carries the owner PROJECT_IMPORTANT text and the user AGENTS.md line', async () => {
    installProject();
    // Installed builder only; no Codex/network call (buildAdvisorContext assembles the bundle, runAdvise is not used).
    const adv = await import(pathToFileURL(path.join(root, '.claude', 'ukit', 'runtime', 'sol-advisor.mjs')).href);
    const bundle = await adv.buildAdvisorContext({ projectRoot: root, sessionId: 'default', stage: 'planning', question: 'q', engine: 'claude' });
    const rules = bundle.text.slice(bundle.text.indexOf('# PROJECT RULES'));
    expect(rules).toContain('### PROJECT_IMPORTANT.md');
    expect(rules).toContain(MARK);
    expect(rules).toContain('### CLAUDE.md');
    // The user's own AGENTS.md line reaches the bundle of the unmodified install (CLAUDE.md present), for both engines.
    for (const engine of ['claude', 'codex']) {
      const b = await adv.buildAdvisorContext({ projectRoot: root, sessionId: 'default', stage: 'planning', question: 'q', engine });
      const r = b.text.slice(b.text.indexOf('# PROJECT RULES'));
      expect(fs.existsSync(path.join(root, 'CLAUDE.md')), engine).toBe(true);
      expect(r, engine).toContain('### AGENTS.md');
      expect(r, engine).toContain('USER-AGENTS-LINE');
      expect(r, engine).toContain(MARK);
    }
  });

  it('[V5-07:023] CLAUDE.md and AGENTS.md holding the same 40 user rules (>2250 bytes): the last rule and an AGENTS-only line still reach the bundle', async () => {
    let rules40 = '# Team rules\n';
    for (let i = 0; i < 40; i++) rules40 += `- MIRROR-RULE-${i}: do the important thing number ${i} carefully with tests.\n`;
    expect(Buffer.byteLength(rules40)).toBeGreaterThan(2250);
    installProject(`${rules40}AGENTS-ONLY-UNIQUE-LINE\n`, rules40);
    const adv = await import(pathToFileURL(path.join(root, '.claude', 'ukit', 'runtime', 'sol-advisor.mjs')).href);
    const rules = adv.projectRules(root);
    for (let i = 0; i < 40; i++) expect(rules, `rule ${i}`).toContain(`MIRROR-RULE-${i}:`);
    expect(rules).toContain('AGENTS-ONLY-UNIQUE-LINE');
  });

  it('[V5-07:023] shared rules larger than one file budget (80 rules, >4500 bytes): CLAUDE.md excerpt keeps ~4400 bytes and the rules cut from it still reach Sol via AGENTS.md', async () => {
    let rules80 = '# Team rules\n';
    for (let i = 0; i < 80; i++) rules80 += `- WIDE-RULE-${String(i).padStart(2, '0')}: keep the important thing ${i} safe and tested.\n`;
    expect(Buffer.byteLength(rules80)).toBeGreaterThan(4500);
    installProject(rules80, rules80);
    const adv = await import(pathToFileURL(path.join(root, '.claude', 'ukit', 'runtime', 'sol-advisor.mjs')).href);
    const rules = adv.projectRules(root);
    for (let i = 0; i < 80; i++) expect(rules, `rule ${i}`).toContain(`WIDE-RULE-${String(i).padStart(2, '0')}:`);
    const start = rules.indexOf('### CLAUDE.md');
    const end = rules.indexOf('### AGENTS.md');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const claudeSection = rules.slice(start, end);
    // A rule that starts near byte 4400 of CLAUDE.md is in the CLAUDE.md excerpt itself (per-file budget 4500, not 2250).
    const near4400 = rules80.slice(0, 4400).split('\n').filter((l) => l.startsWith('- WIDE-RULE-')).pop().slice(0, 15);
    expect(claudeSection).toContain(near4400);
    // The rules past the excerpt arrive in the AGENTS.md section (dedupe is against the excerpt sent, not the full file).
    expect(rules.slice(end)).toContain('WIDE-RULE-79:');
    expect(claudeSection).not.toContain('WIDE-RULE-79:');
  });

  it('[V5-08:023] recovery entry: installed SessionStart hook on resume and compact, and omp runSessionCompact, deliver the owner text', async () => {
    installProject();
    const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    // Claude filters SessionStart by matcher: the installed entry running project-important.sh must fire on resume + compact.
    const settings = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
    const entry = settings.hooks.SessionStart.find((e) => e.hooks.some((h) => String(h.command).includes('project-important.mjs')));
    expect(entry).toBeTruthy();
    for (const source of ['resume', 'compact']) {
      if (entry.matcher !== undefined && entry.matcher !== '') expect(new RegExp(`^(?:${entry.matcher})$`).test(source), `matcher ${entry.matcher} vs ${source}`).toBe(true);
    }
    const cmd = entry.hooks.find((h) => String(h.command).includes('project-important.mjs')).command;
    for (const source of ['resume', 'compact']) {
      const r = spawnSync(cmd, { shell: true, cwd: root, input: JSON.stringify({ hook_event_name: 'SessionStart', source, cwd: root }), env, encoding: 'utf8', timeout: 30_000 });
      expect(r.stdout, `${source}: ${r.stderr}`).toContain(HEADER);
      expect(r.stdout, source).toContain(MARK);
    }
    const bridge = await import(pathToFileURL(path.join(root, '.omp', 'hooks', 'pre', 'ukit-bridge.js')).href);
    const sent = [];
    const pi = {
      exec: async (cmd, args, opts = {}) => {
        const r = spawnSync(cmd, args, { cwd: opts.cwd || root, env, encoding: 'utf8' });
        return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
      },
      sendMessage: (m) => sent.push(m), logger: { warn() {}, info() {} },
    };
    const ctxObj = { cwd: root, sessionManager: { getSessionId: () => 'o-2', getSessionFile: () => path.join(root, 'o-2.jsonl'), getBranch: () => [] } };
    await bridge.runSessionCompact(pi, {}, { projectRoot: root, context: ctxObj });
    expect(sent.map((m) => String(m.content)).join('\n')).toContain(MARK);
  });
});
