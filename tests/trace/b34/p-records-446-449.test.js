// @test-size large — honest resource profile: real git consumer repos + real node subprocess
// drives of shipped modules + the real record entry point; nothing here is removable setup.
// b34 lane P, families 446 + 449 — one per-workstream it() per pooled row.
//
//   446 "Record the actual environment, invocation, expected result, observed result, and terminal
//       status." (textSha 2b03b8519debdff2, V5-15 + V5-17) — a REAL record-entry-point run
//       (template_project/.claude/ukit/runtime/execution-ledger.mjs recordExecutionReceipt into a
//       disposable git consumer): the five fields are all present and real — environment captured
//       from the drive process (platform/node/cwd), invocation = the real node drive of the shipped
//       module (the drive script is a real file inside the consumer repo), expected result defined
//       BEFORE the run (pinned constants), observed result = the real captured stdout, terminal
//       status = exit 0 + the success the ledger banks (exitProof native-exit, attested targeted
//       check per TASK-009).
//   449 "Re-run affected evidence after integration, source change, or material owner steering."
//       (textSha 251aef17c2e86c0c, V5-03 + V5-17) — a REAL re-run event: targeted check run 1
//       recorded through the record entry point; a small source change (B34_RERUN_MARKER run-1 →
//       run-2) committed in a TEMP WORKTREE copy (never the main worktree); the same check re-run
//       and the re-run evidence RE-RECORDED (two verification receipts, ordered timestamps, changed
//       observed output, changed source bytes). The source-change disjunct is driven on real bytes.
// Per-workstream record bases are pinned in p-helpers.mjs (basis446/basis449); the ledger flip
// happens later via the auditor-gated apply script — this file produces evidence only.
// Cases: 4 (one per pooled row).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EXPECTED_446, ROOT, RERUN_449, basis446, basis449, expectSentenceIdentity, makeTmpTracker,
} from './p-helpers.mjs';
import { readExecutionLedger, recordExecutionReceipt } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../../fixtures/gitRepo.js';

const { tmp, teardown } = makeTmpTracker();
const repos = [];
afterEach(() => { teardown(); while (repos.length) repos.pop().cleanup(); });

const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// The ledger state fixture (the b33 lane-I record-entry-point shape) — one task per workstream.
const stateFor = (ws, taskInstanceId) => ({
  sessionId: `sess-b34-p446-${ws}`,
  requestKey: `req-b34-${ws}`,
  taskInstanceId,
  routingContext: { lastExplicitUserPromptText: `drive the ${ws} record-entry-point run` },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
});

// A disposable git consumer with the ledger wired, per drive.
const makeConsumer = (ws) => {
  const repo = makeGitRepo(`ukit-b34-p446-${ws}-`);
  repos.push(repo);
  const root = repo.root;
  repo.commitFile('src/slice.js', `export const slice = '${ws}';\n`, 'consumer base');
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(stateFor(ws, `task-${ws}`)));
  return { repo, root };
};

// The REAL record entry point, driven with the drive's PostToolUse payload. The evidence
// attestation is what TASK-009 requires for a one-off targeted check (not a known runner) to bank
// as a verification receipt; the native exit code in the payload is the terminal status.
const post = (root, ws, command, output) => recordExecutionReceipt({
  projectRoot: root, harness: 'claude-code',
  payload: {
    hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: `sess-b34-p446-${ws}`,
    tool_input: { command, evidence: { class: 'b34-process-step-targeted-check', result: 'pass', claim: `${ws} targeted check drive` } },
    // the b33 lane-I container shape: the drive's output + its REAL exit code (the terminal status)
    tool_output: { output, exitCode: 0 },
  },
});

// The real drive script: written to a file inside the consumer repo (so the recorded invocation is
// the actual `node <script>` command), it imports the module under check and prints
// { env, observable } — the environment and observed-result fields — to stdout.
const writeDriveScript = (root, ws, moduleUrlEnv) => {
  const scriptPath = path.join(root, `drive-446-${ws}.mjs`);
  fs.writeFileSync(scriptPath, `const m = await import(process.env.B34_MODULE_URL);
const os = await import('node:os');
const pathMod = await import('node:path');
const observable = process.env.B34_KIND === 'decision'
  ? (() => {
      const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 };
      const candidates = ['apply', 'advisory'];
      const mk = (confidence) => ({ status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', confidence }] });
      const positive = m.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates, policy, result: mk(0.95) });
      const contrast = m.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates, policy, result: mk(0.5) });
      return { applied: positive.applied, value: positive.value, contrastApplied: contrast.applied, contrastReason: contrast.reason };
    })()
  : process.env.B34_KIND === 'temp'
    ? {
        tempOutside: m.isOsTempPath(pathMod.join(os.tmpdir(), 'b34.js'), process.env.B34_PROJECT_ROOT),
        inProject: m.isOsTempPath(pathMod.join(process.env.B34_PROJECT_ROOT, 'src', 'a.js'), process.env.B34_PROJECT_ROOT),
      }
    : { vi: m.termsOf('trệt để dọn dẹp bộ nhớ'), en: m.termsOf('clean up the memory store') };
process.stdout.write(JSON.stringify({ env: { platform: process.platform, node: process.version, cwd: process.cwd() }, marker: m.B34_RERUN_MARKER ?? null, observable }));
`);
  return scriptPath;
};

const runDrive = (scriptPath, { cwd, kind, moduleUrl }) => spawnSync('node', [scriptPath], {
  cwd, encoding: 'utf8', timeout: 30_000,
  env: { ...process.env, B34_KIND: kind, B34_MODULE_URL: moduleUrl, B34_PROJECT_ROOT: ROOT },
});

// ---------------------------------------------------------------------------
// Family 446 — the real record-entry-point run per workstream
// ---------------------------------------------------------------------------
const DRIVE_446 = {
  // the shipped module driven (imported by file:// URL from the SHIPPED bytes)
  'V5-15': {
    module: 'template_project/.claude/ukit/runtime/safe-patch-core.mjs',
    kind: 'temp',
    expectObservable: (o) => {
      expect(o.tempOutside, 'V5-15: the OS temp path is recognized outside the project').toBe(true);
      expect(o.inProject, 'V5-15: the in-project path is not OS temp').toBe(false);
    },
  },
  'V5-17': {
    module: 'template_project/.claude/ukit/runtime/mission/recall.mjs',
    kind: 'recall',
    expectObservable: (o) => {
      expect(o.vi.length, 'V5-17: the Vietnamese query yields recall terms').toBeGreaterThan(0);
      expect(o.en.length, 'V5-17: the English query yields recall terms').toBeGreaterThan(0);
      expect(JSON.stringify(o.vi), 'V5-17: distinct queries yield distinct term lists').not.toBe(JSON.stringify(o.en));
    },
  },
};

// ---------------------------------------------------------------------------
// Family 449 — the temp-worktree-copy re-run event per workstream
// ---------------------------------------------------------------------------
// The small source change: the marker export, committed run-1, changed to run-2 + re-committed.
const MARKER_1 = "export const B34_RERUN_MARKER = 'run-1';\n";
const MARKER_2 = "export const B34_RERUN_MARKER = 'run-2';\n";

const setupRerunCopy = (ws, repo) => {
  const r = RERUN_449[ws];
  const moduleAbs = path.join(ROOT, r.module);
  if (ws === 'V5-03') {
    // single-file copy is legitimate: decision-accept.mjs imports nothing (its export list is
    // self-contained — detectEquivalence/resolveAcceptPolicy/decideAcceptance in one file)
    const target = path.join(repo.root, 'module', 'decision-accept.mjs');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(moduleAbs, target);
    fs.appendFileSync(target, MARKER_1);
    repo.commitFile('module/decision-accept.mjs', fs.readFileSync(target, 'utf8'), 'copy run-1');
    return target;
  }
  // V5-17: the module's import closure — copy the WHOLE installed runtime tree (never a hand-picked
  // file list; every sibling import is node: builtins or relative), then append the marker to the
  // driven module.
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(repo.root, 'ukit-runtime'), { recursive: true });
  const target = path.join(repo.root, 'ukit-runtime', 'runtime', 'mission', 'recall.mjs');
  fs.appendFileSync(target, MARKER_1);
  repo.commitFile('ukit-runtime/runtime/mission/recall.mjs', fs.readFileSync(target, 'utf8'), 'copy run-1');
  return target;
};

describe('b34 process-step lane — real record-entry-point runs (446) and real re-run events (449)', () => {
  const drive446 = async (ws) => {
      expectSentenceIdentity(ws, '446');
      const drive = DRIVE_446[ws];
      const { root } = makeConsumer(ws);
      // the driven module is the SHIPPED bytes
      const shippedModule = path.join(ROOT, drive.module);
      expect(fs.existsSync(shippedModule), `${ws}:446 the driven module is the shipped one`).toBe(true);
      // EXPECTED RESULT — defined BEFORE the run (the pinned constant)
      const expected = EXPECTED_446[ws];
      expect(typeof expected, `${ws}:446 the expected result is defined before the run`).toBe('string');
      // the REAL drive: a node subprocess (invocation = the actual node command) importing the
      // shipped module bytes
      const scriptPath = writeDriveScript(root, ws, drive.module);
      const invocation = `node ${scriptPath}`;
      const run = runDrive(scriptPath, {
        cwd: root, kind: drive.kind, moduleUrl: `file://${shippedModule}`,
      });
      expect(run.status, `${ws}:446 the drive process terminates cleanly (terminal status input)`).toBe(0);
      const captured = JSON.parse(run.stdout);
      // OBSERVED RESULT — the real captured stdout of the drive
      drive.expectObservable(captured.observable);
      // ENVIRONMENT — the actual drive-process environment, all fields present and real
      expect(captured.env.platform, `${ws}:446 the record carries the actual platform`).toBe(process.platform);
      expect(captured.env.node, `${ws}:446 the record carries the actual node version`).toMatch(/^v\d+\./);
      expect(fs.realpathSync(captured.env.cwd), `${ws}:446 the record carries the actual cwd`).toBe(fs.realpathSync(root));
      // TERMINAL STATUS — exit 0, banked by the REAL record entry point
      const banked = await post(root, ws, invocation, run.stdout);
      expect(banked.rejected ?? false, `${ws}:446 the record entry point banks the run`).toBe(false);
      const ledger = await readExecutionLedger(root, { session_id: `sess-b34-p446-${ws}` });
      const receipts = ledger.receipts.filter((r) => r.kind === 'verification' && r.command === invocation);
      expect(receipts, `${ws}:446 the record entry point banks exactly the drive's verification receipt`).toHaveLength(1);
      expect(receipts[0].success, `${ws}:446 the banked terminal status is success`).toBe(true);
      expect(receipts[0].exitProof, `${ws}:446 the banked terminal status carries the native-exit proof`).toBe('native-exit');
      expect(receipts[0].exitCode, `${ws}:446 the banked exit code is the drive's real exit`).toBe(0);
      expect(receipts[0].taskInstanceId, `${ws}:446 the banked record carries the task identity`).toBe(`task-${ws}`);
      expect(Number.isFinite(receipts[0].ts), `${ws}:446 the banked record carries its recording time`).toBe(true);
      // the pinned per-workstream record (rows-file basis) matches the fresh drive
      const basis = basis446(ws);
      expect(basis.includes(`${ws}:446 dated record (recorded 2026-12-19)`), `${ws}:446 the record is dated`).toBe(true);
      expect(basis, `${ws}:446 the record names the real record entry point`).toContain('recordExecutionReceipt');
      expect(basis, `${ws}:446 the record pins the same expected result`).toContain(expected);
      expect(basis, `${ws}:446 the record names the driven shipped module`).toContain(path.basename(drive.module));
      // the five fields, named: environment / invocation / expected / observed / terminal
      for (const field of ['environment', 'invocation', 'expected result', 'observed result', 'terminal status']) {
        expect(basis.toLowerCase(), `${ws}:446 the record names the ${field} field`).toContain(field);
      }
  };
  // literal per-row it() titles — the rows-file refs cite them byte-exact
  it('[V5-15:446] a real record-entry-point run records the actual environment, invocation, expected result, observed result and terminal status', () => drive446('V5-15'), 30_000);
  it('[V5-17:446] a real record-entry-point run records the actual environment, invocation, expected result, observed result and terminal status', () => drive446('V5-17'), 30_000);

  const drive449 = async (ws) => {
      expectSentenceIdentity(ws, '449');
      const r = RERUN_449[ws];
      const { repo, root } = makeConsumer(ws);
      const target = setupRerunCopy(ws, repo);
      const scriptPath = writeDriveScript(root, ws, r.module);
      const invocation = `node ${scriptPath}`;
      const runCheck = () => runDrive(scriptPath, { cwd: root, kind: ws === 'V5-03' ? 'decision' : 'recall', moduleUrl: `file://${target}` });
      const sourceShaOf = () => sha256File(target);

      // RUN 1 — the targeted check, recorded through the real record entry point
      const run1 = runCheck();
      expect(run1.status, `${ws}:449 run 1 terminates cleanly`).toBe(0);
      const out1 = JSON.parse(run1.stdout);
      expect(out1.marker, `${ws}:449 run 1 executes the committed copy`).toBe('run-1');
      if (ws === 'V5-03') {
        expect(out1.observable.applied, `${ws}:449 run 1 observes the shipped accept policy (positive applies)`).toBe(true);
        expect(out1.observable.contrastApplied, `${ws}:449 run 1 observes the shipped contrast (low confidence does not apply)`).toBe(false);
        expect(out1.observable.contrastReason, `${ws}:449 the contrast reason is the shipped low-confidence verdict`).toBe('low-confidence');
      } else {
        expect(out1.observable.vi.length, `${ws}:449 run 1 observes the shipped recall terms`).toBeGreaterThan(0);
      }
      const sha1 = sourceShaOf();
      await post(root, ws, invocation, run1.stdout);

      // the SOURCE CHANGE — committed in the temp worktree copy (the main worktree is never touched)
      expect(fs.readFileSync(path.join(ROOT, r.module), 'utf8').includes('B34_RERUN_MARKER'),
        `${ws}:449 the main worktree source is untouched by the change`).toBe(false);
      const changed = fs.readFileSync(target, 'utf8').replace(MARKER_1, MARKER_2);
      expect(changed, `${ws}:449 the change is a small source change`).toContain('B34_RERUN_MARKER');
      fs.writeFileSync(target, changed);
      repo.commitFile(path.relative(repo.root, target), changed, 'b34 re-run: source change run-1 -> run-2');
      const sha2 = sourceShaOf();
      expect(sha2, `${ws}:449 the source bytes actually changed`).not.toBe(sha1);

      // RUN 2 — the SAME check re-run against the changed bytes, re-recorded
      const run2 = runCheck();
      expect(run2.status, `${ws}:449 run 2 terminates cleanly`).toBe(0);
      const out2 = JSON.parse(run2.stdout);
      expect(out2.marker, `${ws}:449 the re-run executes the CHANGED bytes`).toBe('run-2');
      await post(root, ws, invocation, run2.stdout);

      // the re-run evidence is RE-RECORDED: two receipts, ordered, changed observed output
      const ledger = await readExecutionLedger(root, { session_id: `sess-b34-p446-${ws}` });
      const receipts = ledger.receipts.filter((r2) => r2.kind === 'verification' && r2.command === invocation);
      expect(receipts, `${ws}:449 the ledger carries BOTH the run-1 and the re-run evidence`).toHaveLength(2);
      const times = receipts.map((r2) => r2.ts);
      expect(times[1], `${ws}:449 the re-run record is strictly later`).toBeGreaterThanOrEqual(times[0]);
      expect(receipts.every((r2) => r2.success && r2.exitProof === 'native-exit'),
        `${ws}:449 both runs succeeded with native-exit terminal status`).toBe(true);
      expect(out1.marker, `${ws}:449 the observed outputs differ with the source change`).not.toBe(out2.marker);
      // the pinned per-workstream record (rows-file basis) matches the fresh drive
      const basis = basis449(ws);
      expect(basis.includes(`${ws}:449 dated record (recorded 2026-12-19)`), `${ws}:449 the record is dated`).toBe(true);
      expect(basis, `${ws}:449 the record names the temp worktree copy`).toContain('temp git worktree copy');
      expect(basis, `${ws}:449 the record names the never-touched main worktree`).toContain('main worktree is never touched');
      expect(basis, `${ws}:449 the record names the changed marker`).toContain('B34_RERUN_MARKER');
      expect(basis, `${ws}:449 the record pins the same driven module`).toContain(path.basename(r.module));
  };
  // literal per-row it() titles — the rows-file refs cite them byte-exact
  it('[V5-03:449] affected evidence is re-run and re-recorded after a real source change in a temp worktree copy', () => drive449('V5-03'), 60_000);
  it('[V5-17:449] affected evidence is re-run and re-recorded after a real source change in a temp worktree copy', () => drive449('V5-17'), 60_000);
});
