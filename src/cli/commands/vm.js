// `ukit vm` — agent-VM live-path driver surface (AGENT_VM_DRIVER_PLAN D-01,
// D-02, D-03; BL-031 live `run` entry). Discovery + shadow-evidence
// commands over the language-compiled runtime; shadow runs never execute
// real operations (stub startFn), the `run` lane launches RUN-node specs
// through the real supervisor — canary/default only. Nothing mutates
// config.
//
//   list                    Reference plans (planId, planVersion, irHash)
//   show <planId>           One plan's compiled node ledger
//   status                  Stage + evidence counts + shadow dir
//   shadow-run <planId>     Deterministic replay through a real VmEngine;
//                           appends one evidence record per run (D-03)
//   run <planId>            Live execution through a real VmEngine +
//                           supervisor launches (canary/default only);
//                           appends one evidence record per run (BL-031)
//   evidence <key>          Read .ukit/storage/agent-runtime/evidence/<key>.jsonl
//                           and print the promote() verdict verbatim (G-D3)
//
// Every subcommand is stage-gated on `decisionRuntime.vm`: 'off' → typed
// refuse `stage_off`, exit 2, zero writes under
// .ukit/storage/agent-runtime/ (G-D1); 'run' additionally refuses any
// stage below canary with `live_stage_required`. Exit codes: 0 success,
// 2 typed failure, 1 usage error.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  inspectRuntimeConfig,
  resolveDecisionRuntimeStage,
} from '../../core/runtimeConfig.js';
import { loadPlan, loadPlanLibrary } from '../../core/agentRuntime/planLibrary.js';
import { promote, promotionCriteriaFor } from '../../core/agentRuntime/promotion.js';
import {
  runShadowPlan,
  runLivePlan,
  readEvidence,
} from '../../core/agentRuntime/shadowRun.js';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);
const SUBCOMMANDS = new Set(['list', 'show', 'status', 'shadow-run', 'run', 'evidence']);
const OPERAND_SUBCOMMANDS = new Set(['show', 'shadow-run', 'run', 'evidence']);

const RUNTIME_REL = path.join('.ukit', 'storage', 'agent-runtime');

function printUsage() {
  console.log('Usage: ukit vm <command> [options]');
  console.log('');
  console.log('Commands:');
  console.log('  list                 List pinned reference plans');
  console.log('  show <planId>        Show one plan\'s compiled node ledger');
  console.log('  status               Show decisionRuntime.vm stage + evidence summary');
  console.log('  shadow-run <planId>  Run one deterministic shadow pass (stub startFn)');
  console.log('  run <planId>         Execute live via the real VmEngine+supervisor path');
  console.log('                       (requires decisionRuntime.vm stage canary or default)');
  console.log('  evidence <key>       Print the promote() verdict over stored runs');
  console.log('');
  console.log('Options:');
  console.log('  --json               JSON output (status, evidence)');
  console.log('  -h, --help           Show this help');
  console.log('');
  console.log('All commands require decisionRuntime.vm.stage != "off" (G-D1).');
}

// Same fail-safe posture as telemetry: unreadable config resolves {} → 'off'.
async function loadConfig(projectRoot, homeDir = os.homedir()) {
  try {
    const inspection = await inspectRuntimeConfig(projectRoot, { homeDir });
    return inspection && inspection.config && typeof inspection.config === 'object'
      ? inspection.config
      : {};
  } catch {
    return {};
  }
}

function refuseStageOff() {
  console.error('[UKit] vm: refused — decisionRuntime.vm.stage is off (stage_off).');
  console.error('[UKit] Set decisionRuntime.vm.stage to "shadow" (or higher) in .ukit/storage/config.json to enable.');
  process.exitCode = 2;
}

// --- list -----------------------------------------------------------------

async function listCommand({ config }) {
  const catalog = loadPlanLibrary({ config });
  const ids = Object.keys(catalog).sort();
  if (ids.length === 0) {
    console.log('vm: no plans in library');
    return;
  }
  for (const id of ids) {
    const entry = catalog[id];
    if (entry.ok) {
      console.log(`${id}  planVersion=${entry.planVersion}  irHash=${entry.irHash}`);
      if (entry.description) console.log(`    ${entry.description}`);
    } else {
      const code = entry.errors?.[0]?.code ?? 'load_error';
      console.log(`${id}  ERROR ${code}`);
    }
  }
}

// --- show -----------------------------------------------------------------

function showCommand({ config, planId }) {
  const loaded = loadPlan(planId, { config });
  if (!loaded.ok) {
    for (const err of loaded.errors ?? []) {
      console.error(`[UKit] vm show: ${err.code ?? 'load_error'} ${err.planId ?? planId}`);
    }
    process.exitCode = 2;
    return;
  }
  console.log(`plan ${loaded.planId}`);
  console.log(`  planVersion ${loaded.planVersion}  irHash ${loaded.irHash}`);
  if (loaded.description) console.log(`  ${loaded.description}`);
  for (const id of loaded.plan.order) {
    const node = loaded.plan.nodes.get(id);
    const deps = node.deps.length > 0 ? ` deps=[${node.deps.join(',')}]` : '';
    const sel = node.selector?.eventType ? ` selector=${node.selector.eventType}` : '';
    const branches = node.op === 'BRANCH'
      ? ` branches=[${Object.keys(node.branches ?? {}).join(',')}]`
      : '';
    const timeout = node.timeoutMs != null ? ` timeoutMs=${node.timeoutMs}` : '';
    console.log(`  ${id}: ${node.op}${deps}${sel}${branches}${timeout}`);
  }
}

// --- status ---------------------------------------------------------------

async function statusCommand({ projectRoot, config, json }) {
  const stage = resolveDecisionRuntimeStage(config, 'vm');
  const catalog = loadPlanLibrary({ config });
  const planIds = Object.keys(catalog).sort();
  const brokenPlans = planIds.filter((id) => !catalog[id].ok);
  const evidence = await readEvidence(projectRoot, { key: 'vm' });
  const runs = evidence.ok ? evidence.runs.length : null;
  let shadowDirs = 0;
  try {
    shadowDirs = (await fs.readdir(path.join(projectRoot, RUNTIME_REL, 'shadow'), { withFileTypes: true }))
      .filter((e) => e.isDirectory()).length;
  } catch { /* no shadow dir yet */ }
  if (json) {
    console.log(JSON.stringify({
      stage,
      plans: planIds,
      brokenPlans,
      evidenceRuns: runs,
      shadowDirs,
    }));
    return;
  }
  console.log(`vm stage: ${stage}`);
  console.log(`plans: ${planIds.length} (${planIds.join(', ') || 'none'})`);
  if (brokenPlans.length > 0) console.log(`broken plans: ${brokenPlans.join(', ')}`);
  console.log(`evidence runs: ${runs === null ? 'unknown' : runs}`);
  console.log(`shadow instances: ${shadowDirs} plan dir(s)`);
}

// --- shadow-run -----------------------------------------------------------

async function shadowRunCommand({ projectRoot, config, planId }) {
  const res = await runShadowPlan(planId, { projectRoot, config });
  if (!res.ok) {
    console.error(`[UKit] vm shadow-run: ${res.code} — ${res.reason}`);
    process.exitCode = 2;
    return;
  }
  console.log(`shadow-run ${res.planId}: ${res.status} (${res.code})`);
  console.log(`  planInstance ${res.planInstanceId}`);
  console.log(`  planVersion ${res.planVersion}  irHash ${res.irHash}`);
  console.log(`  transitions ${res.transitions.length}  wallMs ${res.wallMs}`);
  for (const t of res.transitions) {
    console.log(`    ${t.node} -> ${t.to}${t.branch !== undefined ? ` (${t.branch})` : ''}`);
  }
}

// --- run (BL-031 live lane) -------------------------------------------------

async function runCommand({ projectRoot, config, planId }) {
  // Stage narrowing lives inside runLivePlan: 'shadow' → live_stage_required
  // typed refuse, exit 2, zero writes; canary/default execute + append
  // exactly one evidence record through the same sink as shadow-run.
  const res = await runLivePlan(planId, { projectRoot, config });
  if (!res.ok) {
    console.error(`[UKit] vm run: ${res.code} — ${res.reason}`);
    process.exitCode = 2;
    return;
  }
  console.log(`run ${res.planId}: ${res.status} (${res.code})`);
  console.log(`  planInstance ${res.planInstanceId}`);
  console.log(`  planVersion ${res.planVersion}  irHash ${res.irHash}`);
  console.log(`  transitions ${res.transitions.length}  wallMs ${res.wallMs}`);
  for (const t of res.transitions) {
    console.log(`    ${t.node} -> ${t.to}${t.branch !== undefined ? ` (${t.branch})` : ''}`);
  }
}

// --- evidence -------------------------------------------------------------

async function evidenceCommand({ projectRoot, config, key, json }) {
  const res = await readEvidence(projectRoot, { key });
  if (!res.ok) {
    console.error(`[UKit] vm evidence: ${res.code} — ${res.reason}`);
    process.exitCode = 2;
    return;
  }
  // Comparison artifacts are recorded evidence, not sampled runs — they
  // stay out of the promote() run set but their verdict prints verbatim.
  const replay = [...res.runs].reverse().find((r) => r?.kind === 'replay-comparison');
  const sampled = res.runs.filter((r) => r?.kind !== 'replay-comparison');
  const verdict = promote(config, { key, runs: sampled });
  const criteria = promotionCriteriaFor(key);
  if (json) {
    console.log(JSON.stringify({
      key, runs: res.runs.length, dropped: res.dropped, criteria, verdict,
      ...(replay ? { replay } : {}),
    }));
    return;
  }
  console.log(`evidence ${key}: ${res.runs.length} run(s)${res.dropped > 0 ? ` (${res.dropped} malformed dropped)` : ''}`);
  // G-D3: verdict is advisory — printed verbatim, never written back.
  console.log(`promote ${key}: stage=${verdict.stage} promoted=${verdict.promoted} reason=${verdict.reason}`);
  if (replay) {
    console.log(`replay ${key}: verdict=${replay.verdict} reason=${replay.reason} defectsCaught=${replay.defectsCaught} rows=${replay.rows?.length ?? 0}`);
  }
}

// --- dispatch -------------------------------------------------------------

export async function runVm({ projectRoot, argv = [], homeDir = os.homedir() }) {
  const args = Array.isArray(argv) ? argv : [];
  const sub = (args[0] ?? '').toLowerCase();

  if (HELP_FLAGS.has(sub)) {
    printUsage();
    return;
  }
  if (args.length === 0) {
    // W2-A04: no subcommand is a usage error, not a no-op success.
    printUsage();
    process.exitCode = 1;
    return;
  }
  if (!SUBCOMMANDS.has(sub)) {
    console.error(`[UKit] Unknown vm subcommand: ${sub}`);
    printUsage();
    process.exitCode = 1;
    return;
  }

  const rest = args.slice(1);
  if (rest.some((a) => HELP_FLAGS.has(a))) {
    printUsage();
    return;
  }
  const positional = rest.filter((a) => !a.startsWith('-'));
  const flags = rest.filter((a) => a.startsWith('-'));
  const allowed = (sub === 'status' || sub === 'evidence') ? new Set(['--json']) : new Set();
  const unknownFlags = flags.filter((f) => !allowed.has(f));
  if (unknownFlags.length > 0) {
    console.error(`[UKit] Unknown vm flag(s): ${unknownFlags.join(', ')}`);
    printUsage();
    process.exitCode = 1;
    return;
  }
  if (positional.length > 1 || (OPERAND_SUBCOMMANDS.has(sub) && positional.length === 0)) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  // G-D1 gate: 'off' refuses every subcommand with zero writes.
  const config = await loadConfig(projectRoot, homeDir);
  if (resolveDecisionRuntimeStage(config, 'vm') === 'off') {
    refuseStageOff();
    return;
  }

  const operand = positional[0];
  if (sub === 'list') return listCommand({ config });
  if (sub === 'show') return showCommand({ config, planId: operand });
  if (sub === 'status') return statusCommand({ projectRoot, config, json: flags.includes('--json') });
  if (sub === 'shadow-run') return shadowRunCommand({ projectRoot, config, planId: operand });
  if (sub === 'run') return runCommand({ projectRoot, config, planId: operand });
  return evidenceCommand({ projectRoot, config, key: operand, json: flags.includes('--json') });
}
