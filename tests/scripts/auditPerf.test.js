import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// TASK-012 (SPEC §5 FR-019): audit-perf.mjs must not crash raw on
//   1. a value-taking flag as the last argv entry (path.resolve(undefined) TypeError),
//   2. a corrupt settings.json (JSON.parse escapes loadSettings), or
//   3. any rejection thrown out of main() (bare top-level await, no .catch).

const SCRIPT = path.join(REPO_ROOT_DIR, 'scripts/perf/audit-perf.mjs');

let tmpDir;
beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-audit-perf-'));
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function runAudit(args = []) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    timeout: 120_000,
  });
}

/** Minimal fixture root: valid settings.json, no hooks dir, no telemetry. */
function makeRoot({ settings } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-audit-perf-root-'));
  fs.mkdirSync(path.join(root, 'template_project', '.claude'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'template_project', '.claude', 'settings.json'),
    settings !== undefined
      ? settings
      : JSON.stringify({
        hooks: {
          PreToolUse: [{
            matcher: 'Edit|Write',
            hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/protect-files.sh"', timeout: 8 }],
          }],
        },
      }, null, 2),
  );
  return root;
}

describe('audit-perf', () => {
  it('runs the audit to completion on a fixture root', () => {
    const root = makeRoot();
    try {
      const outFile = path.join(tmpDir, 'findings.json');
      const result = runAudit([
        '--root', root,
        '--out', outFile,
        '--bench-iterations', '2',
      ]);

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(result.stdout).toMatch(/findings/);
      const report = JSON.parse(fs.readFileSync(outFile, 'utf8'));
      expect(report.schema).toBe('ukit-perf-findings/1');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('a value flag as the last argv entry exits 1 with a usage message, not a TypeError', () => {
    const result = runAudit(['--root']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--root');
    expect(result.stderr).not.toMatch(/TypeError/);
  });

  it('a corrupt settings.json exits 0 and reports the parse failure in the settings section', () => {
    const corrupt = [
      '{',
      '  "hooks": {',
      '<<<<<<< HEAD',
      '=======',
      '>>>>>>> branch',
      '}',
    ].join('\n');
    const root = makeRoot({ settings: corrupt });
    try {
      const outFile = path.join(tmpDir, 'findings.json');
      const result = runAudit([
        '--root', root,
        '--out', outFile,
        '--bench-iterations', '1',
      ]);

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      const markdown = fs.readFileSync(path.join(tmpDir, 'perf-measure.md'), 'utf8');
      expect(markdown).toMatch(/settings\.json.*(parse|fail|error)/i);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('a missing --root value is a clean exit-1, never an unhandled rejection', () => {
    const result = runAudit(['--root']);

    expect(result.status).toBe(1);
    expect(result.stderr).not.toMatch(/UnhandledPromiseRejection|unhandledRejection/);
  });
});
