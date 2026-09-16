import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 2.4.1 fixed the orphan-leak class for exactly one hook (skill-router.sh): a node
// child spawned by a hook that hangs gets reparented to launchd (ppid=1) when the
// host kills the bash wrapper, then spins forever — one orphan per run, hundreds
// over days. This test closes the class: EVERY hook that spawns node must arm the
// same wall-clock self-deadline, inline (heredoc / node -e) or via the env-gated
// arming in the runtime script it wraps (UKIT_HOOK_DEADLINE_MS). CLI usage never
// sets that env var, so the gated arming in shared runtime modules is hook-only.

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIVE_HOOKS_DIR = path.join(PACKAGE_ROOT, '.claude', 'hooks');
const TEMPLATE_HOOKS_DIR = path.join(PACKAGE_ROOT, 'templates', '.claude', 'hooks');
const TEMPLATE_UKIT_DIR = path.join(PACKAGE_ROOT, 'templates', '.claude', 'ukit');

const INLINE_SPAWN = [/\bnode\s*<<'NODE'/, /\bnode\s+-e\s*'/];
const WRAPPER_SPAWN = [
  /\|\s*(?:[A-Z_][A-Z0-9_]*=\S+\s+)*node\s+"\$\{?(SCRIPT|SCRIPT_PATH)\b/,
  /^[ \t]*node\s+"\$\{?(SCRIPT|SCRIPT_PATH)\b/m,
];
const EXIT_ARM = /setTimeout\(\(\) => process\.exit\(0\), HOOK_DEADLINE_MS\)\.unref\(\)/;
const INLINE_ARM = new RegExp(
  `const HOOK_DEADLINE_MS = Number\\.parseInt\\(process\\.env\\.UKIT_HOOK_DEADLINE_MS \\|\\| (?:''|""), 10\\) \\|\\| \\d+;`,
);
const SCRIPT_ARM = /const HOOK_DEADLINE_MS = Number\.parseInt\(process\.env\.UKIT_HOOK_DEADLINE_MS \|\| '', 10\);/;

function hookScriptPaths(source) {
  const paths = [];
  const re = /(?:SCRIPT|SCRIPT_PATH)="\$PROJECT_ROOT\/\.claude\/ukit\/(index|runtime)\/([\w./-]+\.mjs)"/g;
  let m;
  while ((m = re.exec(source))) paths.push(path.join(TEMPLATE_UKIT_DIR, m[1], m[2]));
  const re2 = /SCRIPT_PATH="\$HOOK_DIR\/\.\.\/(ukit\/[\w./-]+\.mjs)"/g;
  while ((m = re2.exec(source))) paths.push(path.join(TEMPLATE_HOOKS_DIR, '..', m[1]));
  return paths;
}

function hasNodeSpawn(source) {
  return [...INLINE_SPAWN, ...WRAPPER_SPAWN].some((re) => re.test(source));
}

function hasInlineSpawn(source) {
  return INLINE_SPAWN.some((re) => re.test(source));
}

function hasWrapperSpawn(source) {
  return WRAPPER_SPAWN.some((re) => re.test(source));
}

function scanHooksDir(dir, label) {
  const entries = fs.readdirSync(dir).filter((f) => f.endsWith('.sh'));
  expect(entries.length, `${label}: expected the shipped hook set`).toBeGreaterThanOrEqual(21);
  for (const entry of entries) {
    const source = fs.readFileSync(path.join(dir, entry), 'utf8');
    if (!hasNodeSpawn(source)) continue;

    if (hasInlineSpawn(source)) {
      expect(
        INLINE_ARM.test(source) && EXIT_ARM.test(source),
        `${label}/${entry}: inline node block must arm the wall-clock watchdog ` +
          `(const HOOK_DEADLINE_MS ... || 3000; setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref())`,
      ).toBe(true);
    }

    if (hasWrapperSpawn(source)) {
      expect(
        /UKIT_HOOK_DEADLINE_MS=/.test(source),
        `${label}/${entry}: wrapper must pass UKIT_HOOK_DEADLINE_MS to the wrapped script`,
      ).toBe(true);
      for (const scriptPath of hookScriptPaths(source)) {
        expect(fs.existsSync(scriptPath), `${entry}: wrapped script missing: ${scriptPath}`).toBe(true);
        const scriptSource = fs.readFileSync(scriptPath, 'utf8');
        expect(
          SCRIPT_ARM.test(scriptSource) && EXIT_ARM.test(scriptSource),
          `${path.relative(PACKAGE_ROOT, scriptPath)}: wrapped runtime script must arm the env-gated watchdog`,
        ).toBe(true);
      }
    }
  }
}

describe('hook watchdog coverage (orphan-leak class, 2.4.1 follow-up)', () => {
  it('arms the self-deadline watchdog in every shipped node-spawning hook', () => {
    scanHooksDir(TEMPLATE_HOOKS_DIR, 'templates');
  });

  it('keeps the live installed hooks byte-identical to the shipped templates', () => {
    if (!fs.existsSync(LIVE_HOOKS_DIR)) return;
    for (const entry of fs.readdirSync(TEMPLATE_HOOKS_DIR).filter((f) => f.endsWith('.sh'))) {
      const livePath = path.join(LIVE_HOOKS_DIR, entry);
      if (!fs.existsSync(livePath)) continue;
      expect(
        fs.readFileSync(livePath, 'utf8'),
        `live .claude/hooks/${entry} drifted from templates copy — reapply the patch to both`,
      ).toBe(fs.readFileSync(path.join(TEMPLATE_HOOKS_DIR, entry), 'utf8'));
    }
  });
});
