// Batch-41 lane 5, file A of 3 — V5-13 (single workstream): native replacement + performance
// tradeoffs, class=measure. Rows here: 247 pre-change crosswalk · 248 exercised areas ·
// 249 authorized scoped fixtures · 250 open-gate honesty · 251 unaffected state ·
// 252 update/resume · 253 captured candidate/host/inputs/terminal.
// Driving grammar: EXACTLY ONE it(title('NNN', SENTENCES['NNN'], 'driven: …')) per row — 7 here,
// 20 across the three lane files. Every measured number comes from the shared memoized drive in
// helpers-lane5.js: the OLD per-file JS reference and the NEW native batch each run in their OWN
// child process on the identical fixture, through the shipped comparator gates + installed prebuild.
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module is imported for
// collection only and must not register node:test cases (they drive real child processes);
// `node --test` sets NODE_TEST_CONTEXT, so registration happens on the real runner only.
import { after, describe, it } from 'node:test';
import {
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  isSaneMs,
  lane5Record,
  teardownLane5Drives,
  title,
} from './helpers-lane5.js';

const T = {
  '247': title('247', SENTENCES['247'], 'driven: capture the producer/ownership/proof crosswalk before the applied cleanup and require every proof row to carry a real measured ref'),
  '248': title('248', SENTENCES['248'], 'driven: exercise commands, runtime, hooks, adapters, generated assets and tests through real child processes, the shipped guard, the installed prebuild and the byte-guard surface'),
  '249': title('249', SENTENCES['249'], 'driven: mutate inside the authorized guard scope, inject UKIT_NATIVE=0 to observe the real declined strip op, then recover through the enabled backend'),
  '250': title('250', SENTENCES['250'], 'driven: keep the missing-baseline / empty-samples / missing-metric observations open with their exact prerequisites and refuse fingerprint-less and same-candidate verifier runs'),
  '251': title('251', SENTENCES['251'], 'driven: mutate one fixture code line and require every unaffected file to stay byte-valid and usable while the mutated file provably changes'),
  '252': title('252', SENTENCES['252'], 'driven: re-run the supported install path and let a fresh child session rebuild + reproduce every recorded digest from the continuation package alone'),
  '253': title('253', SENTENCES['253'], 'driven: capture the actual candidate fingerprint, host/environment, fixture inputs and terminal result of the real measured run before cleanup'),
};

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b41 lane5 A — V5-13 native replacement (crosswalk, exercised surfaces, fixtures, honesty, resume, capture)', () => {
    after(() => { teardownLane5Drives(); });

    it(T['247'], { timeout: 300_000 }, async () => {
      assertSentence('247', SENTENCES['247']);
      const rec = await lane5Record();
      assertRowIdentity('247', T['247'], 'lane5-a/247');
      const x = rec.crosswalk;
      if (x.capturedBeforeApply !== true) throw new Error(`the crosswalk was not captured before the applied cleanup (capturedBeforeApply=${JSON.stringify(x.capturedBeforeApply)})`);
      const own = x.ownership;
      if (!own.producer || !own.producer.includes('scripts/bench/speed-compare.mjs comparisonRecord')) throw new Error(`producer ref missing the shipped comparator: ${JSON.stringify(own.producer)}`);
      if (own.canonicalNativeOpOwner !== 'template_project/.claude/ukit/index/lib/native.mjs runNativeOp') throw new Error(`native op owner wrong: ${JSON.stringify(own.canonicalNativeOpOwner)}`);
      if (own.jsReferenceOwner !== 'template_project/.claude/ukit/index/lib/index-core.mjs stripCommentsStringAware') throw new Error(`js reference owner wrong: ${JSON.stringify(own.jsReferenceOwner)}`);
      if (own.controller !== rec.controller || own.candidateFp !== rec.candidateFp || own.commit !== rec.commit) throw new Error('crosswalk ownership does not match the real run identity');
      if (!/^[0-9a-f]{64}$/.test(own.candidateFp)) throw new Error(`candidate fingerprint is not sha256 hex: ${JSON.stringify(own.candidateFp)}`);
      if (own.nativeDiagnostic.present !== true || !own.nativeDiagnostic.ops.includes('strip')) throw new Error(`native diagnostic missing: ${JSON.stringify(own.nativeDiagnostic)}`);
      if (!Array.isArray(x.proofs) || x.proofs.length < 6) throw new Error(`crosswalk proofs missing (${x.proofs && x.proofs.length})`);
      for (const p of x.proofs) {
        if (p.status !== 'measured') throw new Error(`proof "${p.gate}" is not measured (${JSON.stringify(p.status)}) — crosswalk must not record a pass without measurement`);
        if (!p.ref || typeof p.ref !== 'string' || p.ref.length < 8) throw new Error(`proof "${p.gate}" carries no real ref (${JSON.stringify(p.ref)})`);
      }
      const names = x.proofs.map((p) => p.gate).join('|');
      for (const wanted of ['speedClaim', 'resourceClaim', 'repeatedWorkClaim', 'chooseApproach', 'optimizationGate', 'decide', 'installNativePrebuild']) {
        if (!names.includes(wanted)) throw new Error(`crosswalk missing the ${wanted} proof row (have: ${names})`);
      }
    });

    it(T['248'], { timeout: 300_000 }, async () => {
      assertSentence('248', SENTENCES['248']);
      const rec = await lane5Record();
      assertRowIdentity('248', T['248'], 'lane5-a/248');
      const ex = rec.exercised;
      if (ex.commands.childRuns < 4 || !ex.commands.driver.includes('spawnSync')) throw new Error(`commands surface not exercised through real child processes: ${JSON.stringify(ex.commands)}`);
      if (ex.commands.allMeasured !== true) throw new Error('not every child run carried a real bounded measured time');
      if (!ex.runtime.pids || ex.runtime.pids.length < 4) throw new Error(`runtime pids missing: ${JSON.stringify(ex.runtime.pids)}`);
      if (new Set(ex.runtime.pids).size !== ex.runtime.pids.length) throw new Error('child pids are not distinct — samples did not run in separate OS processes');
      if (ex.runtime.resourceRecorded !== true) throw new Error('runtime did not record real resourceUsage from every child');
      if (!(typeof ex.runtime.memoryGateWaitedMs === 'number' && ex.runtime.memoryGateWaitedMs >= 0)) throw new Error(`shipped runner memory gate result missing: ${JSON.stringify(ex.runtime.memoryGateWaitedMs)}`);
      if (ex.hooks.mutationDetected !== true || ex.hooks.scopedToAuthorizedRoots !== true || ex.hooks.changedRel !== 'inner/guarded.js') throw new Error(`hooks surface not really exercised through the shipped guard: ${JSON.stringify(ex.hooks)}`);
      if (ex.adapters.backendSource !== 'installed' || ex.adapters.stripOpReallyRan !== true) throw new Error(`adapters surface not exercised through the real native backend: ${JSON.stringify(ex.adapters)}`);
      if (!Array.isArray(ex.adapters.capabilities) || !ex.adapters.capabilities.includes('strip') || !ex.adapters.capabilities.includes('hash')) throw new Error(`handshake capabilities missing the used ops: ${JSON.stringify(ex.adapters.capabilities)}`);
      const ga = ex.generatedAssets;
      if (ga.checksumVerified !== true || ga.protocol !== 1 || !ga.binaryName) throw new Error(`generated assets not exercised through the installed prebuild: ${JSON.stringify(ga)}`);
      if (ga.platform !== `${process.platform}-${process.arch}`) throw new Error(`artifact scope not compatible with this host: ${ga.platform}`);
      for (const k of ['platform', 'protocol', 'sha256']) { if (!ga.manifestFields.includes(k)) throw new Error(`manifest field ${k} missing (have ${JSON.stringify(ga.manifestFields)})`); }
      if (ex.tests.byteGuardThrows !== true || ex.tests.sentenceEntries !== 20) throw new Error(`tests surface not exercised through the byte guard: ${JSON.stringify(ex.tests)}`);
      if (ex.fixture.files !== 24 || !String(ex.fixture.fixturePolicy).includes('os.tmpdir()')) throw new Error(`intended fixture not used: ${JSON.stringify(ex.fixture)}`);
      if (ex.policy.disabledProbe.reason !== 'disabled' || ex.policy.enabledProbe.ok !== true) throw new Error(`policy boundary not exercised through the real UKIT_NATIVE setting: ${JSON.stringify(ex.policy)}`);
    });

    it(T['249'], { timeout: 300_000 }, async () => {
      assertSentence('249', SENTENCES['249']);
      const rec = await lane5Record();
      assertRowIdentity('249', T['249'], 'lane5-a/249');
      const fx = rec.fixtures;
      if (!Array.isArray(fx.guardHit) || !fx.guardHit.some((c) => c.includes('guarded.js modified'))) throw new Error(`authorized scoped mutation not really detected by the shipped guard: ${JSON.stringify(fx.guardHit)}`);
      if (fx.guardScopedClean !== true) throw new Error('the guard reported an out-of-scope mutation — fixture scope leaked');
      const inj = fx.failureInjection;
      if (inj.backendReason !== 'disabled') throw new Error(`failure injection did not resolve with its exact reason: ${JSON.stringify(inj)}`);
      if (inj.stripAnswer !== 'null') throw new Error(`the injected-disabled backend did not really decline the strip op (stripAnswer=${JSON.stringify(inj.stripAnswer)})`);
      if (inj.env.includes('UKIT_NATIVE=0') === false) throw new Error(`injection env not recorded: ${JSON.stringify(inj.env)}`);
      const recov = fx.recovery;
      if (recov.backendOk !== true || recov.source !== 'installed' || recov.stripWorkedAgain !== true) throw new Error(`recovery after the injection did not really re-run the op: ${JSON.stringify(recov)}`);
      if (fx.tempDirsUnderTmpdir !== true) throw new Error('fixtures did not stay under os.tmpdir()');
    });

    it(T['250'], { timeout: 300_000 }, async () => {
      assertSentence('250', SENTENCES['250']);
      const rec = await lane5Record();
      assertRowIdentity('250', T['250'], 'lane5-a/250');
      if (!rec.producer.includes('native.mjs runNativeOp')) throw new Error(`caller/ownership producer ref missing: ${JSON.stringify(rec.producer)}`);
      const og = rec.openGates;
      if (og.openTimePrerequisite !== 'capture a comparable baseline for the same workload') throw new Error(`missing-baseline observation lost its exact prerequisite: ${JSON.stringify(og.openTimePrerequisite)}`);
      if (og.predictedClaimPrerequisite !== 'missing timing samples') throw new Error(`prediction-without-samples not kept open: ${JSON.stringify(og.predictedClaimPrerequisite)}`);
      if (og.openResourcePrerequisite !== 'resource usage not measured on every side: cpuSystemMs') throw new Error(`missing-metric observation lost its exact prerequisite: ${JSON.stringify(og.openResourcePrerequisite)}`);
      if (og.incompleteRecord.complete !== false || og.incompleteRecord.resourceStatus !== 'open') throw new Error(`the record carrying an open gate was not kept visibly incomplete: ${JSON.stringify(og.incompleteRecord)}`);
      if (og.incompleteRecord.prerequisite !== og.openResourcePrerequisite) throw new Error('the incomplete record does not name the exact prerequisite');
      if (!Array.isArray(og.verifierNoFpReasons) || !og.verifierNoFpReasons.includes('baseline verifier run has no candidate fingerprint')) throw new Error(`fingerprint-less verifier run not refused: ${JSON.stringify(og.verifierNoFpReasons)}`);
      if (!Array.isArray(og.sameCandidateReasons) || !og.sameCandidateReasons.includes('both runs are on the same candidate')) throw new Error(`same-candidate verifier pair not refused: ${JSON.stringify(og.sameCandidateReasons)}`);
      if (!og.reproducedMissing || og.reproducedMissing.reproduced !== false) throw new Error(`the empty re-run was not refused by the shipped reproduce gate: ${JSON.stringify(og.reproducedMissing)}`);
      if (!Array.isArray(og.partitionExcluded) || og.partitionExcluded.length !== 1 || !og.partitionExcluded[0].rationale.includes('materially different workload')) throw new Error(`out-of-scope run not excluded with its rationale: ${JSON.stringify(og.partitionExcluded)}`);
    });

    it(T['251'], { timeout: 300_000 }, async () => {
      assertSentence('251', SENTENCES['251']);
      const rec = await lane5Record();
      assertRowIdentity('251', T['251'], 'lane5-a/251');
      const dep = rec.dependencyCheck;
      if (dep.materialInputChanged !== true || !dep.mutatedRel) throw new Error(`no material input was really changed: ${JSON.stringify(dep)}`);
      if (dep.unaffectedCount !== 7) throw new Error(`unaffected file count wrong (want 7 of 8): ${JSON.stringify(dep.unaffectedCount)}`);
      if (dep.unaffectedStillValid !== true) throw new Error('valid unaffected state did NOT stay usable after the material input change');
      if (dep.unaffectedHashesUnchanged !== true) throw new Error('the unaffected recorded hashes changed — recorded state is not stable');
      if (dep.staleDetected !== true) throw new Error('the mutated file did not provably change its stripped output — check has no teeth');
    });

    it(T['252'], { timeout: 300_000 }, async () => {
      assertSentence('252', SENTENCES['252']);
      const rec = await lane5Record();
      assertRowIdentity('252', T['252'], 'lane5-a/252');
      const up = rec.updateResume;
      if (!['installed', 'unchanged'].includes(up.reinstall.status)) throw new Error(`supported update path did not re-run the install: ${JSON.stringify(up.reinstall)}`);
      if (up.reinstall.backendStillOk !== true || up.reinstall.backendSource !== 'installed' || up.reinstall.manifestStillVerified !== true) throw new Error(`ownership inventory not stable after the update path: ${JSON.stringify(up.reinstall)}`);
      const rs = up.resume;
      if (!['installed', 'unchanged'].includes(rs.installStatus)) throw new Error(`fresh session did not re-install per the recorded recipe: ${JSON.stringify(rs.installStatus)}`);
      if (rs.backendOk !== true || rs.backendSource !== 'installed') throw new Error(`fresh session backend resolution wrong: ${JSON.stringify({ ok: rs.backendOk, source: rs.backendSource })}`);
      if (!Array.isArray(rs.capabilities) || !rs.capabilities.includes('hash')) throw new Error(`fresh session handshake missing: ${JSON.stringify(rs.capabilities)}`);
      if (rs.covered !== 8) throw new Error(`fresh session did not rebuild the full tree (covered ${rs.covered} of 8)`);
      if (rs.digestsMatch !== true) throw new Error('the fresh session did NOT reproduce every recorded digest from the package alone');
      if (!isSaneMs(rs.elapsedMs)) throw new Error(`fresh session continuation time not a real bounded sample: ${JSON.stringify(rs.elapsedMs)}`);
      if (up.ownershipInventoryStable !== true) throw new Error('ownership producer ref drifted across the update/resume path');
    });

    it(T['253'], { timeout: 300_000 }, async () => {
      assertSentence('253', SENTENCES['253']);
      const rec = await lane5Record();
      assertRowIdentity('253', T['253'], 'lane5-a/253');
      const cap = rec.captured;
      if (cap.beforeCleanup !== true) throw new Error('capture not identified before cleanup');
      if (cap.candidate.fingerprint !== rec.candidateFp || cap.candidate.commit !== rec.commit) throw new Error(`captured candidate identity does not match the real run: ${JSON.stringify(cap.candidate)}`);
      if (cap.hostOrEnvironment.matchesProcess !== true || cap.hostOrEnvironment.platform !== process.platform || cap.hostOrEnvironment.arch !== process.arch || cap.hostOrEnvironment.node !== process.version) throw new Error(`captured host does not match the real process host: ${JSON.stringify(cap.hostOrEnvironment)}`);
      if (cap.inputs.files !== 24 || cap.inputs.maxBytes !== 262144 || cap.inputs.runsPerSide !== 2) throw new Error(`captured inputs wrong: ${JSON.stringify(cap.inputs)}`);
      if (JSON.stringify(cap.inputs.sides) !== JSON.stringify(['js-reference (old)', 'native-batch (new)'])) throw new Error(`captured sides wrong: ${JSON.stringify(cap.inputs.sides)}`);
      if (cap.inputs.tempRoot !== true) throw new Error('fixture inputs did not live under os.tmpdir()');
      const tr = cap.terminalResult;
      if (tr.recordComplete !== true) throw new Error(`terminal result is not the completed comparison record: ${JSON.stringify(tr)}`);
      if (!tr.chosen || !['consider-native', 'keep-js'].includes(tr.decision)) throw new Error(`terminal decision missing: ${JSON.stringify(tr)}`);
      if (tr.appliedWrites !== 6 || tr.liveRunCount !== 2) throw new Error(`terminal result counts wrong: ${JSON.stringify(tr)}`);
    });
  });
}
