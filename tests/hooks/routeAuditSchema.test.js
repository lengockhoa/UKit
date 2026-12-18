import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync } from 'node:child_process';
import { collectRouteOutcomes } from '../../src/diagnostics/routeOutcomes.js';

// TASK-002 (BL-003 + BL-004): route-audit rows must carry `skillIds` (<=8, from
// resolved activeSkills) + `routeFingerprint` (the shared ledger join key, equal
// to skill-router-state.json `fingerprint`), and entries evicted past the
// 40-row ring cap must spill to `route-audit.segments.jsonl` instead of being
// silently dropped. Consumers (routeOutcomes/skillAccuracy) read ring + segments
// with requestKey dedupe.

const PROJECT_ROOT = path.resolve(process.cwd());
const SKILL_ROUTER_HOOK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'hooks',
  'skill-router.sh',
);
const ROUTE_CATALOG_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'route-catalog.mjs',
);

let tmpDir;
let cacheDir;

function runHookSync({ cwd, input }) {
  return execFileSync(SKILL_ROUTER_HOOK, [], {
    cwd,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
    },
    input: JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function runHookAsync(input) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      SKILL_ROUTER_HOOK,
      [],
      {
        cwd: tmpDir,
        // The hook's 3 s fail-open deadline can fire before the audit append when 16 routers contend on a loaded
        // release host; these cases assert spill/merge completeness, not the deadline path, so lift it.
        env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, UKIT_HOOK_DEADLINE_MS: '50000' },
        timeout: 60_000,
        killSignal: 'SIGKILL',
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
    child.stdin?.end(JSON.stringify(input));
  });
}

async function createSkill(skillName) {
  const skillDir = path.join(tmpDir, '.claude', 'skills', skillName);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), `# ${skillName}\n`, 'utf8');
}

async function readAuditEntries() {
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(cacheDir, 'route-audit.json'), 'utf8'));
    return Array.isArray(parsed?.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

async function readSegmentEntries() {
  try {
    const raw = await fs.readFile(path.join(cacheDir, 'route-audit.segments.jsonl'), 'utf8');
    const rows = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line));
      } catch {
        // ignore corrupt segment lines for test-side reads
      }
    }
    return rows;
  } catch {
    return [];
  }
}

async function seedAuditEntries(count) {
  await fs.mkdir(cacheDir, { recursive: true });
  // Ring order is newest-first (mergeEntries prepends each new entry), so the
  // LAST entry in this array is the oldest and is the first spill candidate.
  const entries = Array.from({ length: count }, (_, index) => ({
    ts: Date.UTC(2026, 8, 20, 0, index),
    source: 'skill-router',
    requestKey: `route-v3:seeded-${index}`,
    taskType: 'bugfix',
    executionMode: 'local-fix',
    repeatCount: 0,
    rescueMode: null,
  }));
  await fs.writeFile(
    path.join(cacheDir, 'route-audit.json'),
    JSON.stringify({ entries }),
  );
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-audit-schema-'));
  cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index'), { recursive: true });
  await fs.copyFile(
    ROUTE_CATALOG_TEMPLATE,
    path.join(tmpDir, '.claude', 'ukit', 'index', 'route-catalog.mjs'),
  );
  await fs.copyFile(
    path.join(path.dirname(ROUTE_CATALOG_TEMPLATE), 'lane-signals.mjs'),
    path.join(tmpDir, '.claude', 'ukit', 'index', 'lane-signals.mjs'),
  );
});

afterEach(async () => {
  // The router hook spawns a detached fire-and-forget `route-task.mjs --decision-shadow` child
  // that may still be writing under tmpDir; retry so a late write cannot fail the cleanup with
  // ENOTEMPTY.
  await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('route-audit schema (BL-003)', () => {
  it('audit row carries skillIds (<=8) and the shared routeFingerprint join key', async () => {
    await createSkill('code-review');

    runHookSync({
      cwd: tmpDir,
      input: { prompt: 'review the diff and audit this change' },
    });

    const entries = await readAuditEntries();
    expect(entries.length).toBeGreaterThan(0);
    const entry = entries[0];

    // BL-003: skill-accuracy joins on skillIds; the field must exist and be
    // bounded at MAX_SKILL_IDS = 8.
    expect(Array.isArray(entry.skillIds)).toBe(true);
    expect(entry.skillIds.length).toBeGreaterThan(0);
    expect(entry.skillIds.length).toBeLessThanOrEqual(8);
    expect(entry.skillIds).toContain('code-review');
    expect(entry.skillIds.every((id) => typeof id === 'string' && id)).toBe(true);

    // The audit row's routeFingerprint must equal the ledger-visible join key:
    // execution-ledger.mjs stamps `routeFingerprint: routeState.fingerprint` —
    // the same routefp-v3:* digest the shared route state carries.
    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.fingerprint).toBeTruthy();
    expect(entry.routeFingerprint).toBe(state.fingerprint);
    expect(String(entry.routeFingerprint)).toMatch(/^routefp-v3:/);

    // Privacy invariant kept: no raw prompt text leaks into the audit row.
    expect(JSON.stringify(entries[0])).not.toContain('review the diff and audit this change');
  });
});


describe('route-audit shadow fields (BL-017)', () => {
  it('decisionShadow carries the plane stage + all nine family stages incl. the new families', async () => {
    await createSkill('code-review');
    // Real installs ship the whole .claude/ukit tree — the resolver imports
    // lib/index-core + runtime siblings, so fixtures mirror the install
    // wholesale (route-catalog.mjs lands inside the same copy).
    await fs.cp(
      path.resolve(path.dirname(ROUTE_CATALOG_TEMPLATE), '..'),
      path.join(tmpDir, '.claude', 'ukit'),
      { recursive: true },
    );
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        routing: { routeSchema: { stage: 'default' } },
        decisionPlane: { enabled: true, stage: 'shadow' },
      }),
      'utf8',
    );

    runHookSync({
      cwd: tmpDir,
      input: { prompt: 'review the diff and audit this change' },
    });

    const entries = await readAuditEntries();
    expect(entries.length).toBeGreaterThan(0);
    const decisionShadow = entries[0].decisionShadow;
    expect(decisionShadow).toBeTruthy();
    expect(decisionShadow.stage).toBe('shadow');
    expect(decisionShadow.familyStages).toBeTruthy();
    for (const family of [
      'route', 'rigor', 'resume', 'verify',
      'playbook-select', 'review-trigger', 'cross-check-depth',
      'laneDeepening', 'verificationDepth',
    ]) {
      expect(decisionShadow.familyStages[family]).toBe('shadow');
    }
    // Additive field only — the audit row itself keeps its privacy invariant.
    expect(JSON.stringify(entries[0])).not.toContain('review the diff and audit this change');
  });
});
describe('route-audit ring spill (BL-004)', () => {
  it('the 41st write keeps the ring at cap and spills exactly one row to segments', async () => {
    await createSkill('code-review');
    await seedAuditEntries(40);

    runHookSync({
      cwd: tmpDir,
      input: { prompt: 'review the diff and audit this change' },
    });

    const ring = await readAuditEntries();
    const segments = await readSegmentEntries();

    expect(ring.length).toBe(40);
    // Newest write lands at the head (mergeEntries prepends the fresh entry).
    expect(ring[0].requestKey).not.toBe('route-v3:seeded-0');
    // The oldest row (seeded-39) is evicted — spilled, not dropped.
    expect(ring.some((entry) => entry?.requestKey === 'route-v3:seeded-39')).toBe(false);
    expect(segments.length).toBe(1);
    expect(segments[0].requestKey).toBe('route-v3:seeded-39');
  });

  it('keeps every entry when 16 concurrent routers append past the cap (ring + segments + staged sidecar)', async () => {
    // Spill-under-contention: 35 seeded + 16 concurrent = 51 rows, so 11 must
    // spill to segments across merges and none may be lost.
    await createSkill('code-review');
    await seedAuditEntries(35);

    const prompts = Array.from(
      { length: 16 },
      (_, i) => `review the diff and audit this change wave-${i}`,
    );
    const results = await Promise.allSettled(prompts.map((prompt) => runHookAsync({ prompt })));
    const failures = results.filter((result) => result.status === 'rejected');
    expect(failures.map((result) => String(result.reason))).toEqual([]);

    const ring = await readAuditEntries();
    const segments = await readSegmentEntries();
    let staged = [];
    try {
      const raw = await fs.readFile(path.join(cacheDir, 'route-audit.json.unlocked.jsonl'), 'utf8');
      staged = raw.split('\n').filter(Boolean).map((line) => JSON.parse(line));
    } catch {
      // no staged residue — every entry already merged
    }

    const keys = new Set(
      [...ring, ...segments, ...staged].map((entry) => entry?.requestKey).filter(Boolean),
    );
    expect(ring.length).toBe(40);
    // 35 seeded keys + 16 concurrent route keys — the spill path loses none.
    expect(keys.size).toBe(51);
  }, 120_000);

  it('collectRouteOutcomes skips corrupt/blank segment lines and still joins valid rows', async () => {
    await fs.mkdir(cacheDir, { recursive: true });
    const segmentsPath = path.join(cacheDir, 'route-audit.segments.jsonl');
    const valid = [
      { requestKey: 'route-v3:seg-a', taskType: 'bugfix', executionMode: 'local-fix' },
      { requestKey: 'route-v3:seg-b', taskType: 'bugfix', executionMode: 'local-fix' },
      { requestKey: 'route-v3:seg-c', taskType: 'bugfix', executionMode: 'local-fix' },
    ];
    const raw = [
      '{corrupt json',
      JSON.stringify(valid[0]),
      '',
      '   ',
      JSON.stringify(valid[1]),
      '[1,2,3]',
      '"a bare string"',
      JSON.stringify(valid[2]),
    ].join('\n');
    await fs.writeFile(segmentsPath, raw);

    const ledgerDir = path.join(cacheDir, 'exec-ledger');
    await fs.mkdir(ledgerDir, { recursive: true });
    for (const [name, key] of [
      ['a.json', 'route-v3:seg-a'],
      ['b.json', 'route-v3:seg-b'],
      ['c.json', 'route-v3:seg-c'],
    ]) {
      await fs.writeFile(path.join(ledgerDir, name), JSON.stringify({ requestKey: key, writeSucceeded: true }));
    }

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.auditRowsScanned).toBe(3);
    expect(result.joined).toBe(3);
    expect(result.joinCoverage).toBe(1);
  });
});
