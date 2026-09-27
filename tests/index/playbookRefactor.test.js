import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C86 TASK-021 (BL-021 / PB-U08 adopt): refactor playbook end-to-end.
//  - "rename/extract/restructure X" routes playbookId: refactor to a real
//    shipped file (no playbookLoad: missing degrade);
//  - refactor.md contract: DRAFTS §refactor body verbatim, lanes
//    [shared-edit, map-impact], ordered pin → change → re-pin → caller-sweep
//    steps, finish predicate = pin green before+after + zero legacy callers;
//  - confusable pair 7: data/schema moves route migration, never refactor;
//  - degrade: malformed frontmatter → frontmatterValid: false, route falls
//    back to mode-only with workGroup named.

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const REFACTOR_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'refactor.md');
const VERIFICATION_MAP = path.join(REAL_BUILTIN_DIR, 'verification-map.json');
const DRAFTS_DOC = path.join(REPO_ROOT, 'docs', 'pstack', 'c82', 'UKIT_PLAYBOOK_DRAFTS.md');

let tmpDir;
let homeDir;
let projectRoot;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content, 'utf8');
}

const frontmatter = (id, lanes) => `---\nid: ${id}\nlanes: ${lanes}\n---\n`;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-refactor-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// The DRAFTS doc ships every playbook body inside a ```md fence right under
// the `### <id>` heading — the shipped file must equal that body verbatim.
async function draftsPlaybookBody(sectionId) {
  const raw = await fs.readFile(DRAFTS_DOC, 'utf8');
  const match = raw.match(new RegExp(`### ${sectionId}\\n[\\s\\S]*?\`\`\`md\\n([\\s\\S]*?)\`\`\``));
  return match ? match[1] : null;
}

describe('refactor route end-to-end (BL-021)', () => {
  it.each([
    'extract the retry logic into a helper',
    'rename X to Y',
    'restructure the parser module',
  ])('case 1: "%s" routes playbookId: refactor on the real builtin dir', async (prompt) => {
    const resolution = await resolvePlaybookId({
      promptText: prompt,
      executionMode: 'shared-edit',
      projectRoot,
      homeDir,
      builtinDir: REAL_BUILTIN_DIR,
    });

    expect(resolution.playbookId).toBe('refactor');
    expect(resolution.workGroup).toBe('refactor');
    expect(resolution.path).toBe('direct');
    expect(resolution.file).toBe(REFACTOR_PLAYBOOK);
    expect(resolution.reason ?? null).not.toBe('playbook-missing');

    const route = await resolvePlaybookRoute({
      promptText: prompt,
      executionMode: 'shared-edit',
      projectRoot,
      homeDir,
      builtinDir: REAL_BUILTIN_DIR,
    });
    expect(route.playbookId).toBe('refactor');
    expect(route.path).toBe('direct');
    expect(route.playbookLoad).toBeNull();
  });

  it('case 2 (contract): refactor.md ships the DRAFTS §refactor body verbatim', async () => {
    const raw = await fs.readFile(REFACTOR_PLAYBOOK, 'utf8');
    const draft = await draftsPlaybookBody('refactor');
    expect(draft).not.toBeNull();
    expect(raw).toBe(draft);

    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: refactor');
    expect(raw).toContain('lanes: [shared-edit, map-impact]');
    // Ordered pin → stepwise change → caller sweep → re-pin → cutover, plus the
    // Reply/Ask-the-human anchors the playbook format contract requires.
    const stepLines = raw.split('\n').filter((line) => /^[1-5]\.\s/.test(line));
    expect(stepLines).toHaveLength(5);
    expect(stepLines[0]).toMatch(/pin the current behavior/i);
    expect(stepLines.some((line) => /caller/i.test(line))).toBe(true);
    expect(raw).toContain('Reply:');
    expect(raw).toContain('Ask the human');
    expect(raw.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(800);
  });

  it('case 2 (registry): refactor registers through loadRegistry with routing-row lanes', async () => {
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: REAL_BUILTIN_DIR,
    });
    const record = records.find((r) => r.playbookId === 'refactor');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['shared-edit', 'map-impact']);
    expect(record.workGroup).toBe('refactor');
  });

  it('case 3: verification-map.json ships a refactor row with pin/sweep evidence classes', async () => {
    const map = JSON.parse(await fs.readFile(VERIFICATION_MAP, 'utf8'));
    const row = map.playbooks?.refactor;
    expect(row, 'verification-map playbooks.refactor row').toBeTruthy();
    // The row's receipts name the finish predicate this playbook pins:
    // pin green before+after + a caller sweep showing zero legacy references.
    expect(row.drive).toMatch(/pin/);
    expect(row.drive).toMatch(/caller/i);
    expect(row.expected).toMatch(/pin green before\+after/i);
    expect(row.expected).toMatch(/zero legacy callers/i);
    expect(row.evidence.join(' ')).toMatch(/pin receipts/i);
    expect(row.evidence.join(' ')).toMatch(/caller sweep/i);
  });

  it('case 4 (confusable pair): "migrate the sessions table to the new schema" routes migration, not refactor', async () => {
    const resolution = await resolvePlaybookId({
      promptText: 'migrate the sessions table to the new schema',
      executionMode: 'shared-edit',
      projectRoot,
      homeDir,
      builtinDir: REAL_BUILTIN_DIR,
    });

    expect(resolution.workGroup).toBe('migration');
    expect(resolution.playbookId).not.toBe('refactor');
  });

  it('case 5 (malformed): refactor.md without lanes: marks frontmatterValid false and degrades to mode-only', async () => {
    const builtinDir = path.join(tmpDir, 'builtin-playbooks');
    await writePlaybook(builtinDir, 'refactor.md', '---\nid: refactor\n---\nbody without lanes\n');

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const malformed = records.find((r) => path.basename(r.file) === 'refactor.md');
    expect(malformed).toBeTruthy();
    expect(malformed.frontmatterValid).toBe(false);
    expect(typeof malformed.reason).toBe('string');
    expect(malformed.reason.length).toBeGreaterThan(0);

    const resolution = await resolvePlaybookId({
      promptText: 'extract the retry logic into a helper',
      executionMode: 'shared-edit',
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('refactor');
    expect(resolution.reason).toBe('playbook-missing');
    expect(resolution.lane).toBe('shared-edit');
  });

  it('case 6 (regression): "change the export format of X" does not route refactor', async () => {
    const resolution = await resolvePlaybookId({
      promptText: 'change the export format of X',
      executionMode: 'shared-edit',
      projectRoot,
      homeDir,
      builtinDir: REAL_BUILTIN_DIR,
    });

    expect(resolution.playbookId).not.toBe('refactor');
    expect(resolution.workGroup).not.toBe('refactor');
  });
});
