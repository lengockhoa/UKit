// b29 lane D3 shared harness: a temp project whose `.ukit/storage/config.json` is read through the
// product's real runtime config reader (src/core/runtimeConfig.js loadRuntimeConfig — the same
// merged reader the CLI/mission callers use) before it reaches the decision-accept entry points.
// No config value is ever passed straight into an assertion: the test writes config.json, lets the
// product reader load it, then drives the real accept path.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { ACCEPT_KEY, applyRouteDecisionAccept, writeAcceptCachedResult } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

export { ACCEPT_KEY, writeAcceptCachedResult };

export function mkRoot(prefix = 'ukit-b29d3-') {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

// Write the row's custom setting into the project's real config.json (a full decisionPlane block
// replaces the previous one, so each route sees exactly the settings under test), then read it back
// through the product's own reader (never hand a literal config object to the product).
export async function writeConfig(root, partial) {
  const file = path.join(root, '.ukit', 'storage', 'config.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(partial, null, 2));
  return loadRuntimeConfig(root, { homeDir: root });
}

export const tsv = (root) => {
  try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; }
};

export const cachedAns = (value, { confidence = 0.95, probabilities, validationStatus = 'valid', calibration, decisionKey = ACCEPT_KEY } = {}) => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
  answers: [{
    decisionKey, value, confidence, validationStatus,
    ...(calibration ? { calibration } : {}),
    ...(probabilities ? { probabilities } : {}),
  }],
});

// Drive the shared accept entry (the same call route-task.mjs finalizeTaskRoute and the hook make,
// with the config the product loaded from config.json).
export async function route(root, config, prompt, { kind = 'mutation', floor = 'normal' } = {}) {
  const rs = { intent: { kind }, riskFloor: { floor } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}
