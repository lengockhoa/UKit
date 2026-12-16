// @test-size large
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { cloneTree } from '../helpers/fastFixture.js';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';
import { reconcileStaleContract } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const roots = [];
afterAll(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
// Golden clone: the template .claude tree is copied once; each case clones it (copy-on-write) instead of cpSync.
const golden = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-historical-golden-'));
roots.push(golden);
fs.cpSync('template_project/.claude', path.join(golden, '.claude'), { recursive: true });
fs.writeFileSync(path.join(golden, 'package.json'), '{"name":"isolated-fixture","version":"1.0.0"}');
const implementation = new Set(['exact-remediation-owner', 'native-repair-owner', 'final-fix-owner', 'intent-closure-owner', 'verified-closure-owner', 'current-task-implementation-owner']);
const fixtures = fs.readdirSync('tests/fixtures/p1').filter(name => /^round4-.*\.txt$/.test(name) && !name.endsWith('-stop.txt'));
const transformations = [
  ['original', text => text],
  ['harmless heading', text => `# Current task\n\n${text}`],
  ['quoted negative examples', text => `> Historical example: npm publish\n\n${text}\n\nHistorical example: "Restart api."`],
  ['CRLF', text => text.replace(/\r?\n/g, '\r\n')],
  ['nested markdown examples', text => `Historical examples:\n  - Restart api.\n    - Publish the package.\n\n${text}`],
  ['prohibitions before', text => `Do not publish. Do not restart api.\n\n${text}`],
  ['prohibitions after', text => `${text}\n\nDo not restart api. Do not publish.`],
];
// Async spawn: the cases are wait-bound on the router process, so they run concurrently (describe.concurrent).
function hook(root, name, payload) {
  return new Promise((resolve, reject) => {
    const child = execFile('bash', [path.join(root, '.claude/hooks', name)], {
      // This suite pins route–Stop semantics, not latency: under release-gate load the router overran its
      // 3000ms self-deadline (exit 0, no state file) on HEAD as well. Same headroom as nativePublicationRouting.
      cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, ...(name === 'skill-router.sh' ? { UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_STAGE_MS: '15000' } : {}) }, timeout: 20000, encoding: 'utf8',
    }, (error, stdout) => {
      if (error) return reject(error);
      resolve(stdout.trim() ? stdout : '{}');
    });
    // The hook may exit before reading stdin (EPIPE); exit code + stdout are still asserted, as with execFileSync.
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}
describe.concurrent('historical semantic metamorphic', () => {
it.each(fixtures.flatMap(file => transformations.map(([name, transform]) => [file, name, transform])))('%s / %s has route–Stop equivalence', async (file, name, transform) => {
  const prompt = transform(fs.readFileSync(`tests/fixtures/p1/${file}`, 'utf8'));
  const key = file.replace(/^round4-/, '').replace(/\.txt$/, '');
  const kind = implementation.has(key) ? 'CODE_IMPLEMENTATION' : 'READ_ONLY';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-historical-semantic-'));
  roots.push(root);
  cloneTree(golden, root);
  const statePath = path.join(root, '.claude/ukit/skill-router-state.json');
  await hook(root, 'skill-router.sh', { prompt, session_id: 'history' });
  // Release-gate load (load ~11 on 10 cores) can still push the router past its deadline: it then fails open
  // (exit 0, no state). That is latency, not route semantics — re-send the same prompt once.
  if (!fs.existsSync(statePath)) await hook(root, 'skill-router.sh', { prompt, session_id: 'history' });
  const state = JSON.parse(fs.readFileSync(statePath));
  const contract = state.routeSummary.executionContract;
  const reconciled = await reconcileStaleContract(root, state);
  const stop = JSON.parse(await hook(root, 'completion-gate.sh', { session_id: 'history', hook_event_name: 'Stop', stop_hook_active: false }));
  if (process.env.UKIT_SYSTEMIC_EVIDENCE) fs.appendFileSync(process.env.UKIT_SYSTEMIC_EVIDENCE, JSON.stringify({ file, transformation: name, prompt, state, reconciled, stop }) + '\n');
  expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe(kind);
  expect(contract.taskKind).toBe(kind);
  expect(reconciled.routeSummary.executionContract).toEqual(contract);
  expect(contract.completionEvidence).not.toContain('operation-verification');
  expect(contract.completionEvidence).not.toContain('release-publication');
  // v3.9 gate: an implementation contract with no evidence blocks; a read-only contract never demands a write
  // (it may still demand the verification its own contract names, e.g. hash-bound review).
  if (kind === 'READ_ONLY') expect(stop.reason || '').not.toMatch(/write-evidence/);
  else expect(stop.decision).toBe('block');
});
});
