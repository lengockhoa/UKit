#!/usr/bin/env node
// uiux.mjs — /ukit:uiux helper CLI. Read-only for project source; writes only .ukit/storage/uiux/** (plus DESIGN.md for
// `memory init|decide`). Zero deps. It never starts/stops dev servers: the agent starts the project's own dev server.
// Exit codes: 0 ok | 2 partial/limited (e.g. no browser; code-level results still printed) | 3 owner STOP | 4 usage/refused | 1 internal.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownerStopGovernsStart } from '../runtime/execution-ledger.mjs';
import { detectUiTask } from './detect.mjs';
import { routeDesign, refPath, researchHints } from './route.mjs';
import { discoverDesignContext } from './context.mjs';
import { buildInventory, queryInventory, computeUsage } from './inventory.mjs';
import { scanDebt } from './debt.mjs';
import { initDesignMemory, readDesignMemory, recordDecision, memoryPath, addResearch, researchStatus } from './memory.mjs';
import { discoverBrowserCapabilities } from './browser.mjs';
import { runVerify, parseViewports, validateSteps } from './verify.mjs';
import { recordReview, critiquePlan, validatePerspectives } from './review.mjs';
import { listRuns, readEvidence, uiuxDir } from './evidence.mjs';

const BOOL = new Set(['help', 'h', 'json', 'refresh', 'reduced-motion', 'full-page', 'keyboard']);
const USAGE = `Usage: uiux.mjs <command> [flags]
  detect "<prompt>" [--files a,b] [--plan-file f]      is this a UI task, how deep
  route "<prompt>" [--files ...] [--plan-file f]       detect + context + route (prints "Load:" references)
  context [--refresh]                                  frameworks, libraries, tokens, design memory
  inventory [--refresh] [--query q] [--json]           components: props/variants/slots/usage, duplicates, patterns
  debt [--files a,b] [--baseline name] [--json]        evidence-backed UI debt (raw colours, drift, !important, duplicates)
  memory init | show [--scope <path>] | decide --text T --why W [--status approved --evidence P] [--scope G]
  memory research add --topic T --sources u1,u2 --date YYYY-MM-DD --summary S [--verdict adopted|rejected|candidate] [--scope S]
  memory research show [--topic T] [--json]            research log with age; stale after 180 days
  capabilities                                         browser/WebSocket capability report
  verify --url U [--viewports 1440x900,mobile:390x844] [--theme dark|light] [--reduced-motion] [--keyboard[=N]]
         [--steps f.json] [--baseline runId] [--allow-host h] [--label l] [--full-page]
  review record --run ID --reviewer NAME --screenshots a.png,b.png [--verdict V] [--notes N] [--findings f.json]
         [--perspectives p.json]  (keys: firstImpression hierarchy color spacing typography alignment information workflow engineering performance)
  critique [--depth light|standard|deep] [--runs a,b]
  status
  common: --root <dir> --json --session <id>
  exit: 0 ok | 2 partial/limited | 3 owner STOP | 4 usage/refused | 1 internal
`;
const COMMANDS = ['detect', 'route', 'context', 'inventory', 'debt', 'memory', 'capabilities', 'verify', 'review', 'critique', 'status'];

export function parseArgs(argv) {
  const flags = {}; const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { pos.push(...argv.slice(i + 1)); break; }
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const eq = a.indexOf('='); const k = eq > 0 ? a.slice(2, eq) : a.slice(2);
    if (eq > 0) flags[k] = a.slice(eq + 1);
    else if (BOOL.has(k) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) flags[k] = true;
    else flags[k] = argv[++i];
  }
  return { flags, pos };
}

export function findRoot(start) {
  let d = path.resolve(start);
  for (;;) { if (fs.existsSync(path.join(d, '.claude')) || fs.existsSync(path.join(d, 'package.json'))) return d; const p = path.dirname(d); if (p === d) return path.resolve(start); d = p; }
}

/** Owner STOP guard (unit-testable): true when the owner stopped one of the known sessions. */
export async function stopped(root, flags = {}, env = process.env) {
  const sessions = [flags.session, env.CLAUDE_CODE_SESSION_ID, env.CLAUDE_SESSION_ID, env.CODEX_SESSION_ID, env.CODEX_THREAD_ID, env.OMP_SESSION_ID, env.PI_SESSION_ID, env.UKIT_SESSION_ID].filter((s) => typeof s === 'string' && s);
  return ownerStopGovernsStart(root, sessions).catch(() => false);
}

const csv = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
// Printed commands are copied into a shell: quote what a shell would split or expand ($, backticks and ! need single quotes).
const shellArg = (s) => {
  if (!/[\s"'`$&|;<>()*?[\]{}!#]|^[~=]/.test(s)) return s;
  return /["$`!]/.test(s) ? `'${s.replace(/'/g, `'\\''`)}'` : `"${s}"`;
};
const readText = (root, f) => { try { return fs.readFileSync(path.resolve(root, f), 'utf8'); } catch { return null; } };
const readJsonFile = (root, f) => { try { return JSON.parse(fs.readFileSync(path.resolve(root, f), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { __error: String(e.message).slice(0, 120) }; } };

function analyze(root, prompt, flags) {
  const planText = flags['plan-file'] ? readText(root, flags['plan-file']) ?? '' : '';
  const detection = detectUiTask({ prompt, files: csv(flags.files), planText });
  return { detection, planText };
}

export async function main(argv, { cwd = process.cwd(), env = process.env, stdout } = {}) {
  const w = typeof stdout === 'function' ? stdout : stdout?.write ? (s) => stdout.write(s) : (s) => process.stdout.write(s);
  const { flags, pos } = parseArgs(argv); const cmd = pos[0];
  if (flags.help || flags.h || cmd === 'help' || !cmd) { w(USAGE); return cmd || flags.help || flags.h ? 0 : 4; }
  if (!COMMANDS.includes(cmd)) { w(`unknown command "${cmd}". commands: ${COMMANDS.join('|')}\n`); return 4; }
  const root = flags.root ? path.resolve(String(flags.root)) : findRoot(cwd);
  const out = (obj, text) => w(flags.json ? `${JSON.stringify(obj, null, 1)}\n` : `${text}\n`);
  const usage = (m) => { out({ error: m, exit: 4 }, `uiux: ${m}`); return 4; };
  try {
    switch (cmd) {
      case 'detect': {
        const prompt = pos.slice(1).join(' '); if (!prompt && !flags.files) return usage('detect needs a "<prompt>" or --files');
        const { detection: d } = analyze(root, prompt, flags);
        out(d, `UI task: ${d.isUi ? 'yes' : 'no'} (confidence ${d.confidence}, depth ${d.depth}, surface ${d.surface ?? '-'})${d.backendOnly ? ' backend-only' : ''}\nInterface: ${d.interfaceTypes.join(', ') || '-'}\nConcerns: ${d.concerns.join(', ') || '-'}\nReasons: ${d.reasons.join('; ')}`);
        return 0;
      }
      case 'context': {
        const c = discoverDesignContext(root, { refresh: Boolean(flags.refresh) });
        out(c, `Framework: ${c.framework} | styling: ${c.styling} | maturity: ${c.maturity} (cache ${c.cache})\nLibraries: ${c.componentLibraries.join(', ') || '-'}\nTokens: ${c.tokenFiles.slice(0, 8).join(', ') || '-'}\nComponents: ${c.componentDirs.map((x) => `${x.path}(${x.count})`).join(', ') || '-'}\nDesign memory: ${c.designMemory ?? 'none'} | storybook: ${c.storybook} | playwright: ${c.testHarness.playwright} | cypress: ${c.testHarness.cypress}\nDev scripts: ${c.devScripts.join(', ') || '-'}\nVersions: ${Object.entries(c.versions ?? {}).filter(([, v]) => v != null).map(([k, v]) => `${k} ${v}`).join(', ') || '-'} | theme: ${c.themeMechanism} | build: ${c.buildTool} | browserslist: ${c.browserslist ?? '-'} | competing CSS: ${c.competingCss}`);
        return 0;
      }
      case 'inventory': {
        const ctx = discoverDesignContext(root, {}); const inv = buildInventory(root, ctx, { refresh: Boolean(flags.refresh) });
        const q = queryInventory(inv, typeof flags.query === 'string' ? flags.query : '', computeUsage(root, inv.components));
        const lines = q.components.slice(0, 60).map((c) => `${c.name} ${c.kind} ${c.path} props:${c.props.join(',') || '-'} variants:${Object.entries(c.variants).map(([k, v]) => `${k}${v.length ? `=${v.join('|')}` : ''}`).join(',') || '-'} slots:${c.slots.join(',') || '-'} used:${c.used}${c.docs.length ? ' docs' : ''}`);
        if (q.components.length > 60) lines.push(`... ${q.components.length - 60} more (use --query)`);
        if (q.duplicates.length) lines.push('Duplicates:', ...q.duplicates.slice(0, 10).map((d) => `- ${d.names.join(' ~ ')} (${d.reason}): ${d.paths.join(', ')}`));
        if (q.usageTruncated) lines.push('note: usage scan truncated (4000 files)');
        out({ ...q, cache: inv.cache }, `Inventory: ${q.indexed} indexed, ${q.components.length} shown (cache ${inv.cache})\n${lines.join('\n')}`); return 0;
      }
      case 'debt': {
        const ctx = discoverDesignContext(root, {}); const r = scanDebt(root, ctx, { files: csv(flags.files), baseline: typeof flags.baseline === 'string' ? flags.baseline : null });
        const by = new Map(); for (const f of r.findings) (by.get(f.rule) ?? by.set(f.rule, []).get(f.rule)).push(f);
        const lines = [`UI debt: ${r.total} finding(s) in ${r.scanned} file(s)${r.truncated ? ' (scan truncated at 400 files)' : ''} | css ${r.cssBytes} B${r.bundle ? ` | bundle css ${r.bundle.css} B, js ${r.bundle.js} B` : ''}`];
        if (r.notChecked) lines.push(`Not checked (missing, too large or not a UI source file): ${r.notChecked.join(', ')}`);
        for (const [rule, fl] of by) { lines.push(`${rule} (${fl.length}) — ${fl[0].interpret.split('. ')[0]}`); for (const f of fl.slice(0, 3)) lines.push(`  ${f.file}:${f.line} ${f.detail}`); }
        if (r.delta) lines.push(`Delta vs ${r.baseline.name}: ${Object.entries(r.delta.rules).filter(([, v]) => v).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ') || 'no rule change'} | css ${r.delta.cssBytes >= 0 ? '+' : ''}${r.delta.cssBytes} B`);
        else if (r.baseline) lines.push(`Baseline ${r.baseline.name} saved.`);
        lines.push('Advisory: static evidence — confirm before deleting; never delete CSS from one coverage run.');
        const text = lines.length > 40 ? [...lines.slice(0, 39), `... ${lines.length - 39} more lines (use --json)`] : lines;
        out(r, text.join('\n')); return r.truncated ? 2 : 0;
      }
      case 'route': {
        const prompt = pos.slice(1).join(' '); if (!prompt && !flags.files) return usage('route needs a "<prompt>" or --files');
        const { detection } = analyze(root, prompt, flags);
        const context = discoverDesignContext(root, { refresh: Boolean(flags.refresh) });
        const rs = researchStatus(root, researchHints(detection, { prompt }));
        const r = routeDesign(detection, { ...context, prompt, researchStatus: rs });
        const mem = memoryPath(root); const memState = mem.exists ? `exists (${mem.rel})` : `missing (would create ${mem.rel}; run \`memory init\`)`;
        const load = r.primary ? [r.primary, ...r.supporting, ...r.extra, ...(r.stack ? [r.stack] : [])].map(refPath) : [];
        const res = { detection, route: r, load, designMemory: { path: mem.rel, exists: mem.exists }, context: { framework: context.framework, maturity: context.maturity, componentLibraries: context.componentLibraries } };
        const lines = [`UI task: ${detection.isUi ? 'yes' : 'no'} (depth ${detection.depth}, surface ${detection.surface ?? '-'}, confidence ${detection.confidence})`];
        if (!detection.isUi) lines.push('No design work needed; skip uiux modules.');
        else {
          lines.push(`Primary: ${r.primary} | Supporting: ${r.supporting.join(', ') || '-'}`, `Stack: ${r.stack ?? '-'}`, `Load: ${load.join(', ')}`);
          lines.push(`Build: ${r.phaseModules.build.join(', ')} | Verify: ${r.phaseModules.verify.join(', ')} | Critique: ${r.phaseModules.critique.join(', ') || '-'}`);
          lines.push(`Research: ${r.research.level} — ${r.research.reason}`);
          if (r.research.seeds.length) lines.push(`Seeds: ${r.research.seeds.join(' | ')}`);
          for (const e of r.exceptions) lines.push(`Exception: ${e.module} — ${e.reason}`);
          for (const c of r.conflicts) lines.push(`Conflict [${c.topic}]: ${c.resolution}`);
          for (const h of r.hints) lines.push(`Hint: ${h}`);
          if (context.componentDirs.length) { let n = 0; try { n = buildInventory(root, context, {}).indexed; } catch { /* optional */ } lines.push(`Reuse: run \`uiux.mjs inventory --query <thing>\` before creating any component (${n} components indexed)`); }
          lines.push(`Before done: \`uiux.mjs debt --files ${csv(flags.files).length ? shellArg(csv(flags.files).join(',')) : '<touched>'}\``);
          lines.push(`Design memory: ${memState}`, `Precedence: ${r.precedence.join(' > ')}`);
        }
        out(res, lines.join('\n')); return 0;
      }
      case 'memory': {
        const sub = pos[1];
        if (sub === 'init') {
          const ctx = discoverDesignContext(root, {}); const r = initDesignMemory(root, ctx, { force: Boolean(flags.force) });
          out(r, r.created ? `Created ${r.path} (inferred values marked "(inferred — confirm)")` : `Design memory already exists (${r.path}); not modified.`); return 0;
        }
        if (sub === 'show') {
          const m = readDesignMemory(root, { scope: typeof flags.scope === 'string' ? flags.scope : null });
          out(m, m.exists ? `# ${m.path}${m.appliedScopes.length ? ` (scoped overrides applied: ${m.appliedScopes.join(', ')})` : ''}\n${m.text}` : `No design memory (${m.path} would be created by \`memory init\`).`); return 0;
        }
        if (sub === 'decide') {
          if (!flags.text || !flags.why || flags.text === true || flags.why === true) return usage('memory decide needs --text and --why');
          const r = recordDecision(root, { text: flags.text, why: flags.why, status: flags.status ?? 'proposed', evidence: flags.evidence ?? null, scope: flags.scope ?? null });
          out(r, r.ok ? `Recorded in ${r.path ?? 'design memory'}: ${r.entry?.text ?? r.entry}${r.unchanged ? ' (already recorded)' : ''}${r.verified ? ' [verified: approved + evidence]' : ''}` : `Not recorded: ${r.reason}`);
          return r.ok ? 0 : r.conflict ? 2 : 4;
        }
        if (sub === 'research') {
          const act = pos[2];
          if (act === 'add') {
            const str = (v) => (typeof v === 'string' ? v : undefined);
            const r = addResearch(root, discoverDesignContext(root, {}), { topic: str(flags.topic), sources: csv(flags.sources), date: str(flags.date), summary: str(flags.summary), verdict: str(flags.verdict) ?? 'candidate', scope: str(flags.scope) ?? null });
            out(r, r.ok ? `Research recorded in ${r.path} (candidate evidence only; promote with \`memory decide\`)` : `Not recorded: ${r.reason}`); return r.ok ? 0 : 4;
          }
          if (act === 'show') {
            const { entries } = researchStatus(root, null); const t = typeof flags.topic === 'string' ? flags.topic.toLowerCase() : null;
            const shown = t ? entries.filter((e) => e.topic.toLowerCase().includes(t)) : entries;
            out({ entries: shown }, shown.length ? shown.map((e) => `[${e.date}] ${e.topic} — ${e.verdict} — ${e.ageDays}d${e.stale ? ' STALE' : ''}${e.scope ? ` — scope ${e.scope}` : ''}\n  ${e.summary}`).join('\n') : 'No research entries.'); return 0;
          }
          return usage('memory research needs add|show');
        }
        return usage('memory needs init|show|decide|research');
      }
      case 'capabilities': {
        const c = discoverBrowserCapabilities(root, env);
        out(c, `Chromium: ${c.chromium.path ?? 'not found'} (${c.chromium.source ?? '-'}) | WebSocket: ${c.websocket} | can render: ${c.canRender}\nPlaywright project: ${c.playwright.project}\nVisual reviewer: ${c.visionReviewer}${c.limitations.length ? `\nLimitations:\n- ${c.limitations.join('\n- ')}` : ''}`);
        return c.canRender ? 0 : 2;
      }
      case 'verify': {
        if (await stopped(root, flags, env)) { out({ stopped: true, exit: 3 }, 'Owner STOP is active: verification was not started.'); return 3; }
        if (typeof flags.url !== 'string') return usage('verify needs --url');
        const vps = parseViewports(typeof flags.viewports === 'string' ? flags.viewports : null); if (vps.error) return usage(vps.error);
        let steps = null;
        if (flags.steps) { steps = readJsonFile(root, String(flags.steps)); if (steps.__error) return usage(`cannot read --steps: ${steps.__error}`); const e = validateSteps(steps); if (e) return usage(e); }
        if (flags.baseline && !readEvidence(root, String(flags.baseline))) return usage(`baseline run not found: ${flags.baseline}`);
        const kb = flags.keyboard === true ? true : /^\d+$/.test(String(flags.keyboard ?? '')) ? Number(flags.keyboard) : false;
        const r = await runVerify(root, { url: flags.url, viewports: vps, theme: flags.theme, reducedMotion: Boolean(flags['reduced-motion']), keyboard: kb, steps, baseline: flags.baseline, allowHosts: csv(flags['allow-host']), label: flags.label, full: Boolean(flags['full-page']) }, env);
        if (!r.evidence) { out({ error: r.error, exit: r.code }, `uiux: ${r.error}`); return r.code; }
        const e = r.evidence; const errs = e.findings.filter((f) => f.severity === 'error').length;
        const lines = [`Run ${r.runId}: ${e.screenshots.length} screenshot(s), ${e.findings.length} objective finding(s) (${errs} error), ${e.console.length} console error(s)`, `Evidence: .ukit/storage/uiux/evidence/${r.runId}/evidence.json`, `Visual inspection: ${e.visualInspection.status} — screenshots are NOT yet reviewed; open them and run \`review record\``];
        for (const f of e.findings.slice(0, 20)) lines.push(`  [${f.severity}] ${f.rule} ${f.viewport ?? ''} ${f.selector ?? ''} — ${f.detail}`);
        if (e.findings.length > 20) lines.push(`  … ${e.findings.length - 20} more in evidence.json`);
        if (e.baseline && !e.baseline.error) lines.push(`Baseline ${e.baseline.baseline}: fixed ${e.baseline.fixed.length}, new ${e.baseline.new.length}, persisting ${e.baseline.persisting.length}${e.baseline.notChecked.length ? `, not checked in this run ${e.baseline.notChecked.length}` : ''}`);
        for (const l of e.limitations) lines.push(`Limitation: ${l}`);
        out({ runId: r.runId, evidence: e }, lines.join('\n')); return r.code;
      }
      case 'review': {
        if (pos[1] !== 'record') return usage('review needs: record --run ID --reviewer NAME --screenshots a.png,b.png');
        if (!flags.run || !flags.reviewer) return usage('review record needs --run and --reviewer');
        let findings = []; if (flags.findings) { const f = readJsonFile(root, String(flags.findings)); if (!Array.isArray(f)) return usage('--findings must be a JSON array file'); findings = f; }
        let perspectives = null;
        if (flags.perspectives) { const pj = readJsonFile(root, String(flags.perspectives)); if (pj.__error) return usage(`cannot read --perspectives: ${pj.__error}`); const pe = validatePerspectives(pj); if (pe) return usage(pe); perspectives = pj; }
        const r = recordReview(root, String(flags.run), { perspectives, reviewer: String(flags.reviewer), screenshots: csv(flags.screenshots), verdict: flags.verdict, notes: typeof flags.notes === 'string' ? flags.notes : '', findings });
        out(r, r.ok ? `Visual review recorded for ${flags.run} by ${flags.reviewer} (${r.reviewed.length} screenshot(s), all reviewed: ${r.allScreenshotsReviewed})` : `Refused: ${r.reason}`); return r.ok ? 0 : 4;
      }
      case 'critique': {
        const runs = csv(flags.runs).length ? csv(flags.runs) : listRuns(root).slice(-3);
        const p = critiquePlan(root, { depth: typeof flags.depth === 'string' ? flags.depth : 'standard', runs });
        out(p, `Cycle ${p.cycle}/${p.maxCycles}: ${p.continue ? 'CONTINUE' : 'STOP'} — ${p.reason}\nOpen objective: ${p.openObjective.length}; subjective (non-blocking): ${p.subjective.length}`); return 0;
      }
      case 'status': {
        const runs = listRuns(root); const mem = memoryPath(root); const cp = path.join(uiuxDir(root), 'discovery.json');
        const last = runs.length ? readEvidence(root, runs[runs.length - 1]) : null;
        const s = { root, designMemory: { path: mem.rel, exists: mem.exists }, discoveryCached: fs.existsSync(cp), runs, lastRun: last ? { runId: last.runId, findings: last.findings.length, visualInspection: last.visualInspection.status } : null };
        out(s, `Design memory: ${mem.exists ? mem.rel : 'none'} | discovery cached: ${s.discoveryCached} | runs: ${runs.length}${last ? `\nLast run ${last.runId}: ${last.findings.length} finding(s), visual inspection ${last.visualInspection.status}` : ''}`); return 0;
      }
    }
  } catch (e) { w(`uiux: internal error: ${String(e?.message ?? e).slice(0, 300)}\n`); return 1; }
  return 1;
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const sub = process.argv.slice(2).find((a) => !a.startsWith('--'));
  // Node 20 lacks a global WebSocket by default; browser commands re-exec once with --experimental-websocket (Node >=20.10).
  if (typeof globalThis.WebSocket !== 'function' && !process.env.UKIT_UIUX_WS_REEXEC && ['verify', 'capabilities'].includes(sub) && process.allowedNodeEnvironmentFlags.has('--experimental-websocket')) {
    const child = spawn(process.execPath, ['--experimental-websocket', ...process.execArgv, process.argv[1], ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, UKIT_UIUX_WS_REEXEC: '1' } });
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
    child.on('error', () => { process.exitCode = 1; });
    child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 130 : 1); });
  } else main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
}
