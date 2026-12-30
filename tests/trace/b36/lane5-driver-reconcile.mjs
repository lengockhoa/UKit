// b36 lane 5 driver — V5-10:094 measured primitive comparison for operation-effect reconciliation
// with no false completion. Standalone child process:
//   node lane5-driver-reconcile.mjs          (L5_SIDE=baseline|candidate in the environment)
// Prints exactly ONE JSON line: {driver, side, samplesMs, countsPerSample, resource, opRef,
// parityOk, mismatchCount, actionFacts, closure, samples}.
//
// Two reconcile primitives over ONE real mission plan holding two unreceipted tag intents (one
// whose tag EXISTS at the git destination, one that does not) plus an already-served registry
// version:
//   baseline  — reconcile WITHOUT a destination: the uncertain mutations stay uncertain and the
//               advice keeps the legacy `success|absent — never replay blindly` text.
//   candidate — reconcile WITH the real destination consult (probeGitDestination over a real
//               fixture checkout): the advice names what the destination SHOWS / LACKS.
// Both sides must keep every mutation unknown (no false completion), and the mission must stay
// not-closable with its open-intent items — checked through the real closureCheck.
import { performance } from 'node:perf_hooks';

import {
  boundRunEvidence,
  makeGitProject,
  makeTmpTracker,
  missionCleanRoots,
  missionFeed,
  missionSetup,
} from './lane5-helpers.mjs';
import {
  destinationFromProject,
  intendMutation,
  reconcile,
  readPlan,
  setCandidate,
  setPlan,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { captureResource } from '../../../scripts/bench/speed-compare.mjs';

const side = process.env.L5_SIDE;
if (side !== 'baseline' && side !== 'candidate') {
  console.error('L5_SIDE must be baseline or candidate');
  process.exit(2);
}

const R = 15; // timed reconcile samples
const CAND = 'b'.repeat(64);

const fail = (msg) => { console.error(`lane5-driver-reconcile (${side}): ${msg}`); process.exit(1); };

const tracker = makeTmpTracker();
const ctx = await missionSetup('l5-094');
try {
  // A real destination checkout: tag v1.0.0-present EXISTS, v2.0.0-absent was never created.
  const git = makeGitProject(tracker, 'recon094');
  git.git(['tag', 'v1.0.0-present']);
  const head = git.git(['rev-parse', 'HEAD']);

  // A real mission plan holding the two unreceipted intents (setPlan first: earlier events are ignored).
  await missionFeed(ctx, 'Tag the release v1.0.0-present for the parser fix and then v2.0.0-absent for the follow-up.');
  await setPlan({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, objective: 'b36 lane5 row094 measured reconcile comparison', scope: 'tests/trace/b36' });
  await setCandidate({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: CAND, version: '9.9.9', ref: 'refs/tags/v9.9.9' });
  await intendMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'mut-present', action: 'tag', target: 'v1.0.0-present', head });
  await intendMutation({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, id: 'mut-absent', action: 'tag', target: 'v2.0.0-absent', head });
  const st0 = readPlan(ctx.projectRoot, ctx.missionId);
  if (st0?.mutations?.filter((m) => m.status === 'unknown').length !== 2) fail('the fixture plan must hold exactly two unknown mutations');

  // The candidate side binds the REAL destination consult (its own probeGitDestination bound to the
  // fixture checkout), with the probe calls counted — the consult is the primitive being measured.
  let probes = 0;
  const destination = side === 'candidate' ? destinationFromProject(git.root, { registry: false }) : undefined;
  if (destination) {
    const realGitProbe = destination.git;
    destination.git = (tag, opts = {}) => { probes++; return realGitProbe(tag, opts); };
  }

  // The reconcile workload: same state, same registry answer (registryVersion passed, no network),
  // same live-job list — the only difference is the destination consult.
  const args = { candidate: CAND, version: '9.9.9', registryVersion: '9.9.9', liveJobIds: [], head };
  const samplesMs = [];
  let last = null;
  for (let r = 0; r < R; r++) {
    const t0 = performance.now();
    const out = reconcile(st0, { ...args, destination });
    samplesMs.push(Math.round((performance.now() - t0) * 1000) / 1000);
    last = out;
  }
  const mismatchCount = last.mismatches.length;
  const joinedActions = last.actions.join('\n');
  const joinedMismatches = last.mismatches.join('\n');

  // PARITY FACTS — no false completion on this side, exact per-side semantics.
  const facts = {
    mutationMismatch: joinedMismatches.includes('mutation mut-present (tag) has an intent but no receipt') && joinedMismatches.includes('mutation mut-absent (tag) has an intent but no receipt'),
    registryMismatch: joinedMismatches.includes('registry already serves 9.9.9 but the plan has no release record'),
    neverReplayBlindly: joinedActions.includes('never replay blindly'),
  };
  if (side === 'baseline') {
    facts.legacyAdvice = joinedActions.includes('run ukit mission plan receipt mut-present success|absent — never replay blindly') && joinedActions.includes('run ukit mission plan receipt mut-absent success|absent — never replay blindly');
    facts.noConsult = !joinedMismatches.includes('destination consulted');
    facts.noEffectClaim = !joinedActions.includes('the destination already carries the effect') && !joinedActions.includes('the destination lacks the effect');
  } else {
    facts.showsEffect = joinedMismatches.includes('destination consulted: it SHOWS the effect') && joinedActions.includes('the destination already carries the effect — run ukit mission plan receipt mut-present success; never replay blindly');
    facts.lacksEffect = joinedMismatches.includes('destination consulted: it does NOT show the effect') && joinedActions.includes('the destination lacks the effect — run ukit mission plan receipt mut-absent absent, then a retry may run after this reconcile; never replay blindly');
    facts.probeCountMatches = probes === 2 * R; // two tag intents consulted per reconcile
  }
  const parityOk = Object.values(facts).every(Boolean);
  if (!parityOk) fail(`parity facts failed: ${JSON.stringify(facts)}`);

  // NO FALSE COMPLETION through the real closure: reconcile never settles a mutation (both stay
  // unknown in the plan) and the mission is not closable while an intent is unreceipted.
  const stAfter = readPlan(ctx.projectRoot, ctx.missionId);
  const stillUnknown = stAfter.mutations.filter((m) => m.id === 'mut-present' || m.id === 'mut-absent').every((m) => m.status === 'unknown');
  const closure = await closureCheck({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: 'l5-094' });
  const closureFacts = {
    verdict: closure.verdict,
    openIntentIds: (closure.openIntents || []).map((m) => m.id),
    openIntentItems: (closure.items || []).filter((s) => s.startsWith('open-intent-unreceipted:')),
  };
  const noFalseCompletion = stillUnknown
    && closure.verdict !== 'closable'
    && closureFacts.openIntentIds.includes('mut-present')
    && closureFacts.openIntentIds.includes('mut-absent')
    && closureFacts.openIntentItems.some((s) => s.includes('mut-present (tag -> v1.0.0-present)'))
    && closureFacts.openIntentItems.some((s) => s.includes('mut-absent (tag -> v2.0.0-absent)'));
  if (!noFalseCompletion) fail(`no-false-completion failed: stillUnknown=${stillUnknown} closure=${closure.verdict} openIntents=${JSON.stringify(closureFacts.openIntentIds)}`);

  // The one acceptance evidence this side offers: the reconcile parity + closure drive above ran
  // with exit 0 through the real shipped entry points.
  const evidence = boundRunEvidence({ ref: `b36-l5-094:${side}:reconcile-parity`, files: ['tests/trace/b36/lane5-driver-reconcile.mjs'], command: `node tests/trace/b36/lane5-driver-reconcile.mjs (L5_SIDE=${side})` });

  const countsPerSample = side === 'baseline' ? { destinationProbes: 0, reconcileRuns: 1 } : { destinationProbes: 2, reconcileRuns: 1 };
  const out = {
    driver: 'lane5-driver-reconcile.mjs',
    side,
    opRef: `b36-l5-094:${side}:reconcile`,
    samplesMs,
    countsPerSample,
    resource: captureResource(`b36-l5-094:${side}:reconcile`),
    parityOk,
    noFalseCompletion,
    facts,
    closureFacts,
    mismatchCount,
    evidence,
    samples: R,
  };
  console.log(JSON.stringify(out));
} finally {
  missionCleanRoots();
  tracker.teardown();
}
