import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C88 TASK-C88-002 (SPEC FR-002/FR-012 · CENSUS PB-U13 · RCC-01): the babysit
// sub-playbook ships as a real builtin file — it drives an already-open PR
// toward merge-ready (CI status, review threads, conflicts) through the
// read-state → fix → push → re-check loop. Every step is `gh`/git over Bash
// per RCC-01; the finish predicate is merge-ready, NOT merged — landing stays
// behind the RCC-01 §Land-authorization boundary and hands back.

import { loadRegistry } from '../../src/index/playbookRegistry.js';
import { resolvePlaybook } from '../../src/core/userPlaybooks.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const BABYSIT_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'babysit.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-babysit-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readShippedPlaybook() {
  return fs.readFile(BABYSIT_PLAYBOOK, 'utf8');
}

describe('case 1 (happy): file + registry contract', () => {
  it('babysit.md exists in the real builtin dir with a valid registry record', async () => {
    expect(await fileExists(BABYSIT_PLAYBOOK)).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    const record = records.find((r) => r.file === BABYSIT_PLAYBOOK);
    expect(record).toBeTruthy();
    expect(record.playbookId).toBe('babysit');
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['review-release']);

    // The shipped file resolves a body through the playbook layer — no
    // routing-table row needed; sub-playbooks ride the release work-group.
    const resolved = await resolvePlaybook('babysit', { projectRoot, homeDir });
    expect(resolved).not.toBeNull();
    expect(resolved.id).toBe('babysit');
    expect(resolved.source).toBe('builtin');
    expect(resolved.body).toMatch(/merge-ready/i);
  });
});

describe('case 2 (happy): merge-ready loop contract', () => {
  it('names the read-CI+review → fix → push → re-check loop with the gh commands verbatim', async () => {
    const body = await readShippedPlaybook();

    // The RCC-01 step-class 4 read commands are literal — the loop reads CI,
    // PR state, and review threads through `gh`.
    expect(body).toMatch(/gh pr checks/);
    expect(body).toMatch(/gh pr view/);
    expect(body).toMatch(/gh api/);
    expect(body).toMatch(/repos\/\{owner\}\/\{repo\}\/pulls\/\{/);

    // Ordered loop: read CI/review state → fix → push → re-check.
    const readIdx = body.search(/gh pr checks/);
    expect(readIdx).not.toBe(-1);
    const fixIdx = body.slice(readIdx).search(/\bfix\b/i) + readIdx;
    const pushIdx = body.slice(fixIdx).search(/git push/) + fixIdx;
    const recheckIdx = body.slice(pushIdx).search(/re-check/i) + pushIdx;
    expect(fixIdx).toBeGreaterThan(readIdx);
    expect(pushIdx).toBeGreaterThan(fixIdx);
    expect(recheckIdx).toBeGreaterThan(pushIdx);

    // Finish predicate: merge-ready = CI green + threads resolved + no
    // conflicts — all three legs named, none optional.
    expect(body).toMatch(/merge-ready/i);
    expect(body).toMatch(/CI green/i);
    expect(body).toMatch(/threads resolved/i);
    expect(body).toMatch(/conflict/i);

    // Evidence: per-round CI + review-thread snapshots (CENSUS PB-U13).
    expect(body).toMatch(/snapshot/i);
    expect(body).toMatch(/per[- ]round|each round|per round/i);
  });
});

describe('case 3 (edge — capability): gh/git fallback + Codex honesty', () => {
  it('cites RCC-01, names the gh/git-over-Bash fallback, keeps Codex advisory', async () => {
    const body = await readShippedPlaybook();

    expect(body).toMatch(/RCC-01/);
    // Every step class used (status checks + conflict/comment resolution loop)
    // is reachable via `gh`/git over Bash — the fallback row is cited.
    expect(body).toMatch(/gh\/git|git over Bash|`gh`\/git/i);
    expect(body).toMatch(/polling cadence.*manual|manual polling/i);
    // Codex enforcement wording is advisory/instruction-mediated (RCC-01
    // §Hook-free enforcement) — the file never claims a deterministic gate
    // for Codex.
    expect(body).toMatch(/advisory/i);
    expect(body).toMatch(/instruction-mediated/i);
    expect(body).not.toMatch(/enforced/i);
  });
});

describe('case 4 (edge — authorization): merge stays out of scope', () => {
  it('hands back at merge-ready; any land/merge reference cites the boundary', async () => {
    const body = await readShippedPlaybook();

    // The playbook ends at merge-ready and hands back — no auto-merge wording
    // and no merge/land commands anywhere in the file.
    expect(body).toMatch(/merge-ready/i);
    expect(body).not.toMatch(/auto-?merge/i);
    expect(body).not.toMatch(/gh pr merge/);
    expect(body).not.toMatch(/git merge/);
    // Where the merge IS mentioned, it names the RCC-01 §Land-authorization
    // boundary — the hand-off is explicit, not implied.
    expect(body).toMatch(/Land-authorization/i);
    expect(body).toMatch(/irreversible/i);
  });
});

describe('case 5 (edge — missing dep): no gh / unauthenticated', () => {
  it('requires honest CLI-failure reporting — never fabricated check state', async () => {
    const body = await readShippedPlaybook();

    // No open PR / no CI-or-review access is the when-not (CENSUS PB-U13) —
    // and `gh` failure means report the CLI failure, not a guessed CI state.
    expect(body).toMatch(/no open PR|PR is open|open PR/i);
    expect(body).toMatch(/auth/i);
    expect(body).toMatch(/never fabricat|do not fabricat|honest/i);
    expect(body).toMatch(/BLOCKED|report (?:the|it|that)/i);
  });
});
