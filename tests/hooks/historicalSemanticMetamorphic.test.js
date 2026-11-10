import { it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';
import { reconcileStaleContract } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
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
function hook(root, name, payload) {
  const result = spawnSync('bash', [path.join(root, '.claude/hooks', name)], {
    // This suite pins route–Stop semantics, not latency: under release-gate load the router overran its
    // 3000ms self-deadline (exit 0, no state file) on HEAD as well. Same headroom as nativePublicationRouting.
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, ...(name === 'skill-router.sh' ? { UKIT_HOOK_DEADLINE_MS: '15000' } : {}) }, input: JSON.stringify(payload), encoding: 'utf8', timeout: 20000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  return result.stdout.trim() ? result.stdout : '{}';
}
it.each(fixtures.flatMap(file => transformations.map(([name, transform]) => [file, name, transform])))('%s / %s has route–Stop equivalence', async (file, name, transform) => {
  const prompt = transform(fs.readFileSync(`tests/fixtures/p1/${file}`, 'utf8'));
  const key = file.replace(/^round4-/, '').replace(/\.txt$/, '');
  const kind = implementation.has(key) ? 'CODE_IMPLEMENTATION' : 'READ_ONLY';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-historical-semantic-'));
  roots.push(root);
  fs.cpSync('template_project/.claude', path.join(root, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"isolated-fixture","version":"1.0.0"}');
  hook(root, 'skill-router.sh', { prompt, session_id: 'history' });
  const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json')));
  const contract = state.routeSummary.executionContract;
  const reconciled = await reconcileStaleContract(root, state);
  const stop = JSON.parse(hook(root, 'completion-gate.sh', { session_id: 'history', hook_event_name: 'Stop', stop_hook_active: false }));
  if (process.env.UKIT_SYSTEMIC_EVIDENCE) fs.appendFileSync(process.env.UKIT_SYSTEMIC_EVIDENCE, JSON.stringify({ file, transformation: name, prompt, state, reconciled, stop }) + '\n');
  expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe(kind);
  expect(contract.taskKind).toBe(kind);
  expect(reconciled.routeSummary.executionContract).toEqual(contract);
  expect(contract.completionEvidence).not.toContain('operation-verification');
  expect(contract.completionEvidence).not.toContain('release-publication');
  if (kind === 'CODE_IMPLEMENTATION') {
    expect(stop.decision).toBe('block');
    expect(stop.reason).toContain('write-evidence');
  } else expect(stop.reason || '').not.toMatch(/write-evidence|operation-verification|release-publication/);
});
