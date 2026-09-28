import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C88 TASK-C88-003 (SPEC FR-003/FR-012 · CENSUS PB-U14 · RCC-01): the shipping
// sub-playbook ships as a real builtin file — it picks up where babysit ends
// (merge-ready) and lands a verified contiguous stack in order. Every land
// step sits behind the RCC-01 §Land-authorization boundary: merge/land to the
// default branch and push-to-default are irreversible writes, authorization
// is per-action and never carried forward, and BLOCKED names the boundary
// instead of soft-failing. Fallback land = `gh pr merge`/`git merge` + push.

import { loadRegistry } from '../../src/index/playbookRegistry.js';
import { resolvePlaybook } from '../../src/core/userPlaybooks.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const SHIPPING_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'shipping.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-shipping-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readShippedPlaybook() {
  return fs.readFile(SHIPPING_PLAYBOOK, 'utf8');
}

describe('case 1 (happy): file + registry contract', () => {
  it('shipping.md exists in the real builtin dir with a valid registry record', async () => {
    expect(await fileExists(SHIPPING_PLAYBOOK)).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    const record = records.find((r) => r.file === SHIPPING_PLAYBOOK);
    expect(record).toBeTruthy();
    expect(record.playbookId).toBe('shipping');
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['review-release']);

    // The shipped file resolves a body through the playbook layer — no
    // routing-table row needed; sub-playbooks ride the release work-group.
    const resolved = await resolvePlaybook('shipping', { projectRoot, homeDir });
    expect(resolved).not.toBeNull();
    expect(resolved.id).toBe('shipping');
    expect(resolved.source).toBe('builtin');
    expect(resolved.body).toMatch(/land/i);
  });
});

describe('case 2 (happy): verify-then-land contract', () => {
  it('names verify each unit → contiguity → land in order → final head, in that order', async () => {
    const body = await readShippedPlaybook();

    // Mandatory sequence (CENSUS PB-U14): independent per-unit verification →
    // stack contiguity confirmation → land in order → final-head confirmation.
    const verifyIdx = body.search(/verify each unit|each unit[^\n]*verif|verif[^\n]*each unit/i);
    expect(verifyIdx).not.toBe(-1);
    const contigIdx = body.slice(verifyIdx).search(/contiguity/i) + verifyIdx;
    expect(contigIdx).toBeGreaterThan(verifyIdx);
    const landIdx = body.slice(contigIdx).search(/land in order/i) + contigIdx;
    expect(landIdx).toBeGreaterThan(contigIdx);
    const headIdx = body.slice(landIdx).search(/final[- ]head|final head/i) + landIdx;
    expect(headIdx).toBeGreaterThan(landIdx);

    // Finish condition: head contains all intended changes; evidence is
    // per-unit verification receipts + final-head confirmation.
    expect(body).toMatch(/per-unit verif\w* receipt|per-unit[^\n]*receipt|verification receipt/i);
    expect(body).toMatch(/head/i);
  });
});

describe('case 3 (edge — authorization): land-authorization gate', () => {
  it('cites RCC-01 §Land-authorization; merge/land + push-to-default are Ask-the-human gated, per-action', async () => {
    const body = await readShippedPlaybook();

    expect(body).toMatch(/RCC-01/);
    expect(body).toMatch(/Land-authorization/i);
    // The irreversible-write set names merge/land AND push to default.
    expect(body).toMatch(/irreversible/i);
    expect(body).toMatch(/push[^\n]{0,30}default|default[^\n]{0,30}push/i);
    expect(body).toMatch(/merge|land/i);
    // `Ask the human` is part of the contract at each irreversible write;
    // authorization is per-action and never carried forward.
    expect(body).toMatch(/Ask the human/);
    expect(body).toMatch(/per-action/i);
    expect(body).toMatch(/never carried forward/i);
    // Missing authorization → BLOCKED names the boundary, no soft-fail.
    expect(body).toMatch(/BLOCKED[\s\S]{0,80}boundary|boundary[\s\S]{0,80}BLOCKED/i);
  });
});

describe('case 4 (edge — ordering): non-contiguous / unverified unit', () => {
  it('requires skip-or-stop on a failed or non-contiguous unit — never land unverified', async () => {
    const body = await readShippedPlaybook();

    // A unit that fails verification is skipped or stops the stack — it is
    // never landed unverified.
    expect(body).toMatch(/fail[^\n]*verif|verif[^\n]*fail/i);
    expect(body).toMatch(/\bskip\b|\bstop\b/i);
    expect(body).toMatch(/never land/i);
    // A break in contiguity stops the chain before the gap.
    expect(body).toMatch(/contiguity|contiguous/i);
  });
});

describe('case 5 (edge — capability): gh/git fallback + Codex honesty', () => {
  it('names gh pr merge / git merge + push as the fallback; Codex stays advisory', async () => {
    const body = await readShippedPlaybook();

    // No connector-only step: the land step falls back to `gh pr merge` /
    // `git merge` + `git push` over Bash (RCC-01 §Provider-API fallback row).
    expect(body).toMatch(/gh pr merge/);
    expect(body).toMatch(/git merge/);
    expect(body).toMatch(/git push|push\b/i);
    expect(body).toMatch(/fallback/i);
    // Codex enforcement wording is advisory/instruction-mediated (RCC-01
    // §Hook-free enforcement) — the file never claims a deterministic gate
    // for Codex.
    expect(body).toMatch(/advisory/i);
    expect(body).toMatch(/instruction-mediated/i);
    expect(body).not.toMatch(/enforced/i);
  });
});
