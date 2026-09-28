import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C88 TASK-C88-006 (SPEC FR-006/FR-012 · CENSUS PB-U18): autopilot-stack ships
// as a real builtin file — build + verify each layer of a linear stacked-PR
// series on one base branch, then hand to the operator for review/land. The
// strongest gate in the release cluster: the playbook's own finish predicate
// stops at "stack fully built and verified; operator lands" — the agent never
// lands the stack itself (RCC-01 §Land-authorization boundary). Stack
// metadata rides explicit git branch chaining + `gh pr create --base
// <parent>` (RCC-01 §Provider-API fallback — no connector-only step).

import { loadRegistry } from '../../src/index/playbookRegistry.js';
import { resolvePlaybook } from '../../src/core/userPlaybooks.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const AUTOPILOT_STACK_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'autopilot-stack.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-autopilot-stack-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readShippedPlaybook() {
  return fs.readFile(AUTOPILOT_STACK_PLAYBOOK, 'utf8');
}

describe('case 1 (happy): file + registry contract', () => {
  it('autopilot-stack.md exists in the real builtin dir with a valid registry record', async () => {
    expect(await fileExists(AUTOPILOT_STACK_PLAYBOOK)).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    const record = records.find((r) => r.file === AUTOPILOT_STACK_PLAYBOOK);
    expect(record).toBeTruthy();
    expect(record.playbookId).toBe('autopilot-stack');
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['review-release']);

    // The shipped file resolves a body through the playbook layer — no
    // routing-table row needed; sub-playbooks ride the release work-group.
    const resolved = await resolvePlaybook('autopilot-stack', { projectRoot, homeDir });
    expect(resolved).not.toBeNull();
    expect(resolved.id).toBe('autopilot-stack');
    expect(resolved.source).toBe('builtin');
    expect(resolved.body).toMatch(/stack/i);

    // Shipped-format bound: playbooks stay ≤~800 words.
    const wordCount = (await readShippedPlaybook()).split(/\s+/).filter(Boolean).length;
    expect(wordCount).toBeLessThanOrEqual(880);
  });
});

describe('case 2 (happy): stack-build contract', () => {
  it('names order → git branch chaining → gh pr create --base → build+verify per layer → operator, in order', async () => {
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

    // Verbatim fallback posture (RCC-01 §Provider-API vs gh/git fallback):
    // stack metadata via explicit git, no connector-only step.
    expect(body).toMatch(/gh pr create --base <parent>/);
    expect(body).toMatch(/connector-only/i);

    // Evidence: per-layer verification receipts + stack ordering record.
    expect(body).toMatch(/per-layer verification receipts?|verification receipt/i);
    expect(body).toMatch(/ordering record/i);
  });
});

describe('case 3 (edge — authorization): the operator lands, not the agent', () => {
  it('gates agent-initiated merges behind Ask the human per RCC-01 §Land-authorization — no auto-merge', async () => {
    const body = await readShippedPlaybook();

    // Operator reviews/lands; the agent never lands the stack itself.
    expect(body).toMatch(/operator/i);
    expect(body).toMatch(/Land-authorization/);
    expect(body).toMatch(/Ask the human/);
    // The boundary is named honestly — agent-side land steps are gated, and
    // a model never authorizes.
    expect(body).toMatch(/never lands?|never land/i);
    expect(body).not.toMatch(/auto-?merge/i);
  });
});

describe('case 4 (edge — boundary): independent changes re-route', () => {
  it('sends non-stacked independent changes to autopilot-full and single changes to the feature path', async () => {
    const body = await readShippedPlaybook();

    expect(body).toMatch(/autopilot-full/);
    expect(body).toMatch(/independent/i);
    expect(body).toMatch(/single changes?|single change/i);
    // The stack asks for a linear order — that is the discriminator.
    expect(body).toMatch(/linear|order/i);
  });
});

describe('case 5 (edge — ordering): mid-stack verification failure stops the chain', () => {
  it('requires stopping at the failing layer — later layers never build on an unverified parent', async () => {
    const body = await readShippedPlaybook();

    expect(body).toMatch(/stop|fail/i);
    expect(body).toMatch(/unverified|never build|build on/i);
    expect(body).toMatch(/parent/i);
    // Honest BLOCKED naming — the failing layer is reported verbatim.
    expect(body).toMatch(/BLOCKED/i);
  });
});

describe('case 6 (happy — honesty/engine parity): Codex advisory posture, gh/git everywhere', () => {
  it('names all three engines; Codex gate is advisory/instruction-mediated, never enforced', async () => {
    const body = await readShippedPlaybook();

    expect(body).toMatch(/Claude Code/);
    expect(body).toMatch(/Codex/);
    expect(body).toMatch(/omp/);
    expect(body).toMatch(/advisory/i);
    expect(body).toMatch(/instruction-mediated/i);
    // BL-008/FR-012: "enforced" is reserved for hosts with a real gate —
    // never claimed for the advisory path (the §Hook-free enforcement cite
    // is the section name, not a claim).
    expect(body).not.toMatch(/\benforced\b/i);
    // Every step class reaches via gh/git over Bash — no connector-only step.
    expect(body).toMatch(/gh/);
    expect(body).toMatch(/git/);
    // Reply contract: receipts + ordering record + terminal state.
    expect(body).toMatch(/Reply:/);
  });
});
