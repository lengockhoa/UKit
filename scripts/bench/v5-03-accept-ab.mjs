#!/usr/bin/env node
// V5-03 #460 — A/B of two implementations of the route intent.kind accept on the SAME workload:
//   A "inline"     (V5-03/14, now opt-in accept.hookInline=true): on a cache miss the UserPromptSubmit hook asks unic-decision inline
//                  (bounded by accept.hookInlineMs) and a timely answer changes THIS turn's route.
//   B "cache-only" (default since #460; forced here with accept.inline=false): the hook never waits; the detached
//                  --decision-shadow pass fills the cache and the NEXT route for the same prompt applies it.
// Both arms run the real installed hook (template_project/.claude/hooks/skill-router.sh) in fresh disposable
// roots against the live gateway (no stubs). Delivery time = wall time from the prompt until a route whose accept
// policy has evaluated the validated gateway answer exists (applied, or refused with a policy reason such as
// no-confidence / low-confidence; 'unavailable' = the answer did not reach that route). For B that needs a second turn; the owner's think time between turns is not
// measurable here, so B's figure is a LOWER bound (turn-1 hook + cache fill + turn-2 hook).
// Policy check: in both arms the applied value must equal the gateway answer the accept policy validated
// (decisionPlane.accept receipt), and the deterministic route must stand whenever nothing was applied.
// Repo-only (scripts/bench/** is not packaged). Never prints the API key; evidence has no local paths.
// Usage: node scripts/bench/v5-03-accept-ab.mjs [--out <file.json>] [--prompts N]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HOOK = path.join(repo, 'template_project/.claude/hooks/skill-router.sh');
const UKIT_SRC = path.join(repo, 'template_project/.claude/ukit');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const outFile = arg('--out', null);
const PROMPTS = [
  'Fix this writeFileAtomic EACCES bug',
  'Why does the export job hang after the second retry?',
  'Review the release candidate diff for security issues before publish.',
  'Add a CSV export button to the reports page.',
  'Investigate why the login test is flaky on CI.',
  'Rename the settings tab to preferences everywhere.',
].slice(0, Number(arg('--prompts', 6)));
const BASE = { routing: { routeSchema: { stage: 'default' } } };
const ARMS = {
  inline: { ...BASE, decisionPlane: { stage: 'canary', timeoutMs: 5000, accept: { enabled: true, hookInline: true, hookInlineMs: 4000 } } },
  'cache-only': { ...BASE, decisionPlane: { stage: 'canary', timeoutMs: 5000, accept: { enabled: true, inline: false } } },
};

function mkRoot() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-accept-ab-'));
  fs.cpSync(path.join(repo, 'template_project/.claude/skills'), path.join(dir, '.claude', 'skills'), { recursive: true });
  fs.cpSync(UKIT_SRC, path.join(dir, '.claude', 'ukit'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"ab"}\n');
  return dir;
}
const cachePath = (dir) => path.join(dir, '.ukit', 'storage', 'cache', 'accept-decisions.json');
function turn(dir, prompt) {
  for (const f of ['skill-router-state.json', 'route-cache.json']) fs.rmSync(path.join(dir, '.claude', 'ukit', f), { force: true });
  const t0 = Date.now();
  try {
    execFileSync(HOOK, [], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, input: JSON.stringify({ prompt }), stdio: ['pipe', 'pipe', 'pipe'], timeout: 20000 });
  } catch { /* hooks degrade to exit 0; a failure shows up as a missing state */ }
  const ms = Date.now() - t0;
  let rs = null;
  try { rs = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8')).routeSummary; } catch { rs = null; }
  const acc = rs?.decisionPlane?.accept ?? null;
  return { ms, receipt: !!acc, kind: rs?.intent?.kind ?? null, applied: acc?.applied === true, reason: acc?.reason ?? null, appliedValue: acc?.appliedValue ?? null, previousValue: acc?.previousValue ?? null };
}
function cachedEntry(dir) {
  try { return Object.values(JSON.parse(fs.readFileSync(cachePath(dir), 'utf8')).entries || {})[0] ?? null; } catch { return null; }
}
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function waitCache(dir, maxMs = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) { const e = cachedEntry(dir); if (e) return { ms: Date.now() - t0, entry: e }; sleep(100); }
  return { ms: null, entry: null };
}
function rmRoot(dir) {
  for (let i = 0; i < 30; i += 1) { try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { sleep(200); } }
}
const gwValue = (e) => e?.answers?.find((a) => a.decisionKey === 'route.intent-kind.v1')?.value ?? null;

const rows = [];
for (const prompt of PROMPTS) {
  // prompts the router answers without a route decision (no accept receipt) are reported but not compared
  // Deterministic baseline for the policy check (accept disabled = byte-identical deterministic route).
  const b = mkRoot(); fs.writeFileSync(path.join(b, '.ukit/storage/config.json'), JSON.stringify(BASE));
  const det = turn(b, prompt).kind; rmRoot(b);
  for (const [arm, cfg] of Object.entries(ARMS)) {
    const dir = mkRoot();
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify(cfg));
    const reached = (t) => !!t?.receipt && t.reason !== 'unavailable';
    const t1 = turn(dir, prompt);
    const fill = reached(t1) ? { ms: 0, entry: cachedEntry(dir) } : waitCache(dir);
    const t2 = reached(t1) ? null : turn(dir, prompt);
    const gw = fill.entry ? { status: fill.entry.status, value: gwValue(fill.entry), observedModel: fill.entry.observedModel ?? 'UNKNOWN' } : null;
    const appliedTurn = reached(t1) ? 1 : reached(t2) ? 2 : null;
    const final = appliedTurn === 1 ? t1 : t2 ?? t1;
    const deliveryMs = appliedTurn === 1 ? t1.ms : appliedTurn === 2 ? t1.ms + fill.ms + t2.ms : null;
    // policy: an applied value equals the validated gateway answer; nothing applied -> deterministic kind stands
    const policyOk = final.applied ? final.appliedValue === gw?.value && final.kind === gw?.value && final.previousValue === det : final.kind === det;
    rows.push({ prompt: prompts(prompt), arm, deterministicKind: det, turn1: t1, cacheFillMs: reached(t1) ? null : fill.ms, turn2: t2, gateway: gw, appliedTurn, deliveryMs, policyOk });
    rmRoot(dir);
  }
}
function prompts(p) { return PROMPTS.indexOf(p); }

const by = (arm) => rows.filter((r) => r.arm === arm);
const med = (a) => { const s = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const summary = Object.fromEntries(Object.keys(ARMS).map((arm) => [arm, {
  prompts: by(arm).length,
  eligible: by(arm).filter((r) => r.turn1.receipt).length,
  delivered: by(arm).filter((r) => r.appliedTurn).length,
  applied: by(arm).filter((r) => (r.appliedTurn === 1 ? r.turn1 : r.turn2)?.applied).length,
  policyReasons: [...new Set(by(arm).map((r) => (r.appliedTurn === 1 ? r.turn1 : r.turn2 ?? r.turn1).reason ?? 'applied'))],
  deliveredSameTurn: by(arm).filter((r) => r.appliedTurn === 1).length,
  medianDeliveryMs: med(by(arm).map((r) => r.deliveryMs)),
  deliveryIsLowerBound: arm === 'cache-only',
  medianTurn1HookMs: med(by(arm).map((r) => r.turn1.ms)),
  policyOk: by(arm).every((r) => r.policyOk),
}]));
const comparable = by('inline').filter((r, i) => r.appliedTurn && by('cache-only')[i].appliedTurn && r.turn1.receipt);
// cache-only turn 2 re-sends the IDENTICAL prompt (the cache is keyed by prompt hash): on a fresh prompt that arm never
// delivers in the turn the owner asked it. So two figures are reported, never one blended winner.
const fasterOnRepeatedPrompt = summary.inline.policyOk && summary['cache-only'].policyOk
  ? (summary.inline.medianDeliveryMs !== null && (summary['cache-only'].medianDeliveryMs === null || summary.inline.medianDeliveryMs <= summary['cache-only'].medianDeliveryMs) ? 'inline' : 'cache-only')
  : 'none (policy failed)';
const freshPromptSameTurn = { inline: summary.inline.deliveredSameTurn, 'cache-only': summary['cache-only'].deliveredSameTurn, eligible: summary.inline.eligible };
const anyApplied = rows.some((r) => r.turn1.applied || r.turn2?.applied);
const out = {
  bench: 'v5-03-accept-ab', requirement: 'V5-03 #460', date: new Date().toISOString().slice(0, 10),
  host: { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length },
  workload: { prompts: PROMPTS.length, hook: 'template_project/.claude/hooks/skill-router.sh', gateway: 'live unic-decision (no stub)' },
  arms: { inline: 'accept.hookInline=true (opt-in since #460; same-turn ask; budget = min(hookInlineMs 4000, hook deadline 3000 - elapsed - 900)); a missed inline answer falls back to the next turn', 'cache-only': 'default since #460 (hook never waits; detached pass fills cache, next turn applies)' },
  summary, comparablePairs: comparable.length, fasterOnRepeatedPrompt, freshPromptSameTurn, anyApplied,
  scope: 'one host, one gateway session, this prompt set; cache-only delivery needs the identical prompt again and excludes owner think time (lower bound); no-confidence = the gateway answer carried no confidence, so the accept policy (threshold 0.8) refused it',
  rows,
};
const json = JSON.stringify(out, null, 2);
if (outFile) fs.writeFileSync(path.resolve(outFile), `${json}\n`);
console.log(JSON.stringify({ summary, comparablePairs: comparable.length, fasterOnRepeatedPrompt, freshPromptSameTurn, anyApplied }, null, 2));
