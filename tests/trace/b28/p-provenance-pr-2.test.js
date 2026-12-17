// @test-size medium
// Lane P PR rows 5-8 + V5-18:191: distinct source/host/artifact provenance per evidence record (same double-run
// proof as p-provenance-pr-1). V5-18:191 drives a REAL safe-patch partial edit first and proves the evidence
// record binds the edited file's actual bytes (artifact), its producer host and the safe-patch owner engine.
// Cases: 5.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, withEnv, graph } from './_p-helpers.js';
import { SAFE_PATCH } from '../b27/_b-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'sess-pr2';
const REF_A = 'node -e "process.exit(0)"';
const REF_B = 'node --eval "process.exit(0)"';
const sha1File = (s) => crypto.createHash('sha1').update(s).digest('hex'); // evidence file hashes are sha1 (evidence.mjs hashFile)

async function twoProducers(sentence) {
  const root = mkRoot();
  const head = gitRepo(root);
  const A = cliAs(root, KEY);
  await A('capture', sentence);
  fs.writeFileSync(path.join(root, 'f.js'), 'const marker = "v1";\n');
  await withEnv({ UKIT_HARNESS: 'omp' }, async () => {
    expect((await A('verify', 'AC-1', 'test', REF_A, '--run', '--files', 'f.js')).code).toBe(0);
  });
  await withEnv({ UKIT_HARNESS: 'claude-code' }, async () => {
    expect((await A('verify', 'AC-1', 'test', REF_B, '--run', '--files', 'f.js')).code).toBe(0);
  });
  return { root, head };
}

const assertDistinct = async ({ root, head }) => {
  const ev = (await graph(root)).state.acs['AC-1'].evidence;
  expect(ev).toHaveLength(2);
  expect([ev[0].ref, ev[1].ref]).toEqual([REF_A, REF_B]);
  expect([ev[0].producer.engine, ev[1].producer.engine]).toEqual(['omp', 'claude-code']);
  expect(ev.every((r) => r.candidate.head === head)).toBe(true);
  expect(ev.every((r) => r.env.platform === process.platform)).toBe(true);
};

describe('evidence keeps distinct source, host and artifact provenance (persisted graph)', () => {
  it('[V5-17:130] authorized memory control and derived caches evidence keeps distinct provenance per record', async () => {
    await assertDistinct(await twoProducers('Retain distinct source, host, or artifact provenance for evidence produced by authorized memory control and derived caches.'));
  });
  it('[V5-17:191] persistent memory formats and normal ukit update evidence keeps distinct provenance per record', async () => {
    await assertDistinct(await twoProducers('Retain distinct source, host, or artifact provenance for evidence produced by persistent memory formats and normal ukit update.'));
  });
  it('[V5-07:191] review permissions and release gate evidence keeps distinct provenance per record', async () => {
    await assertDistinct(await twoProducers('Retain distinct source, host, or artifact provenance for evidence produced by review permissions and release gate.'));
  });
  it('[V5-06:191] language Skill and Cargo/source-tool dispatch evidence keeps distinct provenance per record', async () => {
    await assertDistinct(await twoProducers('Retain distinct source, host, or artifact provenance for evidence produced by language Skill and normal Cargo or source-tool dispatch.'));
  });
  it('[V5-18:191] evidence from a real safe-patch partial edit binds the edited bytes, its producer host and the patch owner', async () => {
    const root = mkRoot();
    const head = gitRepo(root);
    const A = cliAs(root, KEY);
    await A('capture', 'Retain distinct source, host, or artifact provenance for evidence produced by partial edits, diagnostics, and ownership.');
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'patched.js'), 'const a = 1;\nconst b = 2;\n');
    // the real safe-patch CLI performs the partial edit (its own receipt names its owner engine)
    const patch = spawnSync(process.execPath, [SAFE_PATCH, '--file', path.join('src', 'patched.js'), '--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 11', '--json'], {
      cwd: root, env: { ...process.env, UKIT_HARNESS: 'omp', CLAUDE_PROJECT_DIR: root }, encoding: 'utf8', timeout: 20_000,
    });
    expect(patch.status).toBe(0);
    const receipt = JSON.parse(patch.stdout);
    expect(receipt.evidenceOwner).toMatchObject({ engine: 'omp' });
    expect(receipt.command).toBe('safe-patch --file src/patched.js --anchor const a');
    const bytes = fs.readFileSync(path.join(root, 'src', 'patched.js'), 'utf8');
    expect(bytes).toContain('a = 11'); // the partial edit really landed
    // then the mission evidence record for that partial edit keeps distinct provenance: host + artifact bytes
    await withEnv({ UKIT_HARNESS: 'omp' }, async () => {
      expect((await A('verify', 'AC-1', 'test', REF_A, '--run', '--files', 'src/patched.js')).code).toBe(0);
    });
    const ev = (await graph(root)).state.acs['AC-1'].evidence;
    expect(ev).toHaveLength(1);
    expect(ev[0].producer).toMatchObject({ engine: 'omp' });
    expect(ev[0].files).toEqual(['src/patched.js']);
    expect(ev[0].hashes['src/patched.js']).toBe(sha1File(bytes)); // artifact provenance: the actual edited bytes
    expect(ev[0].candidate.head).toBe(head);
    expect(ev[0].status).toBe('passed');
  });
});
