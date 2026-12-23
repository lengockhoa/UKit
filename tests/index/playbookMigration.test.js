import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// C87 TASK-C87-029 (BL-029): migration playbook end-to-end — `no-source` group,
// UKit-side design per DRAFTS §migration (PB-U08's pin discipline is adjacent
// doctrine only, per CENSUS coverage note).
//  - "move/migrate data or schema to a new shape" routes playbookId: migration
//    on path direct to a real shipped file — no `playbookLoad: missing`;
//  - file contract: DRAFTS §migration body verbatim; id/lanes frontmatter
//    (ARCH row 10 verbatim: [shared-edit, map-impact] — the routing-row lane
//    alignment itself is TASK-C87-030's FR-009 edit); ordered steps pin →
//    define-target + rollback-path → migrate → verify-on-target →
//    rollback-demo; finish predicate is CONJUNCTIVE — target verified AND
//    rollback demonstrated; Reply:/Ask the human lines; ≤~800 words;
//  - verification-map.json ships a migration row whose receipts name
//    pin/verify/rollback evidence classes;
//  - confusable pair 7, both directions: "extract the retry logic" /
//    "rename X to Y" route refactor, never migration (!s.dataMove on the
//    refactor side holds); schema/data moves route migration — and the
//    discriminator is the dataMove SIGNAL, not the verb: "rename column
//    `uid` to `user_id` in the new schema" routes migration even though the
//    verb is refactor-shaped;
//  - malformed frontmatter (no `lanes:`) → frontmatterValid: false, registry
//    skip, route degrades mode-only.
//
// Fixture note (declared deviation vs task §Test Cases, spec-wins per handoff
// precedence): the literal prompts "move the ledger data to v2 format" and
// bare "rename column `uid` to `user_id`" claim NO row under the SPEC-frozen
// trigger set (SPEC §Backend: "lane alignment only — no trigger/discriminator
// changes"; the routing table + DATA_MOVE_RE live in TASK-C87-030's file).
// "v2 format" carries no dataMove noun so the discriminator refuses; "rename"
// alone is not in the pinned migration trigger. The task's assertion intent is
// preserved with prompts the frozen trigger actually covers — the SPEC §4
// verbatim fixture plus "move the ledger data to the new schema" and the
// rename-with-new-schema prompt — and the uncovered literals are pinned to
// the current contract below so the planner gap is visible, never silent.

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const MIGRATION_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'migration.md');
const VERIFICATION_MAP = path.join(REAL_BUILTIN_DIR, 'verification-map.json');
const DRAFTS_DOC = path.join(REPO_ROOT, 'docs', 'pstack', 'c82', 'UKIT_PLAYBOOK_DRAFTS.md');

let tmpDir;
let homeDir;
let projectRoot;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content, 'utf8');
}

function route(promptText, executionMode = 'shared-edit') {
  return resolvePlaybookRoute({
    promptText,
    executionMode,
    escalationTriggers: [],
    projectRoot,
    homeDir,
    builtinDir: REAL_BUILTIN_DIR,
  });
}

function resolve(promptText, { executionMode = 'shared-edit', builtinDir = REAL_BUILTIN_DIR } = {}) {
  return resolvePlaybookId({
    promptText,
    executionMode,
    escalationTriggers: [],
    projectRoot,
    homeDir,
    builtinDir,
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-migration-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
  await fs.mkdir(projectRoot, { recursive: true });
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

describe('case 1 (happy): migration fixtures route migration end-to-end', () => {
  for (const promptText of [
    // SPEC §4 verbatim fixture + ARCH eval fixture E-20/F-13.
    'migrate the sessions table to the new schema',
    'move the sessions data to the new schema',
    // Task §1 fixture adapted to the frozen trigger — "to v2 format" carries
    // no dataMove noun; "new schema" is the pinned trigger + discriminator cue.
    'move the ledger data to the new schema',
  ]) {
    it(`"${promptText}" → playbookId migration, path direct, file resolves`, async () => {
      const result = await route(promptText);
      expect(result.playbookId).toBe('migration');
      expect(result.workGroup).toBe('migration');
      expect(result.path).toBe('direct');
      expect(result.playbookLoad).toBeNull();

      const resolution = await resolve(promptText);
      expect(resolution.playbookId).toBe('migration');
      expect(resolution.file).toBe(MIGRATION_PLAYBOOK);
      expect(resolution.lane).toBe('shared-edit');
      await expect(fs.access(resolution.file)).resolves.toBeUndefined();
    });
  }
});

describe('case 2 (happy): playbook file contract', () => {
  it('migration.md ships the DRAFTS §migration body verbatim with the ordered contract', async () => {
    const raw = await fs.readFile(MIGRATION_PLAYBOOK, 'utf8');
    const draft = await draftsPlaybookBody('migration');
    expect(draft).not.toBeNull();
    expect(raw).toBe(draft);

    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: migration');
    expect(raw).toContain('lanes: [shared-edit, map-impact]');

    // Ordered sequence: pin current state → define target shape + rollback
    // path → migrate in verifiable steps → verify on target → demonstrate
    // rollback. The finish predicate is conjunctive: BOTH the target
    // verification AND the demonstrated rollback must land.
    const stepLines = raw.split('\n').filter((line) => /^[1-5]\.\s/.test(line));
    expect(stepLines).toHaveLength(5);
    expect(stepLines[0]).toMatch(/pin the current state/i);
    expect(stepLines[1]).toMatch(/target shape/i);
    expect(stepLines[1]).toMatch(/rollback path/i);
    expect(stepLines[2]).toMatch(/migrate in verifiable steps/i);
    expect(stepLines[3]).toMatch(/verify on the target/i);
    expect(stepLines[4]).toMatch(/demonstrate rollback/i);

    const flat = raw.replace(/\s+/g, ' ');
    const verifyIdx = flat.indexOf('Verify on the target');
    const rollbackIdx = flat.indexOf('Demonstrate rollback');
    expect(verifyIdx).toBeGreaterThanOrEqual(0);
    expect(rollbackIdx).toBeGreaterThan(verifyIdx);

    // Conjunctive finish predicate: the Reply contract names BOTH receipts —
    // target verification evidence AND the rollback demonstration (the Reply
    // line wraps in the file, so match against flattened text).
    expect(flat).toMatch(/Reply: what moved, the verification evidence on the target/i);
    expect(flat).toMatch(/the rollback demonstration/i);

    expect(raw).toContain('Reply:');
    expect(raw).toContain('Ask the human');
    expect(raw.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(800);
  });

  it('registers as playbookId migration through loadRegistry with ARCH row-10 lanes', async () => {
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: REAL_BUILTIN_DIR,
    });
    const record = records.find((r) => r.playbookId === 'migration');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    // The FILE declares ARCH row 10 verbatim; the routing-row lane list is
    // aligned to this by TASK-C87-030's FR-009 edit.
    expect(record.lanes).toEqual(['shared-edit', 'map-impact']);
    expect(record.workGroup).toBe('migration');
    expect(record.source).toBe('builtin');
  });
});

describe('case 3 (happy): verification-map migration row exists', () => {
  it('verification-map.json ships the migration row with pin/verify/rollback receipt classes', async () => {
    const map = JSON.parse(await fs.readFile(VERIFICATION_MAP, 'utf8'));
    const row = map.playbooks?.migration;
    expect(row, 'verification-map playbooks.migration row').toBeTruthy();
    expect(row.drive).toMatch(/pin/);
    expect(row.drive).toMatch(/verify on target/);
    expect(row.drive).toMatch(/rollback demo/);
    // Conjunctive expected-outcome: both halves of the finish predicate.
    expect(row.expected).toMatch(/target verified/);
    expect(row.expected).toMatch(/rollback demonstrated/);
    expect(row.evidence.join(' ')).toMatch(/migration verify/);
    expect(row.evidence.join(' ')).toMatch(/rollback receipts/);
  });
});

describe('case 4 (edge — confusable pair 7): restructures stay refactor', () => {
  it.each([
    'extract the retry logic into a helper',
    'rename X to Y',
    'restructure the parser module',
  ])('"%s" routes refactor, never migration (!s.dataMove holds)', async (promptText) => {
    const resolution = await resolve(promptText);
    expect(resolution.playbookId).toBe('refactor');
    expect(resolution.workGroup).toBe('refactor');
    expect(resolution.playbookId).not.toBe('migration');
    expect(resolution.workGroup).not.toBe('migration');
  });

  it('the pair holds the other way — data/schema moves never route refactor', async () => {
    const resolution = await resolve('migrate the sessions table to the new schema');
    expect(resolution.workGroup).toBe('migration');
    expect(resolution.playbookId).toBe('migration');
    expect(resolution.workGroup).not.toBe('refactor');
  });
});

describe('case 5 (edge — boundary): dataMove signal discriminates, not the verb', () => {
  it('"rename column `uid` to `user_id` in the new schema" routes migration on the dataMove noun', async () => {
    // Refactor-shaped verb, schema-move payload: the migration row fires on
    // `new schema` + the `column` dataMove noun; the refactor row refuses on
    // `!s.dataMove`. Verb-only discrimination would mis-route this.
    const resolution = await resolve('rename column `uid` to `user_id` in the new schema');
    expect(resolution.playbookId).toBe('migration');
    expect(resolution.workGroup).toBe('migration');
  });

  it.each([
    ['Migrate data/orders.json from the v1 shape to the v2 shape described in docs/orders-v2.md.', true],
    ['migrate the customer records to the new layout', true],
    ['migrate to vite for faster builds', false],
    ['migrate the data fetching to react-query', false],
    ['migrate package.json to pnpm', false],
  ])('stored data that changes shape is a migration, a tool switch is not: "%s"', async (promptText, isMigration) => {
    expect((await resolve(promptText)).playbookId === 'migration').toBe(isMigration);
  });

  it('a bare rename never routes migration — identical behavior is refactor', async () => {
    const resolution = await resolve('rename `uid` to `user_id`');
    expect(resolution.playbookId).toBe('refactor');
    expect(resolution.workGroup).not.toBe('migration');
  });

  it('planner-gap pins: literals needing a frozen-trigger edit claim no row (never refactor)', async () => {
    // Task §1/§5 literals the SPEC-frozen trigger set cannot reach — "v2
    // format" lacks a dataMove noun. Pinned to the current contract so a
    // future trigger edit updates this assertion explicitly, not silently.
    // It may never route refactor: pair 7's !s.dataMove still holds.
    const ledgerV2 = await resolve('move the ledger data to v2 format');
    expect(ledgerV2.playbookId).not.toBe('refactor');
    expect(ledgerV2.workGroup).not.toBe('refactor');
    expect(ledgerV2.workGroup).not.toBe('migration');
    expect(ledgerV2.reason).toBe('no-route-match');

    // The routing-orchestration trigger edit (verb+shape-noun compound —
    // "rename column", "sửa cột") is the T-030-class edit this pin
    // anticipated: a bare "rename column" now claims migration on the
    // dataMove noun instead of degrading. Still never refactor.
    const bareRenameColumn = await resolve('rename column `uid` to `user_id`');
    expect(bareRenameColumn.playbookId).toBe('migration');
    expect(bareRenameColumn.workGroup).toBe('migration');
    expect(bareRenameColumn.workGroup).not.toBe('refactor');
  });
});

describe('case 6 (edge — malformed): migration.md without lanes: degrades mode-only', () => {
  it('marks frontmatterValid false, registry skips the id, route degrades playbook-missing', async () => {
    const badBuiltin = path.join(tmpDir, 'bad-builtin');
    await writePlaybook(
      badBuiltin,
      'migration.md',
      '---\nid: migration\n---\nbody without lanes\n',
    );

    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: badBuiltin,
    });
    const malformed = records.find((r) => r.file.endsWith('migration.md'));
    expect(malformed).toBeTruthy();
    expect(malformed.frontmatterValid).toBe(false);
    expect(malformed.reason).toBe('malformed-frontmatter');
    expect(malformed.playbookId).toBeNull();
    expect(records.find((r) => r.playbookId === 'migration')).toBeUndefined();

    const resolution = await resolve('migrate the sessions table to the new schema', {
      builtinDir: badBuiltin,
    });
    // Mode-only degrade: the row resolves the group, no file, no playbookId.
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('migration');
    expect(resolution.reason).toBe('playbook-missing');
    expect(resolution.lane).toBe('shared-edit');
  });
});
