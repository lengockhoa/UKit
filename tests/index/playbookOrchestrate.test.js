import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C88 TASK-C88-004 (SPEC FR-004/FR-012 · CENSUS PB-U16): orchestrate ships as
// a real builtin file — a standing multi-workstream program coordinator built
// on UKit's proven file-based pattern (executor worktrees + per-task files +
// the docs/AI_HANDOFF INDEX/RUN cursor + milestone Progress entries as the
// ledger + a coordinator decision log), explicitly NOT live multi-agent
// plumbing. Finish = program-level acceptance across all workstreams +
// coordinator close-out; boundaries vs autonomous-run (one bounded goal) and
// vs a small parallel set that fits one worktree wave.

import { loadRegistry } from '../../src/index/playbookRegistry.js';
import { resolvePlaybook } from '../../src/core/userPlaybooks.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const ORCHESTRATE_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'orchestrate.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-orchestrate-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function readShippedPlaybook() {
  return fs.readFile(ORCHESTRATE_PLAYBOOK, 'utf8');
}

describe('case 1 (happy): file + registry contract', () => {
  it('orchestrate.md exists in the real builtin dir with a valid registry record', async () => {
    expect(await fileExists(ORCHESTRATE_PLAYBOOK)).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    const record = records.find((r) => r.file === ORCHESTRATE_PLAYBOOK);
    expect(record).toBeTruthy();
    expect(record.playbookId).toBe('orchestrate');
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['shared-edit', 'map-impact']);

    // The shipped file resolves a body through the playbook layer — no
    // routing-table row needed; sub-playbooks ride the autonomous-run group.
    const resolved = await resolvePlaybook('orchestrate', { projectRoot, homeDir });
    expect(resolved).not.toBeNull();
    expect(resolved.id).toBe('orchestrate');
    expect(resolved.source).toBe('builtin');
    expect(resolved.body).toMatch(/workstream/i);

    // Shipped-format bound: playbooks stay ≤~800 words.
    const wordCount = (await readShippedPlaybook()).split(/\s+/).filter(Boolean).length;
    expect(wordCount).toBeLessThanOrEqual(880);
  });
});

describe('case 2 (happy): coordinator sequence contract', () => {
  it('names decompose → assign → coordinate merges/conflicts → track → report, in order', async () => {
    const body = await readShippedPlaybook();

    const decomposeIdx = body.search(/decompose/i);
    expect(decomposeIdx).not.toBe(-1);
    const assignIdx = decomposeIdx + body.slice(decomposeIdx).search(/assign/i);
    const mergeIdx = assignIdx + body.slice(assignIdx).search(/merge/i);
    const trackIdx = mergeIdx + body.slice(mergeIdx).search(/track/i);
    const reportIdx = trackIdx + body.slice(trackIdx).search(/report/i);
    expect(assignIdx).toBeGreaterThan(decomposeIdx);
    expect(mergeIdx).toBeGreaterThan(assignIdx);
    expect(trackIdx).toBeGreaterThan(mergeIdx);
    expect(reportIdx).toBeGreaterThan(trackIdx);

    // The merge leg covers conflicts too — the seam work is named, not implied.
    expect(body).toMatch(/conflict/i);

    // Program-level finish predicate: acceptance across ALL workstreams,
    // then coordinator close-out — not a single stream's green.
    expect(body).toMatch(/program-level acceptance|acceptance across/i);
    expect(body).toMatch(/workstream/i);
    expect(body).toMatch(/close-?out/i);
  });
});

describe('case 3 (happy): file-based machinery named concretely', () => {
  it('names executor worktrees, task files, INDEX/RUN cursor, milestone Progress ledger, decision log', async () => {
    const body = await readShippedPlaybook();

    expect(body).toMatch(/executor worktree|worktree/i);
    expect(body).toMatch(/task files?|per-task files?/i);
    expect(body).toMatch(/docs\/AI_HANDOFF/);
    expect(body).toMatch(/INDEX/);
    expect(body).toMatch(/RUN/);
    expect(body).toMatch(/milestone Progress/i);
    expect(body).toMatch(/decision log/i);
  });
});

describe('case 4 (edge — boundary): not a bounded goal, not one wave', () => {
  it('excludes the single-bounded-goal case (autonomous-run) and the one-worktree-wave case', async () => {
    const body = await readShippedPlaybook();

    // vs autonomous-run: one bounded goal routes there, not here.
    expect(body).toMatch(/autonomous-run/);
    expect(body).toMatch(/bounded goal/i);
    // when-not: a small parallel task set that fits one worktree wave does
    // not need a coordinator.
    expect(body).toMatch(/worktree wave/i);
  });
});

describe('case 5 (edge — capability): file-based handoff, no live multi-agent plumbing', () => {
  it('disclaims durable background agents + cross-agent messaging on all three engines', async () => {
    const body = await readShippedPlaybook();

    // Explicit disclaimer — the file-based handoff IS the contract.
    expect(body).toMatch(/file-based (handoff|pattern)/i);
    expect(body).toMatch(/background agents?/i);
    expect(body).toMatch(/cross-agent messag/i);
    // All three engines named — parity claim, no live enforcement wording.
    expect(body).toMatch(/Claude Code/);
    expect(body).toMatch(/Codex/);
    expect(body).toMatch(/omp/);
    // Codex posture is instruction-mediated / advisory — never a live claim.
    expect(body).toMatch(/instruction-mediated/i);
    expect(body).toMatch(/advisory/i);
    expect(body).not.toMatch(/enforced|enforcing|enforcement/i);
  });
});
