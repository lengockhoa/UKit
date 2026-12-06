import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyTaskSemantics, applyTaskSemantics } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// FS-01: an audit/inventory/report prompt whose OUTPUT SPEC names fix deliverables ("Output: fix
// direction", "each: title, fix direction", "Output: fixes / fix list") was classified
// CODE_IMPLEMENTATION, so the completion gate owed write-evidence + verification-evidence for a
// read-only turn and the owner had to re-prompt. Root cause: `fix` counted as a mutation verb
// wherever it appeared, including as a NOUN inside a deliverable-spec clause, and a "Do NOT edit"
// declaration did not match when an adjective sat between "read-only" and the audit noun.
// Fix contract: inside an output/deliverable-spec clause (Output:/Report:/each:/list:/include:/
// fields:/format:...) `fix` is a deliverable noun, never a mutation order; an explicit no-edit
// declaration wins unless a separate explicit order to change code exists. A determiner object
// ("fix the bug in parser.ts") or a separate imperative clause keeps CODE_IMPLEMENTATION.
// FS-03 (suspected, refuted below): a read-only task writing only to /tmp or untracked files
// can still stop cleanly — see the FS-03 block for the evidence-backed behavior.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const SID = 'fs01-sess';
let tmp; let n = 0;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-fs01-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function route(prompt, sessionId = SID) {
  execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, '.home-empty'), USERPROFILE: path.join(tmp, '.home-empty') },
    input: JSON.stringify({ session_id: sessionId, prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
}
const rec = (tool_name, tool_input, tool_response = {}) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name, tool_input, tool_response, tool_use_id: `tu-${++n}` } });
const gate = async (state) => evaluateCompletion({ state, ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp });

// Audit/inventory/report prompts whose deliverable spec names fix ARTIFACTS: read-only.
const READ_ONLY_MATRIX = [
  ['bug probe: read-only + adjective + audit noun', 'READ-ONLY DEFECT AUDIT. Do NOT edit anything. Output: fix direction.'],
  ['bug probe: each: deliverable list', 'audit the handoff. Do not edit. each: title, fix direction.'],
  ['bug probe: minimal read-only audit', 'READ-ONLY audit. Output: fix direction.'],
  ['inventory with fix list', 'READ-ONLY inventory. No edits. Output: fixes, fix list.'],
  ['acceptance-only deliverable', 'READ-ONLY defect audit. Do not edit anything. each: title, acceptance to close.'],
  ['vietnamese inventory-only', 'Chỉ kiểm kê. Không sửa. Output: fix direction.'],
  ['vietnamese audit-only fields', 'Audit-only task. Không sửa file. Report fields: fix direction.'],
  ['existing matrix case stays read-only', 'Audit the source and propose a fix direction, but do not implement it.'],
  ['keep: fix directions deliverable', 'Audit repo. Output: fix directions'],
  ['keep: fix recommendations deliverable', 'Audit repo. Output: fix recommendations'],
  ['keep: fixes applied deliverable', 'Audit repo. Output: fixes applied'],
  ['keep: fix lists deliverable', 'Audit repo. Output: fix lists'],
  ['review then run tests is verification, not mutation', 'Review the auth module and run the tests'],
  ['investigate then run tests to confirm', 'Investigate the crash, run the tests to confirm'],
  ['push back is not a push order', 'Review PR and push back on the design'],
  ['release notes is a noun phrase', 'Audit the repo; release notes summary'],
];
// Real mutation orders keep CODE_IMPLEMENTATION even next to audit/spec wording.
const CODE_MATRIX = [
  ['audit then concrete fix order', 'Audit the module, then fix the bugs you find in parser.ts'],
  ['bare imperative fix', 'fix the bug in src/auth.js'],
  ['vietnamese imperative fix', 'Sửa lỗi đăng nhập trong src/auth.js'],
  ['implement order', 'Implement the retry logic in src/queue.js'],
  ['mixed audit-then-fix', 'audit first, then fix whatever you find'],
  ['determiner object inside output spec stays an order', 'Output: fix the bug in parser.ts'],
  ['report fix with path object', 'Report: fix src/a.js'],
  ['report fix path then and-verb continuation', 'Report: fix src/a.js and run tests'],
  ['report fix bare object', 'Report: fix parser'],
  ['report fix lint errors', 'Report: fix lint errors'],
  ['report back fix path', 'Report back: fix src/a.js'],
  ['format fix everything then report', 'Format: fix everything then report'],
  ['report fix problems found', 'Report: fix problems found'],
  ['report fix issues in src', 'Report: fix issues in src'],
  ['report fix it', 'Report: fix it'],
  ['output fix path', 'Output: fix src/a.js'],
  ['no-edit declaration then fix order', 'Do not edit tests. Fix the parser'],
  ['list changes then fix them', 'List the changes then fix them'],
  // FS-01 round-2 (B1): a deliverable noun followed by a later order verb keeps the order.
  ['B1 fix list then publish', 'Audit repo. Output: fix list, publish'],
  ['B1 fix list then release', 'Audit repo. Output: fix list, release'],
  ['B1 fix list then bare fix', 'Audit repo. Output: fix list, fix'],
  ['B1 findings then bare fix', 'Audit repo. Output: findings, fix'],
  // FS-01 round-2 (B2): a file extension dot is not a clause boundary or noun terminator.
  ['B2 fix items.ts', 'Audit repo. Output: fix items.ts'],
  ['B2 fix plan.json', 'Audit repo. Output: fix plan.json'],
  ['B2 fix list.md', 'Audit repo. Output: fix list.md'],
  ['B2 report fix findings.md', 'Report: fix findings.md'],
  // FS-01 round-2 (B3/B4): a bare report fix is an order, consistent with Output: fix.
  ['B3 report bare fix', 'Report: fix'],
  ['B4 report fix then publish next line', 'Report: fix\nrun yarn publish'],
  // FS-01 round-2b (B5): an order clause AFTER the output span (newline/semicolon separated) still
  // orders the change; the residual guard must inspect the whole request, not only the span.
  ['B5 fix lists newline then publish', 'Audit repo. Output: fix lists\npublish'],
  ['B5 fix lists newline then release', 'Audit repo. Output: fix lists\nrelease'],
  ['B5 fix lists newline then apply', 'Audit repo. Output: fix lists\napply the patch'],
  ['B5 fix lists newline then run implementation', 'Audit repo. Output: fix lists\nrun the implementation'],
  ['B5 fix lists semicolon then publish', 'Audit repo. Output: fix lists; publish'],
];
// Commit/push after a fix-noun output span: the fix is a real order carried by the same request as an
// order-verb clause, so the request is MIXED (write obligations kept) plus the native git goal. A
// deliverable-only span with a commit/push tail (no fix order) is NOT a read-only audit.
const MIXED_MATRIX = [
  ['report fix object then then-commit', 'Report: fix bugs then commit'],
  ['report fix object then comma commit', 'Report: fix auth bug, commit'],
  ['B1 fix list then commit and push', 'Audit repo. Output: fix list, commit and push'],
  ['B1 fix list then then-commit', 'Audit repo. Output: fix list, then commit'],
  ['B1 fix notes and commit', 'Audit repo. Output: fix notes, and commit'],
  ['B1 fix plan then push', 'Audit repo. Output: fix plan, push'],
  ['B1 bare fix then commit', 'Audit repo. Output: fix, commit'],
  ['B4 report fix then commit on next line', 'Report: fix\nthen commit'],
  ['B4 report fix then commit next line', 'Report: fix\ncommit the changes'],
  ['B5 fix lists newline then commit', 'Audit repo. Output: fix lists\ncommit the changes'],
  ['B5 fix lists semicolon then commit', 'Audit repo. Output: fix lists; commit'],
  ['B5 fix lists newline then push', 'Audit repo. Output: fix lists\npush'],
  ['B5 fix lists semicolon then push', 'Audit repo. Output: fix lists; push'],
];

describe('FS-01 fix-noun deliverable specs do not make an audit a mutation', () => {
  it.each(READ_ONLY_MATRIX)('READ_ONLY: %s', (_name, prompt) => {
    const semantic = classifyTaskSemantics({ promptText: prompt });
    expect(semantic.taskKind, prompt).toBe('READ_ONLY');
    const contract = applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, semantic);
    expect(contract.completionEvidence).not.toContain('write-evidence');
    expect(contract.completionEvidence).not.toContain('operation-verification');
  });

  it.each(CODE_MATRIX)('CODE_IMPLEMENTATION: %s', (_name, prompt) => {
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind, prompt).toBe('CODE_IMPLEMENTATION');
  });

  it.each(MIXED_MATRIX)('MIXED (write kept + git goal): %s', (_name, prompt) => {
    const semantic = classifyTaskSemantics({ promptText: prompt });
    expect(semantic.taskKind, prompt).toBe('MIXED');
    expect(semantic.operationGoal?.domain, prompt).toBe('git-integrity');
    expect(applyTaskSemantics({ completionEvidence: [] }, semantic).completionEvidence, prompt)
      .toEqual(expect.arrayContaining(['write-evidence', 'operation-verification']));
  });

  it.each([
    ['bug probe: read-only + adjective + audit noun', 'READ-ONLY DEFECT AUDIT. Do NOT edit anything. Output: fix direction.'],
    ['bug probe: each: deliverable list', 'audit the handoff. Do not edit. each: title, fix direction.'],
    ['vietnamese inventory-only', 'Chỉ kiểm kê. Không sửa. Output: fix direction.'],
  ])('router stamps the same verdict (%s)', (_name, prompt) => {
    const state = route(prompt);
    const kind = state.routeSummary?.executionContract?.taskKind ?? 'READ_ONLY';
    expect(kind, prompt).toBe('READ_ONLY');
    expect(state.routeSummary?.executionContract?.completionEvidence ?? []).not.toContain('write-evidence');
  });
});

describe('FS-03: read-only task writing only outside the product workspace stops cleanly', () => {
  // The scratch router does not resolve a full contract, so pin exactly what a real route stamps
  // (route-task.mjs: applyTaskSemantics(buildExecutionContract(mode), classifyTaskSemantics(...))).
  const withContract = (state, prompt) => {
    const semantic = classifyTaskSemantics({ promptText: prompt });
    return { ...state,
      routeSummary: { ...(state.routeSummary || {}), executionMode: 'local-fix',
        executionContract: applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, semantic) } };
  };
  const PROBE = 'READ-ONLY DEFECT AUDIT. Do NOT edit anything. Output: fix direction.';

  it('a /tmp report is rejected as a receipt: no write debt, impact evidence not applicable', async () => {
    const state = withContract(route(PROBE), PROBE);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    const scratch = path.join(os.tmpdir(), `ukit-fs01-report-${process.pid}.md`);
    fs.writeFileSync(scratch, '# audit notes\n');
    try {
      const r = await rec('Write', { file_path: scratch });
      if (r && r.reason === 'outside-product-workspace') {
        // receipt rejected: the ledger never saw a write, so the gate owes nothing
        const verdict = await gate(state);
        expect(verdict.continue).toBe(false);
        expect(verdict.missingEvidence ?? []).toEqual([]);
      } else {
        throw new Error('expected the /tmp write receipt to be rejected as outside-product-workspace');
      }
    } finally {
      fs.rmSync(scratch, { force: true });
    }
  });

  it('an untracked in-project scratch write keeps only impact evidence, satisfied by the audit reads', async () => {
    const state = withContract(route(PROBE), PROBE);
    await rec('Write', { file_path: path.join(tmp, 'audit-notes.md') }); // untracked scratch inside the project
    await rec('Read', { file_path: path.join(tmp, 'src', 'handoff.md') }, { content: 'x' });
    const verdict = await gate(state);
    expect(verdict.continue).toBe(false);
    expect(verdict.missingEvidence ?? []).toEqual([]);
    expect(verdict.missingEvidence ?? []).not.toContain('write-evidence');
  });

  // Boundary guard: none of the above weakens write evidence for a real mutation order.
  it('a CODE_IMPLEMENTATION audit-then-fix prompt still owes write evidence', async () => {
    const prompt = 'Audit the module, then fix the bugs you find in parser.ts';
    const state = withContract(route(prompt), prompt);
    expect(state.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    const verdict = await gate(state);
    expect(verdict.continue).toBe(true);
    expect(verdict.missingEvidence).toContain('write-evidence');
  });
});
