import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import yaml from 'yaml';

// TASK-041 — Phase 4 Claude SessionStart wiring for PROJECT_IMPORTANT.md
// (docs/archive/specs/PROJECT_IMPORTANT_SPEC.md §6.1, §7, §9). The hook is a thin bounded-input
// wrapper: resolve root from CLAUDE_PROJECT_DIR (fallback $PWD), spawn the shared
// runtime renderer under .claude/ukit/runtime/project-important.mjs, emit the
// deterministic envelope or the frozen warning line, always exit 0.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const HOOK = path.join(TEMPLATE_HOOKS, 'project-important.sh');
const TEMPLATE_SETTINGS = path.join(ROOT, 'template_project', '.claude', 'settings.json');
const LIVE_SETTINGS = path.join(ROOT, '.claude', 'settings.json');
const LIVE_HOOK = path.join(ROOT, '.claude', 'hooks', 'project-important.sh');
const MANIFEST = path.join(ROOT, 'manifests', 'platform.full.yaml');

const RUNTIME_FILES = ['project-important.mjs', 'sensitive-value-scanner.mjs'];
const ENVELOPE_HEADER = '<ukit_project_important source="PROJECT_IMPORTANT.md"';
const ENVELOPE_FOOTER = '</ukit_project_important>';
const MISSING_WARNING = '[UKit] PROJECT_IMPORTANT.md was not injected: file is missing. Run `ukit install`.';
const INVALID_UTF8_WARNING = '[UKit] PROJECT_IMPORTANT.md was not injected: the file is not valid UTF-8. Run `ukit doctor`.';
const UNREADABLE_WARNING = '[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.';

const SPAWN_TIMEOUT_MS = 15_000;
const ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/;
const WALL_CLOCK_RE = /\b\d{2}:\d{2}:\d{2}\b/;

let tmpDir;

function seedRuntime(root, { omit = [] } = {}) {
  const dir = path.join(root, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of RUNTIME_FILES) {
    if (omit.includes(f)) continue;
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, f), path.join(dir, f));
  }
}

function runHook({ cwd = tmpDir, input = {}, env = {} } = {}) {
  const result = spawnSync('bash', [HOOK], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, ...env },
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error,
  };
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pi-hook-'));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('project-important.sh — SessionStart mandate hook (TASK-041)', () => {
  it('is shipped executable and thin (no duplicated renderer logic)', () => {
    expect(fs.existsSync(HOOK), 'hook template missing').toBe(true);
    const mode = fs.statSync(HOOK).mode;
    expect(mode & 0o111, 'hook must be executable').not.toBe(0);
    const source = fs.readFileSync(HOOK, 'utf8');
    // Thin wrapper: delegates to the shared runtime renderer — no envelope
    // literals, no decoder/scanner logic inlined in the shell script.
    expect(source).not.toContain('ukit_project_important');
    expect(source).not.toContain('renderProjectImportant');
    expect(source).toContain('CLAUDE_PROJECT_DIR');
  });

  it('cold SessionStart emits the envelope exactly once and exits 0', () => {
    seedRuntime(tmpDir);
    fs.writeFileSync(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'Owner rule: always run tests.\n', 'utf8');
    const result = runHook({ input: { hook_event_name: 'SessionStart', source: 'startup' } });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(ENVELOPE_HEADER);
    expect(result.stdout).toContain('Owner rule: always run tests.');
    expect(result.stdout).toContain(ENVELOPE_FOOTER);
    expect(result.stdout.split(ENVELOPE_HEADER).length - 1).toBe(1);
    expect(result.stdout.split(ENVELOPE_FOOTER).length - 1).toBe(1);
  });

  it('hook is first in SessionStart and wired per spec §9', () => {
    const settings = JSON.parse(fs.readFileSync(TEMPLATE_SETTINGS, 'utf8'));
    const sessionStart = settings.hooks?.SessionStart?.[0]?.hooks ?? [];
    // TASK-234: SessionStart hooks run inside the chain runner; the mandate has the first
    // entry to itself (the host caps the output per entry), ahead of every producer.
    expect(sessionStart[0]?.command).toContain('project-important.mjs');
    const chainCmd = sessionStart.map((h) => h.command).join('\n');
    expect(chainCmd).toContain('hook-chain-runner.mjs');
    expect(chainCmd.indexOf('project-important.mjs')).toBeGreaterThan(-1);
    expect(chainCmd.indexOf('project-important.mjs')).toBeLessThan(chainCmd.indexOf('auto-prune-bash.sh'));
    expect(chainCmd).toContain('project-important.mjs:8"');

    const manifest = yaml.parse(fs.readFileSync(MANIFEST, 'utf8'));
    const item = (manifest.items ?? []).find((entry) => entry.id === 'hook-project-important');
    expect(item, 'manifest item hook-project-important missing').toBeDefined();
    expect(item.type).toBe('hook');
    expect(item.sourceTemplate).toBe('.claude/hooks/project-important.sh');
    expect(item.targetPath).toBe('.claude/hooks/project-important.sh');
    expect(item.requires).toEqual(['ukit-runtime-scripts']);
    expect(item.mergeStrategy).toBe('overwrite_with_backup');
    expect(item.enabledByDefault).toBe(true);
    expect(item.packs).toEqual(['core']);
    expect(fs.existsSync(path.join(ROOT, 'template_project', item.sourceTemplate))).toBe(true);

    const settingsItem = (manifest.items ?? []).find((entry) => entry.id === 'claude-settings-json');
    expect(settingsItem.requires).toContain('hook-project-important');
  });

  it('invalid states emit their frozen spec §6.1 warning lines and exit 0', () => {
    seedRuntime(tmpDir);
    // missing
    let result = runHook();
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(MISSING_WARNING);
    // invalid-utf8
    fs.writeFileSync(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), Buffer.from([0xff, 0xfe, 0x41]));
    result = runHook();
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(INVALID_UTF8_WARNING);
    // empty
    fs.writeFileSync(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), '', 'utf8');
    result = runHook();
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(
      '[UKit] PROJECT_IMPORTANT.md was not injected: the file is empty. Add project-owner instructions or run `ukit doctor`.',
    );
  });

  it('renderer failure / missing runtime fails open with a deterministic warning', () => {
    // Runtime absent entirely -> deterministic unreadable warning, exit 0.
    let result = runHook();
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(UNREADABLE_WARNING);
    // Runtime present but crashing -> same deterministic warning, exit 0,
    // no raw exception text on stdout.
    seedRuntime(tmpDir);
    fs.writeFileSync(
      path.join(tmpDir, '.claude', 'ukit', 'runtime', 'project-important.mjs'),
      'throw new Error("synthetic renderer crash /tmp/secret-path");\n',
      'utf8',
    );
    fs.writeFileSync(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'body\n', 'utf8');
    result = runHook();
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(UNREADABLE_WARNING);
    expect(result.stdout).not.toContain('synthetic renderer crash');
  });

  it('terminates within the staging bound on a never-closing stdin producer', () => {
    seedRuntime(tmpDir);
    fs.writeFileSync(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'body\n', 'utf8');
    const producer = [
      "const { spawn } = require('child_process');",
      'const started = Date.now();',
      `const child = spawn('bash', [${JSON.stringify(HOOK)}], {`,
      "  env: { ...process.env, CLAUDE_PROJECT_DIR: process.env.TARGET_ROOT, UKIT_HOOK_STAGE_MS: '1500' },",
      "  stdio: ['pipe', 'pipe', 'pipe'],",
      '});',
      "child.stdin.on('error', () => {});",
      "try { child.stdin.write('{\"hook_event_name\":\"SessionStart\"}'); } catch {}",
      'const holder = setTimeout(() => { try { child.stdin.end(); } catch {} }, 25000);',
      "let out = '';",
      "child.stdout.on('data', (d) => { out += d; });",
      'child.on("close", (code) => {',
      '  clearTimeout(holder);',
      "  process.stdout.write(JSON.stringify({ code, elapsed: Date.now() - started, stdout: out }) + '\\n');",
      '  process.exit(0);',
      '});',
    ].join('\n');
    const result = spawnSync('node', ['-e', producer], {
      encoding: 'utf8',
      timeout: 40_000,
      killSignal: 'SIGKILL',
      env: { ...process.env, TARGET_ROOT: tmpDir },
    });
    const report = JSON.parse(String(result.stdout).trim().split('\n').pop());
    expect(report.code).toBe(0);
    expect(report.elapsed).toBeLessThan(4 * 1500);
  });

  it('output carries no volatile tokens and is byte-identical across runs', () => {
    seedRuntime(tmpDir);
    fs.writeFileSync(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'Stable owner body.\n', 'utf8');
    const first = runHook();
    const second = runHook();
    expect(first.status).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    expect(first.stdout).not.toMatch(ISO_DATE_RE);
    expect(first.stdout).not.toMatch(WALL_CLOCK_RE);
    expect(first.stdout).not.toContain(tmpDir);
    expect(first.stdout).not.toMatch(/[0-9a-f]{32,}/i); // no random hex ids/hashes
  });

  it('is absent from UserPromptSubmit, PreCompact, tool and Stop hooks', () => {
    const settings = JSON.parse(fs.readFileSync(TEMPLATE_SETTINGS, 'utf8'));
    for (const event of ['PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'PreCompact', 'Stop']) {
      expect(
        JSON.stringify(settings.hooks?.[event] ?? []),
        `project-important must not be wired into ${event}`,
      ).not.toContain('project-important');
    }
  });

  it('live dev mirrors match the templates byte-for-byte', () => {
    // `.claude/` is gitignored install output; parity applies when present.
    if (!fs.existsSync(LIVE_HOOK)) return;
    expect(fs.readFileSync(LIVE_HOOK)).toEqual(fs.readFileSync(HOOK));
    const live = JSON.parse(fs.readFileSync(LIVE_SETTINGS, 'utf8'));
    const template = JSON.parse(fs.readFileSync(TEMPLATE_SETTINGS, 'utf8'));
    const liveOrder = (live.hooks?.SessionStart?.[0]?.hooks ?? []).map((h) => h.command);
    const templateOrder = (template.hooks?.SessionStart?.[0]?.hooks ?? []).map((h) => h.command);
    expect(liveOrder).toEqual(templateOrder);
  });

  it('wrapper spawn is armed per the watchdog contract', () => {
    const source = fs.readFileSync(HOOK, 'utf8');
    const spawnLine = source
      .split('\n')
      .find((line) => /\bnode\s+"\$\{?(SCRIPT|SCRIPT_PATH)\b/.test(line));
    expect(spawnLine, 'hook must spawn node "$SCRIPT"/"$SCRIPT_PATH"').toBeTruthy();
    expect(spawnLine).toContain('UKIT_HOOK_DEADLINE_MS=');
    // hookScriptPaths convention: the wrapped runtime resolves + carries
    // SCRIPT_ARM + EXIT_ARM (enforced repo-wide by hookWatchdogCoverage).
    const m = /SCRIPT(?:_PATH)?="\$PROJECT_ROOT\/\.claude\/ukit\/(index|runtime)\/([\w./-]+\.mjs)"/.exec(source);
    expect(m, 'SCRIPT must resolve .claude/ukit/runtime/project-important.mjs').toBeTruthy();
    expect(m[2]).toBe('project-important.mjs');
    const wrapped = path.join(ROOT, 'template_project', '.claude', 'ukit', m[1], m[2]);
    expect(fs.existsSync(wrapped)).toBe(true);
    const wrappedSource = fs.readFileSync(wrapped, 'utf8');
    expect(wrappedSource).toMatch(
      /const HOOK_DEADLINE_MS = Number\.parseInt\(process\.env\.UKIT_HOOK_DEADLINE_MS \|\| '', 10\);/,
    );
    expect(wrappedSource).toMatch(/setTimeout\(\(\) => process\.exit\(0\), HOOK_DEADLINE_MS\)\.unref\(\)/);
  });
});
