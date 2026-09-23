import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { renderTemplateString } from '../../src/render/renderTemplate.js';

// TASK-001 (cycle-41) / SPEC §FR-001..003, §FR-007 — the static `rm -rf *` /
// `Bash(rm -rf:*)` catch-all is removed from BOTH rendered surfaces and
// CANONICAL_DENY. Generic `rm -rf <dir>` is now owned solely by the
// block-dangerous hook (fail-closed ask/deny + safe-cleanup allowlist with
// realpath containment). The four hard rm denies (/ ~ . ..) stay on the
// surfaces; every other destructive pattern (git/dd/mkfs/fork-bomb) stays.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OMP_TEMPLATE = path.join(repoRoot, 'template_project', '.omp', 'config.yml');
const CLAUDE_SETTINGS = path.join(repoRoot, 'template_project', '.claude', 'settings.json');

function renderOmpConfig() {
  const rendered = renderTemplateString(
    fs.readFileSync(OMP_TEMPLATE, 'utf8'),
    buildTemplateVariables({
      projectContext: {
        project: { name: 'fixture', root: '/fixture' },
        runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22.0.0' },
      },
      stackContext: { detectedPacks: ['core'], flags: {} },
      packageVersion: '0.0.0-test',
      providerContext: {},
    }),
  );
  return yaml.parse(rendered);
}

// Minimal glob match for omp `bash.patterns` entries: `*` → any run, `?` →
// one char, everything else literal. Anchored to the whole segment string —
// mirrors omp's segment-level match semantics closely enough for the deny set
// asserted here (no `**`, no brace expansion in the rm/git pattern space).
function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`);
}

function denyMatchers(parsed) {
  return (parsed.bash?.patterns ?? [])
    .filter((p) => p.approval === 'deny')
    .map((p) => ({ match: p.match, re: globToRegExp(p.match) }));
}

// Split compound commands the way the omp pattern layer does — each `&&`/`;`/`|`
// segment is matched against deny patterns independently.
function segments(command) {
  return command.split(/&&|;|\|/).map((s) => s.trim()).filter(Boolean);
}

function deniedSegments(parsed, command) {
  const denies = denyMatchers(parsed);
  return segments(command).filter((seg) => denies.some((d) => d.re.test(seg)));
}

const HARD_RM_DENIES_CLAUDE = [
  'Bash(rm -rf /:*)',
  'Bash(rm -rf ~:*)',
  'Bash(rm -rf ..:*)',
  'Bash(rm -rf .:*)',
];

const DESTRUCTIVE_DENIES_CLAUDE = [
  'Bash(git reset --hard:*)',
  'Bash(git push --force:*)',
  'Bash(git push -f:*)',
  'Bash(git push --force-with-lease:*)',
  'Bash(git clean -fd:*)',
  'Bash(git checkout .:*)',
  'Bash(git restore .:*)',
  'Bash(dd if=/dev/:*)',
  'Bash(*> /dev/sda:*)',
  'Bash(mkfs:*)',
  'Bash(:(){ :|:& };::*)',
];

describe('case 1 — safe-cleanup rm targets hit no deny on rendered omp surface', () => {
  it.each(['rm -rf dist', 'rm -rf node_modules', 'rm -rf ./build', 'rm -rf dist/sub'])(
    '%s matches no deny pattern; falls through to `*` allow',
    (command) => {
      const parsed = renderOmpConfig();
      expect(deniedSegments(parsed, command), `deny pattern still covers ${command}`).toEqual([]);
    },
  );
});

describe('case 2 — hard rm denies still deny on rendered omp surface', () => {
  it.each(['rm -rf /', 'rm -rf ~', 'rm -rf .', 'rm -rf ..'])('%s still matches a deny entry', (command) => {
    const parsed = renderOmpConfig();
    expect(deniedSegments(parsed, command).length, `${command} lost its deny`).toBeGreaterThan(0);
  });
});

describe('case 3 — boundary strings: exact hard denies intact, near-miss owned by hook', () => {
  it('`rm -rf .` exact entry still denies; `rm -rf .foo` has no surface deny (hook owns it)', () => {
    const parsed = renderOmpConfig();
    expect(deniedSegments(parsed, 'rm -rf .').length).toBeGreaterThan(0);
    expect(deniedSegments(parsed, 'rm -rf .foo'), 'surface must not hard-deny .foo — hook adjudicates').toEqual([]);
    expect(deniedSegments(parsed, 'rm -rf ..x'), 'surface must not hard-deny ..x — hook adjudicates').toEqual([]);
  });
});

describe('case 4 — compound commands: segment-level deny semantics', () => {
  it('`yarn build && rm -rf dist` has no denied segment', () => {
    const parsed = renderOmpConfig();
    expect(deniedSegments(parsed, 'yarn build && rm -rf dist')).toEqual([]);
  });
  it('`echo ok && rm -rf ~` still hits the `rm -rf ~*` deny on the rm segment', () => {
    const parsed = renderOmpConfig();
    expect(deniedSegments(parsed, 'echo ok && rm -rf ~').length).toBeGreaterThan(0);
  });
});

describe('case 5 — claude permissions.deny set', () => {
  it('loses `Bash(rm -rf:*)`, keeps the four hard rm entries + all git/dd/mkfs/fork-bomb entries', () => {
    const settings = JSON.parse(fs.readFileSync(CLAUDE_SETTINGS, 'utf8'));
    const deny = new Set(settings.permissions?.deny ?? []);
    expect(deny.has('Bash(rm -rf:*)'), 'generic rm catch-all must be gone').toBe(false);
    for (const entry of [...HARD_RM_DENIES_CLAUDE, ...DESTRUCTIVE_DENIES_CLAUDE]) {
      expect(deny.has(entry), `missing claude deny: ${entry}`).toBe(true);
    }
  });
});
