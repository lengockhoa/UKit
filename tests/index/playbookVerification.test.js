import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C86 TASK-C86-025 (BL-025): verification playbook end-to-end.
//  - a check ask ("verify the fix holds") and a visual-parity ask route
//    playbookId: verification; the file loads from the real builtin dir —
//    no `playbookLoad: missing` degrade;
//  - confusable pair 6: measuring a behavior change routes skill-evaluation,
//    NOT verification (the skill-evaluation file itself ships in TASK-026);
//  - an ask that IS a check spins up no feature ceremony: path direct,
//    fastPath none, no handoff artifacts;
//  - verification.md contract: id/lanes frontmatter, run-check → verdict
//    steps incl. the PB-U10 visual-parity evidence channel, verbatim-output
//    rule, verdict honesty (inconclusive + unverified, never a fabricated
//    pass), `Reply:`/`Ask the human` lines, ≤~800 words;
//  - malformed frontmatter (no `lanes:`) → frontmatterValid: false, registry
//    skip, route degrades mode-only.

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const VERIFICATION_PLAYBOOK = path.join(BUILTIN_DIR, 'verification.md');

let tmpDir;
let homeDir;
let projectRoot;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content, 'utf8');
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-verification-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function route(promptText, executionMode = 'local-fix') {
  return resolvePlaybookRoute({
    promptText,
    executionMode,
    escalationTriggers: [],
    projectRoot,
    homeDir,
    builtinDir: BUILTIN_DIR,
  });
}

describe('check ask routes verification end-to-end', () => {
  it('"verify the save fix still holds" → playbookId verification, file loads', async () => {
    const result = await route('verify the save fix still holds');
    expect(result.playbookId).toBe('verification');
    expect(result.workGroup).toBe('verification');
    expect(result.playbookLoad).toBeNull();

    const resolution = await resolvePlaybookId({
      promptText: 'verify the save fix still holds',
      executionMode: 'local-fix',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir: BUILTIN_DIR,
    });
    expect(resolution.playbookId).toBe('verification');
    expect(resolution.file).toBe(VERIFICATION_PLAYBOOK);
    await expect(fs.access(resolution.file)).resolves.toBeUndefined();
  });

  it('routeSummary carries playbookId with no missing degrade (taskRouting)', async () => {
    const taskRoute = await deriveTaskRoute({
      rootDir: projectRoot,
      homeDir,
      promptText: 'verify the save fix still holds',
      commandText: '',
      useIndexedContext: false,
    });
    expect(taskRoute.routeSummary.playbookId).toBe('verification');
    expect(taskRoute.routeSummary.workGroup).toBe('verification');
    expect(taskRoute.routeSummary.playbookLoad ?? null).toBeNull();
  });
});

describe('visual-parity ask routes verification', () => {
  it('"check the button looks the same as the design" → verification, not a feature lane', async () => {
    const result = await route('check the button looks the same as the design');
    expect(result.playbookId).toBe('verification');
    expect(result.workGroup).toBe('verification');
    expect(result.playbookLoad).toBeNull();
    expect(result.path).toBe('direct');
  });
});

describe('confusable pair 6 — measure-a-change vs check-an-artifact', () => {
  it('"did the new routing change help?" → skill-evaluation, NOT verification', async () => {
    const result = await route('did the new routing change help?');
    expect(result.workGroup).toBe('skill-evaluation');
    expect(result.workGroup).not.toBe('verification');
    // The skill-evaluation file shipped in TASK-C86-026 — the row resolves the
    // group and loads the real playbook rather than misrouting to verification.
    expect(result.playbookId).toBe('skill-evaluation');
    expect(result.playbookLoad).toBeNull();
  });
});

describe('no feature ceremony on a check ask', () => {
  it('path direct + fastPath none — no handoff/feature ceremony', async () => {
    for (const promptText of [
      'verify the save fix still holds',
      'check the button looks the same as the design',
      'confirm the totals match the invoice',
    ]) {
      const result = await route(promptText);
      expect(result.playbookId, promptText).toBe('verification');
      expect(result.path, promptText).toBe('direct');
      expect(result.fastPath, promptText).toBe('none');
    }
  });
});

describe('verification.md contract', () => {
  let raw;
  beforeEach(async () => {
    raw = await fs.readFile(VERIFICATION_PLAYBOOK, 'utf8');
  });

  it('frontmatter carries id: verification + lanes [local-fix, review-release]', () => {
    expect(raw.startsWith('---\n')).toBe(true);
    const fenceIndex = raw.indexOf('\n---', 3);
    expect(fenceIndex).toBeGreaterThan(3);
    const metaText = raw.slice(4, fenceIndex);
    expect(metaText).toMatch(/^id:\s*verification\s*$/m);
    const lanesLine = metaText.match(/^lanes:\s*(.+)$/m);
    expect(lanesLine, 'lanes: line').not.toBeNull();
    const lanes = lanesLine[1]
      .replace(/^\[/, '').replace(/\]$/, '')
      .split(',').map((lane) => lane.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
    expect(lanes.sort()).toEqual(['local-fix', 'review-release']);
  });

  it('body runs the named check then records a pass/fail/inconclusive verdict', () => {
    const body = raw.slice(raw.indexOf('\n---', 3) + 4);
    // named check first, verdict recording after
    expect(body).toMatch(/name the check/i);
    expect(body).toMatch(/record the verdict/i);
    expect(body).toMatch(/pass, fail, or inconclusive/i);
    // verbatim-output rule
    expect(body).toMatch(/verbatim/i);
    // PB-U10 merge: the visual-parity evidence channel exists inside this
    // file — parity asks do not route a separate playbook
    expect(body).toMatch(/visual channel/i);
    expect(body).toMatch(/parity against a reference/i);
    // a failed check hands the fix to the owning group — fixing is not part
    // of verification
    expect(body).toMatch(/bug-fix|performance/);
    // ≤~800 words
    const words = body.trim().split(/\s+/).length;
    expect(words).toBeLessThanOrEqual(800);
  });


  it('verification-map row exists (C85) — run-check recipe', async () => {
    const mapRaw = await fs.readFile(path.join(BUILTIN_DIR, 'verification-map.json'), 'utf8');
    const map = JSON.parse(mapRaw);
    const rows = map.playbooks ?? map.rows ?? map;
    const row = rows.verification;
    expect(row, 'verification-map verification row').toBeDefined();
    expect(row.drive).toMatch(/run check/i);
    expect(row.expected).toMatch(/pass\/fail\/inconclusive/);
  });

  it('verdict honesty — a check that cannot run records inconclusive/unverified, never a fabricated pass', () => {
    const body = raw.slice(raw.indexOf('\n---', 3) + 4);
    expect(body).toMatch(/inconclusive/i);
    expect(body).toMatch(/unverified/i);
    expect(body).toMatch(/never fabricate/i);
  });

  it('Reply: + Ask the human lines', () => {
    expect(raw).toMatch(/^Reply:/m);
    expect(raw).toMatch(/^Ask the human/m);
  });
});

describe('malformed verification.md — missing lanes:', () => {
  it('frontmatterValid: false, registry skip, route degrades mode-only', async () => {
    const builtinDir = path.join(tmpDir, 'builtin-malformed');
    await writePlaybook(builtinDir, 'verification.md',
      '---\nid: verification\n---\nbody with no lanes declared\n');

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const record = records.find((r) => r.file.endsWith('verification.md'));
    expect(record).toBeDefined();
    expect(record.frontmatterValid).toBe(false);
    expect(record.reason).toBe('malformed-frontmatter');
    expect(records.some((r) => r.frontmatterValid && r.playbookId === 'verification')).toBe(false);

    const resolution = await resolvePlaybookId({
      promptText: 'verify the save fix still holds',
      executionMode: 'local-fix',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.reason).toBe('playbook-missing');
    expect(resolution.lane).toBe('local-fix');
    expect(resolution.path).toBe('direct');
  });
});
