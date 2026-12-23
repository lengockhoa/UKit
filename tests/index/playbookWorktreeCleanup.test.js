import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

// C88 TASK-C88-007 (SPEC FR-007/FR-012 · CENSUS PB-U22 · RCC-01): the
// worktree-cleanup sub-playbook ships as a real builtin file — the
// workspace-hygiene tail of the session-pickup work group. The playbook body
// is the behavioral wrapper around worktree-sweep.mjs: enumerate → classify →
// gate → remove only classified-safe entries, never a blanket sweep. The
// manifest item ukit-index-worktree-sweep-script keeps BUG-C21-14 coverage
// green so `ukit install` actually copies the script.

import { loadRegistry } from '../../src/index/playbookRegistry.js';
import { resolvePlaybook } from '../../src/core/userPlaybooks.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const CLEANUP_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'worktree-cleanup.md');
const SWEEP_SCRIPT = path.join(
  REPO_ROOT, 'template_project', '.claude', 'ukit', 'index', 'worktree-sweep.mjs',
);
const MANIFEST = path.join(REPO_ROOT, 'manifests', 'platform.full.yaml');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-wtcleanup-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readShippedPlaybook() {
  return fs.readFile(CLEANUP_PLAYBOOK, 'utf8');
}

describe('case 1 (happy): file + registry contract', () => {
  it('worktree-cleanup.md exists in the real builtin dir with a valid registry record', async () => {
    expect(await fileExists(CLEANUP_PLAYBOOK)).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    const record = records.find((r) => r.file === CLEANUP_PLAYBOOK);
    expect(record).toBeTruthy();
    expect(record.playbookId).toBe('worktree-cleanup');
    expect(record.frontmatterValid).toBe(true);
    // session-pickup row lanes verbatim (SPEC FR-007).
    expect(record.lanes).toEqual(['local-fix', 'local-build']);

    const resolved = await resolvePlaybook('worktree-cleanup', { projectRoot, homeDir });
    expect(resolved).not.toBeNull();
    expect(resolved.id).toBe('worktree-cleanup');
    expect(resolved.source).toBe('builtin');
    expect(resolved.body).toMatch(/worktree/i);
  });
});

describe('case 2 (happy): gated-sweep sequence contract', () => {
  it('names enumerate → classify → gate → remove-safe-only in order, plus the script + --apply', async () => {
    const body = await readShippedPlaybook();

    const enumerateIdx = body.search(/enumerat/i);
    const classifyIdx = body.search(/classif/i);
    const gateIdx = body.search(/\bgate\b/i);
    expect(enumerateIdx).not.toBe(-1);
    expect(classifyIdx).toBeGreaterThan(enumerateIdx);
    expect(gateIdx).toBeGreaterThan(classifyIdx);
    expect(body.slice(gateIdx)).toMatch(/remove/i);

    // The machinery is named verbatim: the installed script path and both
    // modes — dry-run default and opt-in --apply.
    expect(body).toMatch(/\.claude\/ukit\/index\/worktree-sweep\.mjs/);
    expect(body).toMatch(/--apply/);
    expect(body).toMatch(/dry-?run/i);

    // Classification vocabulary from PB-U22: merged / stale / active and the
    // gate legs — no uncommitted work, no active run.
    expect(body).toMatch(/merged/i);
    expect(body).toMatch(/stale/i);
    expect(body).toMatch(/active/i);
    expect(body).toMatch(/uncommitted|dirty/i);

    // Every removal names its gate verdict — the classification list is the
    // evidence (CENSUS PB-U22 evidence requirement).
    expect(body).toMatch(/verdict/i);
    // Never a blanket sweep (CENSUS PB-U22 when-not).
    expect(body).toMatch(/blanket sweep|blanket removal|never a blanket/i);
  });
});

describe('case 3 (edge — authorization): removal is a destructive op behind the gate', () => {
  it('requires the safety gate pass AND the Ask-the-human irreversible-write posture', async () => {
    const body = await readShippedPlaybook();

    // Worktree removal destroys a checked-out tree — an irreversible write in
    // the RCC-01 posture; the playbook asks the human before applying.
    expect(body).toMatch(/irreversible/i);
    expect(body).toMatch(/Ask the human/);
    // Safe-classified entries only — skips are named, never silently removed.
    expect(body).toMatch(/safe/i);
    expect(body).toMatch(/skip/i);
  });
});

describe('case 4 (edge — capability): engine parity + Codex honesty', () => {
  it('names the git-over-Bash path and keeps Codex advisory/instruction-mediated', async () => {
    const body = await readShippedPlaybook();

    // SPEC FR-012: no connector-only step — git over Bash is the interface.
    expect(body).toMatch(/git/i);
    expect(body).toMatch(/Bash/i);
    expect(body).toMatch(/Codex/i);
    expect(body).toMatch(/advisory|instruction-mediated/i);
    expect(body).not.toMatch(/enforced/i);
  });
});

describe('case 5 (edge — empty): nothing safe is a report, not silence', () => {
  it('requires an explicit "nothing to remove" report — a sweep is never silent', async () => {
    const body = await readShippedPlaybook();
    // CENSUS PB-U22 finish condition: evidence is the classification list —
    // an empty/all-skipped result must still be reported, never silent.
    expect(body).toMatch(/nothing|no removable|empty/i);
    expect(body).toMatch(/report/i);
  });
});

describe('case 6 (regression): manifest coverage for the sweep script', () => {
  it('platform.full.yaml carries ukit-index-worktree-sweep-script resolving to the shipped file', async () => {
    const manifest = yaml.parse(await fs.readFile(MANIFEST, 'utf8'));
    const item = (manifest.items ?? []).find(
      (i) => i.id === 'ukit-index-worktree-sweep-script',
    );
    expect(item).toBeTruthy();
    expect(item.type).toBe('config');
    expect(item.sourceTemplate).toBe('.claude/ukit/index/worktree-sweep.mjs');
    expect(item.targetPath).toBe('.claude/ukit/index/worktree-sweep.mjs');
    expect(item.requires).toEqual(['ukit-runtime-scripts', 'ukit-index-kit-lib']);
    expect(item.mergeStrategy).toBe('overwrite_with_backup');
    expect(item.packs).toEqual(['core']);

    // The coverage test resolves sourceTemplate → template_project; assert the
    // target really exists so BUG-C21-14's walk keeps the file installed.
    expect(await fileExists(SWEEP_SCRIPT)).toBe(true);
  });
});
