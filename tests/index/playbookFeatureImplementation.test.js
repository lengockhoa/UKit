import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C86 TASK-020 (BL-020 / PB-U07 merge): feature-implementation end-to-end —
// the canonical file rename off issue-implementation.md.
//  - "implement OAuth login flow" routes playbookId: feature-implementation to
//    a real shipped file (no playbookLoad: missing degrade), path: direct,
//    lanes per ARCH taxonomy row 2;
//  - feature-implementation.md contract: DRAFTS §feature-implementation body
//    verbatim, lanes [local-build, shared-edit, map-impact], ordered
//    predicate → analog → data-shape → smallest-change → verify → widen-once
//    steps, Reply/Ask-the-human anchors;
//  - confusable pair 1: a same-shape small ask still routes small-feature with
//    its fast path (escalation-trigger boundary intact);
//  - degrade: absent file → playbookLoad: missing + named workGroup; malformed
//    frontmatter → frontmatterValid: false + mode-only route.

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
  PLAYBOOK_ROUTING_TABLE,
} from '../../src/index/playbookRegistry.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const FEATURE_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'feature-implementation.md');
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
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-feature-'));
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

describe('feature-implementation route end-to-end (BL-020)', () => {
  it.each([
    'implement OAuth login flow',
    'add a public api endpoint for search',
    'build a multi-screen onboarding flow',
  ])('case 1: "%s" routes playbookId: feature-implementation on the real builtin dir', async (prompt) => {
    const resolution = await resolvePlaybookId({
      promptText: prompt,
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir: REAL_BUILTIN_DIR,
    });

    expect(resolution.playbookId).toBe('feature-implementation');
    expect(resolution.workGroup).toBe('feature-implementation');
    expect(resolution.path).toBe('direct');
    expect(resolution.file).toBe(FEATURE_PLAYBOOK);
    expect(resolution.reason ?? null).not.toBe('playbook-missing');

    const route = await resolvePlaybookRoute({
      promptText: prompt,
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir: REAL_BUILTIN_DIR,
    });
    expect(route.playbookId).toBe('feature-implementation');
    expect(route.path).toBe('direct');
    expect(route.playbookLoad).toBeNull();
  });

  it('case 1 (lanes): the routing-table row carries ARCH row-2 lanes verbatim', () => {
    const row = PLAYBOOK_ROUTING_TABLE.find((r) => r.playbookId === 'feature-implementation');
    expect(row.lanes).toEqual(['local-build', 'shared-edit', 'map-impact']);
  });

  it('case 2 (contract): feature-implementation.md ships the DRAFTS body verbatim + format anchors', async () => {
    const raw = await fs.readFile(FEATURE_PLAYBOOK, 'utf8');
    const draft = await draftsPlaybookBody('feature-implementation');
    expect(draft).not.toBeNull();
    expect(raw).toBe(draft);

    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: feature-implementation');
    expect(raw).toContain('lanes: [local-build, shared-edit, map-impact]');
    // Ordered predicate → smallest-change → verify → widen-once sequence
    // (PB-U07 merge into the renamed file).
    const stepLines = raw.split('\n').filter((line) => /^\d+\.\s/.test(line));
    expect(stepLines.length).toBeGreaterThanOrEqual(6);
    expect(stepLines[0]).toMatch(/checkable predicate/i);
    expect(stepLines.some((line) => /smallest change/i.test(line))).toBe(true);
    expect(stepLines.some((line) => /Verify against the predicate/i.test(line))).toBe(true);
    expect(stepLines.some((line) => /Widen once/i.test(line))).toBe(true);
    expect(raw).toContain('Reply:');
    expect(raw).toContain('Ask the human');
    expect(raw.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(800);
  });

  it('case 2 (registry): feature-implementation registers through loadRegistry with routing-row lanes', async () => {
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: REAL_BUILTIN_DIR,
    });
    const record = records.find((r) => r.playbookId === 'feature-implementation');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['local-build', 'shared-edit', 'map-impact']);
    expect(record.workGroup).toBe('feature-implementation');
  });

  it('case 3 (confusable pair): "create a search-list component" still routes small-feature + fastPath', async () => {
    const builtinDir = path.join(tmpDir, 'builtin-playbooks');
    await writePlaybook(builtinDir, 'small-feature.md',
      `${frontmatter('small-feature', '[local-fix, local-build]')}sf body\n`);
    const resolution = await resolvePlaybookId({
      promptText: 'create a search-list component',
      executionMode: 'local-fix',
      projectRoot,
      homeDir,
      builtinDir,
    });

    expect(resolution.playbookId).toBe('small-feature');
    expect(resolution.workGroup).toBe('small-feature');
    expect(resolution.fastPath).toBe('small-feature');
    expect(resolution.path).toBe('direct');
  });

  it('case 6 (missing file): feature-implementation.md absent degrades playbookLoad: missing', async () => {
    const builtinDir = path.join(tmpDir, 'builtin-playbooks');
    await fs.mkdir(builtinDir, { recursive: true });
    const resolution = await resolvePlaybookId({
      promptText: 'implement OAuth login flow',
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir,
    });

    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('feature-implementation');
    expect(resolution.reason).toBe('playbook-missing');
    expect(resolution.lane).toBe('local-build');

    const route = await resolvePlaybookRoute({
      promptText: 'implement OAuth login flow',
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(route.playbookLoad).toBe('missing');
    expect(route.workGroup).toBe('feature-implementation');
  });

  it('case 7 (malformed): feature-implementation.md without lanes: skips the registry and degrades to mode-only', async () => {
    const builtinDir = path.join(tmpDir, 'builtin-playbooks');
    await writePlaybook(builtinDir, 'feature-implementation.md',
      '---\nid: feature-implementation\n---\nbody without lanes\n');

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const malformed = records.find((r) => path.basename(r.file) === 'feature-implementation.md');
    expect(malformed).toBeTruthy();
    expect(malformed.frontmatterValid).toBe(false);
    expect(typeof malformed.reason).toBe('string');
    expect(malformed.reason.length).toBeGreaterThan(0);

    const resolution = await resolvePlaybookId({
      promptText: 'implement OAuth login flow',
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('feature-implementation');
    expect(resolution.reason).toBe('playbook-missing');
    expect(resolution.lane).toBe('local-build');
  });
});
