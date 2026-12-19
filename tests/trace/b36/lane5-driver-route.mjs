// b36 lane 5 driver — V5-10:155 measured primitive comparison for applicability selection over a
// real route corpus (task type, Playbook, and policy). Standalone child process:
//   node lane5-driver-route.mjs              (L5_SIDE=baseline|candidate in the environment)
// Prints exactly ONE JSON line: {driver, side, samplesMs, countsPerSample, resource, opRef,
// parityOk, modes, playbookIds, policyBound, samples}.
//
// Two applicability-selection primitives over the same corpus of real prompts:
//   baseline  — the shipped full routeTask per prompt (fingerprint + hot-cache read + the full
//               route pipeline), sampled in its steady warm state.
//   candidate — the split primitive: routeTask modeOnly (executionMode only) + the Playbook
//               registry's resolvePlaybookRoute, with a full-route CONTROL call per prompt
//               (untimed) proving the split resolves the SAME task type.
import { performance } from 'node:perf_hooks';
import fs from 'node:fs';

import {
  makeTmpTracker,
  runtimeUrl,
} from './lane5-helpers.mjs';
import { captureResource } from '../../../scripts/bench/speed-compare.mjs';

const side = process.env.L5_SIDE;
if (side !== 'baseline' && side !== 'candidate') {
  console.error('L5_SIDE must be baseline or candidate');
  process.exit(2);
}

const { routeTask, WORKFLOW_POLICIES, WORKFLOW_POLICY_BY_MODE } = await import(runtimeUrl('index/route-task.mjs'));
const { resolvePlaybookRoute } = await import(runtimeUrl('index/playbook-registry.mjs'));

const R = 10; // timed samples over the corpus

// The real route corpus: asks a task-type/Playbook/policy selection actually serves. The expect
// values are the classifier's real resolutions for these exact texts (probed at write time):
// four distinct modes, and shared-edit legitimately resolves NO playbook in the registry.
const CORPUS = [
  { id: 'bug-1', text: 'Fix the crash when the settings file is empty.', expect: 'find-cause', playbook: 'bug-fix' },
  { id: 'bug-2', text: 'Fix the TypeError crash in the totals report on empty rows.', expect: 'find-cause', playbook: 'bug-fix' },
  { id: 'feat-1', text: 'Add an export button to the report toolbar.', expect: 'local-build', playbook: 'small-feature' },
  { id: 'feat-2', text: 'Implement a replay guard for the sync job.', expect: 'local-fix', playbook: 'small-feature' },
  { id: 'struct-1', text: 'Refactor the export module — structure only, no behavior change.', expect: 'local-build', playbook: 'refactor' },
  { id: 'edit-1', text: 'The report totals throw a TypeError on empty rows — find the cause.', expect: 'shared-edit', playbook: null },
];

const fail = (msg) => { console.error(`lane5-driver-route (${side}): ${msg}`); process.exit(1); };

const tracker = makeTmpTracker();
const root = tracker.tmp('ukit-b36-l5-route155-');
const home = tracker.tmp('ukit-b36-l5-route155-home-');
try {
  const fullRoute = (text) => routeTask({ rootDir: root, promptText: text }, { deadlineMs: 30_000 });
  const modeOnlyRoute = (text) => routeTask({ rootDir: root, promptText: text, modeOnly: true }, { deadlineMs: 30_000 });
  const playbookFor = async (text, executionMode) => resolvePlaybookRoute({ promptText: text, executionMode, projectRoot: root, homeDir: home });

  // The policy selection binds a real policy for every mode the shipped map covers; modes outside
  // the map (local-fix routes through the tier table, not a workflow policy) bind none.
  const policyBound = (mode) => !(mode in WORKFLOW_POLICY_BY_MODE) || Boolean(WORKFLOW_POLICIES[WORKFLOW_POLICY_BY_MODE[mode]]);

  if (side === 'baseline') {
    // Warmup: one full route per prompt puts the shipped hot cache in its steady warm state.
    const warmModes = {};
    for (const c of CORPUS) {
      const r = await fullRoute(c.text);
      const mode = r.routeSummary?.executionMode ?? null;
      if (!mode) fail(`warmup route for ${c.id} resolved no executionMode`);
      if (c.expect && mode !== c.expect) fail(`warmup route for ${c.id} resolved ${mode}, expected ${c.expect}`);
      warmModes[c.id] = mode;
    }
    // Timed samples: the full primitive over the corpus, warm.
    const samplesMs = [];
    const counts = { routeIoReads: 0, promptResolutions: 0, fullPipelineCalls: 0 };
    let parityOk = true;
    const modes = {};
    const cacheHits = { total: 0, warm: 0 };
    for (let r = 0; r < R; r++) {
      const t0 = performance.now();
      for (const c of CORPUS) {
        const res = await fullRoute(c.text);
        const mode = res.routeSummary?.executionMode ?? null;
        counts.routeIoReads += Number(res.routeMeta?.ioReads ?? 0);
        counts.promptResolutions++;
        counts.fullPipelineCalls++;
        if (res.cacheHit !== undefined) { cacheHits.total++; if (res.cacheHit) cacheHits.warm++; }
        if (mode !== warmModes[c.id]) parityOk = false;
        if (r === 0) modes[c.id] = mode;
        if (!policyBound(mode)) parityOk = false;
      }
      samplesMs.push(Math.round((performance.now() - t0) * 1000) / 1000);
    }
    if (!parityOk) fail('full-route modes are not stable across warm samples or bind no policy');
    if (cacheHits.total > 0 && cacheHits.warm !== cacheHits.total) fail('the sampled full routes are not in the steady warm state');
    const out = {
      driver: 'lane5-driver-route.mjs', side, opRef: `b36-l5-155:${side}:full-route`,
      samplesMs, countsPerSample: counts, resource: captureResource(`b36-l5-155:${side}:full-route`),
      parityOk, modes, playbookIds: null, policyBound: true, samples: R,
    };
    console.log(JSON.stringify(out));
  } else {
    // CONTROL (untimed): one full route per prompt — the split primitive must resolve the SAME
    // task type as the full pipeline it stands in for.
    const controlModes = {};
    for (const c of CORPUS) {
      const r = await fullRoute(c.text);
      const mode = r.routeSummary?.executionMode ?? null;
      if (!mode) fail(`control route for ${c.id} resolved no executionMode`);
      controlModes[c.id] = mode;
    }
    // Timed samples: modeOnly route + Playbook resolution per prompt.
    const samplesMs = [];
    const counts = { routeIoReads: 0, promptResolutions: 0, playbookResolutions: 0 };
    const modes = {};
    const playbookIds = {};
    let parityOk = true;
    for (let r = 0; r < R; r++) {
      const t0 = performance.now();
      for (const c of CORPUS) {
        const res = await modeOnlyRoute(c.text);
        const mode = res.routeSummary?.executionMode ?? null;
        counts.promptResolutions++;
        if (!mode || mode !== controlModes[c.id]) parityOk = false;
        if (c.expect && mode !== c.expect) parityOk = false;
        if (!policyBound(mode)) parityOk = false;
        const pb = await playbookFor(c.text, mode);
        counts.playbookResolutions++;
        // A resolved playbook must be a real packaged file; a prompt the registry routes to NO
        // playbook (shared-edit) is the registry's real answer, not a parity failure.
        if (pb?.playbookId && !(pb.file && fs.existsSync(pb.file))) parityOk = false;
        if ((pb?.playbookId ?? null) !== c.playbook) parityOk = false;
        if (r === 0) { modes[c.id] = mode; playbookIds[c.id] = pb?.playbookId ?? null; }
      }
      samplesMs.push(Math.round((performance.now() - t0) * 1000) / 1000);
    }
    // The packaged Playbooks the corpus resolves to are asserted per prompt above (bug asks ->
    // bug-fix, build asks -> small-feature, structure -> refactor, shared-edit -> none).
    if (!parityOk) fail(`split-primitive parity failed: modes=${JSON.stringify(modes)} playbooks=${JSON.stringify(playbookIds)}`);
    const out = {
      driver: 'lane5-driver-route.mjs', side, opRef: `b36-l5-155:${side}:mode-split`,
      samplesMs, countsPerSample: counts, resource: captureResource(`b36-l5-155:${side}:mode-split`),
      parityOk, modes, playbookIds, policyBound: true, samples: R,
    };
    console.log(JSON.stringify(out));
  }
} finally {
  tracker.teardown();
}
