import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C88 TASK-C88-005 (SPEC FR-005/FR-012 · CENSUS PB-U17 · RCC-01): the
// autopilot-full sub-playbook ships as a real builtin file — it splits a set
// of independent changes into per-unit PRs, one owner per PR, verifies each
// merge-ready, and lands each independently. The sequential worktree wave +
// `gh` per PR is the contract: parallelism is a cost optimization, not a
// correctness requirement (RCC-01 §Provider-API vs gh/git fallback). Every
// land step sits behind the RCC-01 §Land-authorization boundary — per-action,
// never carried forward; dependent/stacked units are the stacked mode of this playbook.

import { loadRegistry } from '../../src/index/playbookRegistry.js';
import { resolvePlaybook } from '../../src/core/userPlaybooks.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const AUTOPILOT_FULL_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'autopilot-full.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-autopilot-full-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readShippedPlaybook() {
  return fs.readFile(AUTOPILOT_FULL_PLAYBOOK, 'utf8');
}

describe('case 1 (happy): file + registry contract', () => {
  it('autopilot-full.md exists in the real builtin dir with a valid registry record', async () => {
    expect(await fileExists(AUTOPILOT_FULL_PLAYBOOK)).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    const record = records.find((r) => r.file === AUTOPILOT_FULL_PLAYBOOK);
    expect(record).toBeTruthy();
    expect(record.playbookId).toBe('autopilot-full');
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['review-release']);

    // The shipped file resolves a body through the playbook layer — no
    // routing-table row needed; sub-playbooks ride the release work-group.
    const resolved = await resolvePlaybook('autopilot-full', { projectRoot, homeDir });
    expect(resolved).not.toBeNull();
    expect(resolved.id).toBe('autopilot-full');
    expect(resolved.source).toBe('builtin');
    expect(resolved.body).toMatch(/independent/i);

    // Shipped-format bound: playbooks stay ≤~800 words.
    const wordCount = (await readShippedPlaybook()).split(/\s+/).filter(Boolean).length;
    expect(wordCount).toBeLessThanOrEqual(880);
  });
});

describe('case 2 (happy): split→verify→land contract', () => {
  it('names split into independent units → owner per PR → verify merge-ready → land independently, in order', async () => {
    const body = await readShippedPlaybook();

    // Mandatory sequence (CENSUS PB-U17): split into independent units →
    // assign owner per PR → verify merge-ready → land each independently.
    const splitIdx = body.search(/split[\s\S]{0,60}independent/i);
    expect(splitIdx).not.toBe(-1);
    const ownerIdx = body.slice(splitIdx).search(/owner per PR|one owner per|owner[^\n]{0,20}per PR/i) + splitIdx;
    expect(ownerIdx).toBeGreaterThan(splitIdx);
    const verifyIdx = body.slice(ownerIdx).search(/verify[^\n]{0,60}merge-ready|merge-ready/i) + ownerIdx;
    expect(verifyIdx).toBeGreaterThan(ownerIdx);
    const landIdx = body.slice(verifyIdx).search(/land[^\n]{0,60}independently|land each/i) + verifyIdx;
    expect(landIdx).toBeGreaterThan(verifyIdx);

    // Finish condition: all units landed as independent verified heads;
    // evidence is per-PR verification + land receipts.
    expect(body).toMatch(/per-PR[^\n]{0,30}verif\w*[^\n]{0,30}receipt|per-PR[^\n]{0,30}receipt|verification receipt/i);
    expect(body).toMatch(/land receipt|land[^\n]{0,20}receipt/i);
    expect(body).toMatch(/verified heads|verified head/i);
  });
});

describe('case 3 (happy): sequential-waves fallback', () => {
  it('names sequential worktree waves + gh per PR; parallelism is a cost optimization, not correctness', async () => {
    const body = await readShippedPlaybook();

    // RCC-01 §Provider-API vs gh/git fallback row (PB-U17): the connector's
    // parallel background agents fall back to sequential worktree waves —
    // the handoff pipeline's own executor-worktree pattern — plus `gh` per
    // PR. Parallelism is named a cost optimization, not a correctness
    // requirement.
    expect(body).toMatch(/sequential worktree wave|worktree wave/i);
    expect(body).toMatch(/executor worktree|handoff pipeline/i);
    expect(body).toMatch(/gh[^\n]{0,20}per PR|per PR[^\n]{0,20}gh|`gh`/i);
    expect(body).toMatch(/parallelism/i);
    expect(body).toMatch(/cost optimization/i);
    expect(body).toMatch(/not a correctness|correctness requirement/i);
  });
});

describe('case 4 (edge — boundary): single changes and mode selection', () => {
  it('sends a single change to the feature path and picks independent vs stacked mode in one step list', async () => {
    const body = await readShippedPlaybook();

    // CENSUS PB-U17 when-not: a single change → the feature path.
    expect(body).toMatch(/single[^\n]{0,80}feature|feature path/i);
    // autopilot-stack is merged in: no re-route to a separate id remains.
    expect(body).not.toMatch(/autopilot-stack/);
    // A step picks the mode; both modes are named with their discriminator.
    expect(body).toMatch(/Pick the mode/);
    expect(body).toMatch(/Independent:/);
    expect(body).toMatch(/Stacked:/);
    expect(body).toMatch(/linear order/i);
  });
});

describe('case 5 (edge — authorization): land gate', () => {
  it('every merge/land sits behind Ask the human per RCC-01 §Land-authorization; Codex stays advisory', async () => {
    const body = await readShippedPlaybook();

    expect(body).toMatch(/RCC-01/);
    expect(body).toMatch(/Land-authorization/i);
    // The irreversible-write set names merge/land AND push to default.
    expect(body).toMatch(/irreversible/i);
    expect(body).toMatch(/push[^\n]{0,30}default|default[^\n]{0,30}push/i);
    // `Ask the human` gates each land; authorization is per-action and
    // never carried forward — no auto-land wording.
    expect(body).toMatch(/Ask the human/);
    expect(body).toMatch(/per-action/i);
    expect(body).toMatch(/never carried forward/i);
    expect(body).not.toMatch(/auto-?land|automatically land|land[^\n]{0,20}without asking/i);
    // Missing authorization → BLOCKED names the boundary, no soft-fail.
    expect(body).toMatch(/BLOCKED[\s\S]{0,80}boundary|boundary[\s\S]{0,80}BLOCKED/i);
    // Codex enforcement wording is advisory/instruction-mediated (RCC-01
    // §Hook-free enforcement) — the file never claims a deterministic gate
    // for Codex.
    expect(body).toMatch(/advisory/i);
    expect(body).toMatch(/instruction-mediated/i);
    expect(body).not.toMatch(/enforced/i);
  });
});

// Folded from the retired autopilot-stack playbook (PB-U18): every stacked-mode
// safety rule is retargeted at autopilot-full.
describe('case 6 (stacked mode): order -> chain -> verify per layer -> operator lands', () => {
  it('names order the stack -> git branch chaining -> gh pr create --base -> verify -> operator, in order', async () => {
    const body = await readShippedPlaybook();

    const orderIdx = body.search(/order the stack/i);
    expect(orderIdx).not.toBe(-1);
    const chainIdx = orderIdx + body.slice(orderIdx).search(/branch/i);
    const prIdx = chainIdx + body.slice(chainIdx).search(/gh pr create --base <parent>/);
    const verifyIdx = prIdx + body.slice(prIdx).search(/verif/i);
    const operatorIdx = verifyIdx + body.slice(verifyIdx).search(/operator/i);
    expect(chainIdx).toBeGreaterThan(orderIdx);
    expect(prIdx).toBeGreaterThan(chainIdx);
    expect(verifyIdx).toBeGreaterThan(prIdx);
    expect(operatorIdx).toBeGreaterThan(verifyIdx);

    expect(body).toMatch(/gh pr create --base <parent>/);
    expect(body).toMatch(/connector-only/i);
    expect(body).toMatch(/never off the default branch/i);
    expect(body).toMatch(/verification receipt/i);
    expect(body).toMatch(/ordering record/i);
  });

  it('the agent never lands the stack; a failing layer stops the chain, named verbatim, BLOCKED', async () => {
    const body = await readShippedPlaybook();

    expect(body).toMatch(/operator/i);
    expect(body).toMatch(/never lands the stack itself/i);
    expect(body).toMatch(/ask before each one|Ask the human/i);
    expect(body).toMatch(/A model never\s+authorizes/i);
    expect(body).not.toMatch(/auto-?merge/i);

    expect(body).toMatch(/stops the chain/i);
    expect(body).toMatch(/never built\s+on an\s+unverified parent/i);
    expect(body).toMatch(/named verbatim/i);
    expect(body).toMatch(/BLOCKED/);
    expect(body).toMatch(/never[^\n]*fake green|never fabricate/i);
  });

  it('keeps the CLI-failure honesty rule and stays within the size bound', async () => {
    const raw = await readShippedPlaybook();
    expect(raw).toMatch(/report the CLI failure\s+verbatim/i);
    expect(raw).toMatch(/never fabricate/i);
    expect(raw).toMatch(/Claude Code/);
    expect(raw).toMatch(/omp/);
    expect(raw.split('\n').length).toBeLessThanOrEqual(75);
  });
});
