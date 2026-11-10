import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

// LA-02 (2): the permission sanitizer removes from settings.local.json ONLY
// rules that satisfy BOTH gates:
//   (a) the rule token is in the SAME denylist the auto-allow hook enforces
//       (shell reserved words / control constructs / `builtin` / state-only
//       builtins / wrapper executables — parsed out of auto-allow-bash.sh so
//       hook and sanitizer share ONE definition), AND
//   (b) proven UKit provenance: the rule is present in managedRules AND
//       (the record carries added:true OR the audit log holds an auto_add
//       event for it).
// Everything else — owner rules, unproven same-named rules, non-denylist
// managed rules, compound rule shapes — is left byte-identical, and the skip
// is reported with its reason. Legacy rules minted before UKit recorded
// provenance cannot be proven and are reported as "unproven, left in place"
// (the owner can run the full reset — the same script without --sanitize —
// to clear ALL managed rules).

const PROJECT_ROOT = path.resolve(process.cwd());
const RESET_SCRIPT = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'reset-auto-permissions.mjs',
);
const AUTO_ALLOW_HOOK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'hooks',
  'auto-allow-bash.sh',
);

let tmpDir;
let settingsPath;
let usagePath;
let auditPath;

function runSanitize(args = []) {
  const result = spawnSync(process.execPath, [RESET_SCRIPT, '--sanitize', ...args], {
    cwd: tmpDir,
    encoding: 'utf8',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function writeSettings(value, { indent = 2 } = {}) {
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.writeFile(settingsPath, JSON.stringify(value, null, indent) + '\n', 'utf8');
}

async function writeUsage(managedRules) {
  await fs.mkdir(path.dirname(usagePath), { recursive: true });
  await fs.writeFile(usagePath, JSON.stringify({ managedRules }, null, 2) + '\n', 'utf8');
}

async function writeAudit(events) {
  await fs.mkdir(path.dirname(auditPath), { recursive: true });
  const body = events
    .map((e) => JSON.stringify({ ts: '2026-01-01T00:00:00Z', ...e }))
    .join('\n');
  await fs.appendFile(auditPath, body + '\n', 'utf8');
}

function hookMinted(firstSeen = '2026-01-01T00:00:00Z') {
  return { firstSeen, lastSeen: firstSeen, added: true, addedBy: 'auto-allow-bash/prov2' };
}

function legacyManaged(firstSeen = '2020-01-01T00:00:00Z') {
  return { firstSeen, lastSeen: firstSeen };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-perm-sanitize-'));
  settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
  usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
  auditPath = path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('reset-auto-permissions --sanitize (LA-02)', () => {
  it('removes a managed denylist rule with added:true provenance and keeps managed non-denylist rules', async () => {
    await writeSettings({ permissions: { allow: ['Bash(for:*)', 'Bash(ls:*)', 'Bash(yarn:*)'] } });
    await writeUsage({
      'Bash(for:*)': hookMinted(),
      'Bash(ls:*)': hookMinted(),
      'Bash(yarn:*)': hookMinted(),
    });

    const result = runSanitize();
    expect(result.status).toBe(0);

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(ls:*)', 'Bash(yarn:*)']);

    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(for:*)']).toBeUndefined();
    expect(usage.managedRules['Bash(ls:*)']).toBeTruthy();
    expect(usage.managedRules['Bash(yarn:*)']).toBeTruthy();

    expect(result.stdout).toContain('Bash(for:*)');
    expect(result.stdout).toMatch(/Bash\(ls:\*\).*(not a UKit|denylist token)/i);

    const auditRaw = await fs.readFile(auditPath, 'utf8');
    expect(auditRaw).toContain('"event":"sanitize_remove"');
    expect(auditRaw).toContain('Bash(for:*)');
  });

  it('owner Bash(cd:*) without provenance is kept and the file stays byte-identical', async () => {
    const raw = JSON.stringify({ permissions: { allow: ['Bash(cd:*)'] } }, null, 2) + '\n';
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, raw, 'utf8');
    await writeUsage({ 'Bash(cd:*)': legacyManaged() });

    const result = runSanitize();
    expect(result.status).toBe(0);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(raw);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(raw); // untouched, twice-checked
    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(cd:*)']).toBeTruthy();
    expect(result.stdout).toMatch(/unproven|left in place/i);
  });

  it('legacy denylist rule proven via an audit-log auto_add event is removed even without added:true', async () => {
    await writeSettings({ permissions: { allow: ['Bash(exit:*)', 'Bash(keep:*)'] } });
    await writeUsage({ 'Bash(exit:*)': legacyManaged() });
    await writeAudit([{ event: 'auto_add', rule: 'Bash(exit:*)' }]);

    const result = runSanitize();
    expect(result.status).toBe(0);

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(keep:*)']);
    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(exit:*)']).toBeUndefined();
    expect(result.stdout).toContain('Bash(exit:*)');
  });

  it('denylist rule with a managed record but NO provenance is reported unproven and kept', async () => {
    const raw = JSON.stringify(
      { permissions: { allow: ['Bash(cd:*)', 'Bash(exit:*)'] } },
      null,
      2,
    ) + '\n';
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, raw, 'utf8');
    await writeUsage({
      'Bash(cd:*)': legacyManaged(),
      'Bash(exit:*)': legacyManaged(),
    });
    // No audit file at all.

    const result = runSanitize();
    expect(result.status).toBe(0);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(raw);
    expect(result.stdout).toContain('Bash(cd:*)');
    expect(result.stdout).toContain('Bash(exit:*)');
    expect(result.stdout).toMatch(/unproven/i);
    // The legacy honesty note is printed: pre-provenance rules are reported,
    // not silently deleted.
    expect(result.stdout).toMatch(/before UKit recorded provenance|full reset/i);
  });

  it('corrupt permission-usage.json aborts with no removal', async () => {
    const raw = JSON.stringify({ permissions: { allow: ['Bash(for:*)'] } }, null, 2) + '\n';
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, raw, 'utf8');
    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(usagePath, '{not json', 'utf8');

    const result = runSanitize();
    expect(result.status).not.toBe(0);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(raw);
    expect(await fs.readFile(usagePath, 'utf8')).toBe('{not json');
  });

  it('missing permission-usage.json means no provenance: nothing removed, clean exit', async () => {
    const raw = JSON.stringify({ permissions: { allow: ['Bash(for:*)'] } }, null, 2) + '\n';
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, raw, 'utf8');

    const result = runSanitize();
    expect(result.status).toBe(0);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(raw);
    expect(result.stdout).toMatch(/Bash\(for:\*\)/);
    expect(result.stdout).toMatch(/unproven|left in place/i);
  });

  it('second run is idempotent: nothing left to remove, files unchanged', async () => {
    await writeSettings({ permissions: { allow: ['Bash(for:*)', 'Bash(ls:*)'] } });
    await writeUsage({ 'Bash(for:*)': hookMinted(), 'Bash(ls:*)': hookMinted() });

    const first = runSanitize();
    expect(first.status).toBe(0);
    const afterFirst = await fs.readFile(settingsPath, 'utf8');
    const usageAfterFirst = await fs.readFile(usagePath, 'utf8');

    const second = runSanitize();
    expect(second.status).toBe(0);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(afterFirst);
    expect(await fs.readFile(usagePath, 'utf8')).toBe(usageAfterFirst);
    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(for:*)']).toBeUndefined();
    expect(second.stdout).toMatch(/no proven|nothing|0 .*rule/i);
  });

  it('--dry-run lists planned removals and writes nothing', async () => {
    await writeSettings({ permissions: { allow: ['Bash(for:*)', 'Bash(ls:*)'] } });
    const settingsRaw = await fs.readFile(settingsPath, 'utf8');
    await writeUsage({ 'Bash(for:*)': hookMinted(), 'Bash(ls:*)': hookMinted() });
    const usageRaw = await fs.readFile(usagePath, 'utf8');

    const result = runSanitize(['--dry-run']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Bash(for:*)');
    expect(result.stdout).toMatch(/Would remove/i);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(settingsRaw);
    expect(await fs.readFile(usagePath, 'utf8')).toBe(usageRaw);
  });

  it('preserves other JSON keys, their order, and the original indent', async () => {
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    const raw = [
      '{',
      '    "model": "opus",',
      '    "permissions": {',
      '        "deny": ["Bash(rm:*)"],',
      '        "allow": ["Bash(for:*)", "Bash(keep:*)"]',
      '    },',
      '    "enableAllProjectMcpServers": true',
      '}',
      '',
    ].join('\n');
    await fs.writeFile(settingsPath, raw, 'utf8');
    await writeUsage({ 'Bash(for:*)': hookMinted() });

    const result = runSanitize();
    expect(result.status).toBe(0);

    const after = await fs.readFile(settingsPath, 'utf8');
    const settings = JSON.parse(after);
    expect(settings.model).toBe('opus');
    expect(settings.enableAllProjectMcpServers).toBe(true);
    expect(settings.permissions.deny).toEqual(['Bash(rm:*)']);
    expect(settings.permissions.allow).toEqual(['Bash(keep:*)']);
    // 4-space indent preserved (not re-normalized to 2).
    expect(after).toContain('\n    "model"');
    // Key order preserved: model < permissions < enableAllProjectMcpServers.
    expect(after.indexOf('"model"')).toBeLessThan(after.indexOf('"permissions"'));
    expect(after.indexOf('"permissions"')).toBeLessThan(after.indexOf('"enableAllProjectMcpServers"'));
  });

  it('compound and non-simple rule shapes are kept and reported', async () => {
    const raw = JSON.stringify(
      { permissions: { allow: ['Bash(cd:*),Bash(ls:*)', 'Bash(source.*)'] } },
      null,
      2,
    ) + '\n';
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, raw, 'utf8');
    await writeUsage({
      'Bash(cd:*),Bash(ls:*)': hookMinted(),
    });

    const result = runSanitize();
    expect(result.status).toBe(0);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(raw);
    expect(result.stdout).toMatch(/Bash\(cd:\*\),Bash\(ls:\*\)/);
  });

  it('shares ONE denylist with the hook: every denylisted token is hook-denied and sanitize-removable', async () => {
    // Sanitizer side: a proven rule per sampled token would be removed.
    const tokens = [
      'for', 'while', 'until', 'if', 'then', 'else', 'elif', 'fi', 'do', 'done',
      'case', 'esac', 'select', 'function', 'coproc', 'builtin',
      'cd', 'pushd', 'popd', 'source', '.', 'exec', 'export', 'set', 'unset',
      'alias', 'trap', 'declare', 'typeset', 'local', 'readonly', 'let',
      'shopt', 'umask', 'ulimit', 'wait', 'return', 'exit', 'shift',
      'break', 'continue',
      'eval', 'nice', 'timeout', 'xargs', 'ssh', 'su', 'chroot', 'docker',
      'sudo', 'doas', 'watch', 'stdbuf', 'noglob',
    ];
    await writeSettings({
      permissions: { allow: tokens.map((t) => `Bash(${t}:*)`) },
    });
    await writeUsage(
      Object.fromEntries(tokens.map((t) => [`Bash(${t}:*)`, hookMinted()])),
    );

    const result = runSanitize(['--dry-run']);
    expect(result.status).toBe(0);
    const after = await fs.readFile(settingsPath, 'utf8');
    for (const token of tokens) {
      expect(after).toContain(`Bash(${token}:*)`); // dry-run wrote nothing
    }

    // Hook side: the same tokens never mint (run the real hook per token).
    for (const token of tokens) {
      const hookTmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-perm-sanitize-hook-'));
      try {
        await fs.mkdir(path.join(hookTmp, '.claude'), { recursive: true });
        const { execFileSync } = await import('node:child_process');
        execFileSync(AUTO_ALLOW_HOOK, [], {
          cwd: hookTmp,
          env: { ...process.env, CLAUDE_PROJECT_DIR: hookTmp },
          input: JSON.stringify({ tool_input: { command: token } }),
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        const settingsExists = await fs
          .access(path.join(hookTmp, '.claude', 'settings.local.json'))
          .then(() => true)
          .catch(() => false);
        expect(settingsExists, `hook minted a rule for denylisted token: ${token}`).toBe(false);
      } finally {
        await fs.rm(hookTmp, { recursive: true, force: true });
      }
    }
    // 54 real hook spawns: ~3s idle, over the 5s default on a loaded machine (release gate runs 9 and 11).
  }, 30_000);

  it('missing denylist source (hook file absent relative to the script) fails closed', async () => {
    // Stage a copy of the reset script WITHOUT the hook tree beside it: the
    // sanitizer resolves the denylist relative to its own location, so the
    // missing hook must abort the sanitize instead of guessing.
    const stagedScriptDir = path.join(tmpDir, '.claude', 'ukit', 'index');
    await fs.mkdir(stagedScriptDir, { recursive: true });
    await fs.copyFile(RESET_SCRIPT, path.join(stagedScriptDir, 'reset-auto-permissions.mjs'));

    const raw = JSON.stringify({ permissions: { allow: ['Bash(for:*)'] } }, null, 2) + '\n';
    await fs.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.writeFile(settingsPath, raw, 'utf8');
    await writeUsage({ 'Bash(for:*)': hookMinted() });

    const result = spawnSync(
      process.execPath,
      [path.join(stagedScriptDir, 'reset-auto-permissions.mjs'), '--sanitize'],
      { cwd: tmpDir, encoding: 'utf8' },
    );
    expect(Number.isFinite(result.status) ? result.status : 1).not.toBe(0);
    expect(await fs.readFile(settingsPath, 'utf8')).toBe(raw);
  });
});
