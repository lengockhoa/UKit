import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C88 TASK-C88-008 (SPEC FR-008/FR-012 · CENSUS PB-U23 · RCC-01): open-pr is
// the release group's lead entry — it packages finished local work into a
// review-ready PR: order/split commits → conventional title → briefing-style
// body → `gh pr create` (forge REST over `gh api` as the trivial fallback) →
// confirm ready state. Reversible steps (branch/commit/feature-branch push/PR
// create) run autonomously; anything touching the default branch stays behind
// the RCC-01 §Land-authorization boundary.

import { loadRegistry } from '../../src/index/playbookRegistry.js';
import { resolvePlaybook } from '../../src/core/userPlaybooks.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const OPEN_PR_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'open-pr.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-open-pr-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readShippedPlaybook() {
  return fs.readFile(OPEN_PR_PLAYBOOK, 'utf8');
}

describe('case 1 (happy): file + registry contract', () => {
  it('open-pr.md exists in the real builtin dir with a valid registry record', async () => {
    expect(await fileExists(OPEN_PR_PLAYBOOK)).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    const record = records.find((r) => r.file === OPEN_PR_PLAYBOOK);
    expect(record).toBeTruthy();
    expect(record.playbookId).toBe('open-pr');
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['review-release']);

    // The shipped file resolves a body through the playbook layer — no
    // routing-table row; sub-playbooks ride the release work-group.
    const resolved = await resolvePlaybook('open-pr', { projectRoot, homeDir });
    expect(resolved).not.toBeNull();
    expect(resolved.id).toBe('open-pr');
    expect(resolved.source).toBe('builtin');
    expect(resolved.body).toMatch(/gh pr create/i);
  });
});

describe('case 2 (happy): PR-packaging sequence contract', () => {
  it('order/split commits → conventional title → briefing body → gh pr create → confirm ready', async () => {
    const raw = await readShippedPlaybook();

    // Step 1 is the territory check (wave-1 convention); the mandatory PB-U23
    // sequence is steps 2-6, in order — order/split → title → body → create →
    // confirm.
    const steps = [...raw.matchAll(/^\d+\.\s+(.+)$/gm)].map((m) => m[1]);
    expect(steps.length).toBeGreaterThanOrEqual(6);
    expect(steps[1]).toMatch(/commit/i);
    expect(steps[1]).toMatch(/order|split/i);
    expect(steps[2]).toMatch(/title/i);
    expect(steps[2]).toMatch(/conventional/i);
    expect(steps[3]).toMatch(/body/i);
    expect(steps[3]).toMatch(/brief/i);
    expect(steps[4]).toMatch(/gh pr create/i);
    expect(steps[5]).toMatch(/ready/i);

    // Evidence: the PR URL + its title/body.
    expect(raw).toMatch(/Reply:/);
    expect(raw).toMatch(/URL/i);
    expect(raw).toMatch(/title/i);
    expect(raw).toMatch(/body/i);
  });
});

describe('case 3 (edge — boundary): irreversible-write posture', () => {
  it('reversible steps run autonomously; default-branch writes stay Ask-the-human gated', async () => {
    const raw = await readShippedPlaybook();

    // RCC-01 rule 1: reversible steps are autonomous — the file must say so.
    expect(raw).toMatch(/reversible/i);
    expect(raw).toMatch(/autonomous/i);
    // Feature-branch push named as reversible.
    expect(raw).toMatch(/feature[- ]branch push|push(?:es)? (?:to )?(?:a |the )?feature branch|push.*feature/i);
    // Irreversible set named: default-branch push/merge stays gated.
    expect(raw).toMatch(/irreversible/i);
    expect(raw).toMatch(/default (?:branch)/i);
    expect(raw).toMatch(/Ask the human/);
    // RCC-01 §Land-authorization boundary cited.
    expect(raw).toMatch(/RCC-01/);
    expect(raw).toMatch(/land|merge/i);
  });
});

describe('case 4 (edge — capability): forge fallback + Codex honesty', () => {
  it('names gh pr create plus the forge-REST-over-gh-api fallback; Codex posture is advisory', async () => {
    const raw = await readShippedPlaybook();

    // The trivial RCC-01 fallback: `gh pr create`, or forge REST over `gh api`.
    expect(raw).toMatch(/gh pr create/i);
    expect(raw).toMatch(/gh api/i);
    // CLI failure honesty — never fabricate PR state.
    expect(raw).toMatch(/gh.*missing|unauthenticated|CLI failure/i);
    // Codex advisory / instruction-mediated — never "enforced".
    expect(raw).toMatch(/Codex/);
    expect(raw).toMatch(/advisory|instruction-mediated/i);
    expect(raw).not.toMatch(/Codex[^\n]*enforced/i);
  });
});

describe('case 5 (edge — when-not): not open-pr territory', () => {
  it('no finished unit of work to package, or no PR surface → re-route and stop', async () => {
    const raw = await readShippedPlaybook();
    expect(raw).toMatch(/finished|done/i);
    expect(raw).toMatch(/no PR surface|without a PR surface|no (?:pull.?request|PR) (?:surface|surface exists)/i);
    expect(raw).toMatch(/re-route|not open-pr|stop/i);
  });
});

describe('case 6 (shape): Reply + Ask the human + size cap', () => {
  it('carries the contract lines and stays ≤800 words', async () => {
    const raw = await readShippedPlaybook();
    expect(raw).toMatch(/^Reply:/m);
    expect(raw).toMatch(/^Ask the human/m);
    expect(raw).toMatch(/new task.*re-route|re-route.*new task/is);
    const words = raw.split(/\s+/).filter(Boolean).length;
    expect(words).toBeLessThanOrEqual(800);
  });
});
