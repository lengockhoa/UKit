#!/usr/bin/env node
// codex-capability-probe.mjs — TASK-001 / BL-001 + BL-002 scripted probe.
//
// Probes the installed `.codex/` surface of a UKit workspace and records what
// can be shown WITHOUT a live Codex CLI session:
//   1. codex CLI presence on PATH (live-session gate).
//   2. `.codex/` surface inventory (symlinks + files shipped by install).
//   3. `.codex/agents` resolution into real agent definitions.
//   4. Review-lane script reachability: `review-verdict.mjs` and
//      `review-panel-aggregate.mjs` invoked THROUGH the `.codex/ukit` symlink
//      (the exact path instruction-mediated Codex Bash would use).
//   5. Instruction mediation: `.codex/README.md` / `settings.json` point the
//      model at `.codex/ukit/index/*` helpers.
//
// Honesty contract (SPEC §14): output states are PROVEN / ADVISORY-REACHABLE /
// INCONCLUSIVE / UNSUPPORTED — a cell can never be promoted beyond what the
// printed evidence shows. `codex-cli: absent` ⇒ subagent consumption is
// INCONCLUSIVE by construction; no claim of tested capability is emitted.
//
// Usage: node scripts/probe/codex-capability-probe.mjs [workspace-root]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';

// The probe targets an INSTALLED workspace (.codex/ exists after `ukit
// install`); pass the workspace root explicitly when it differs from cwd.
const ROOT = path.resolve(process.argv[2] ?? process.cwd());
const CODEX_DIR = path.join(ROOT, '.codex');

const out = [];
const say = (line = '') => { out.push(line); console.log(line); };

function commandOnPath(cmd) {
  const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8', timeout: 5000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function lstatKind(p) {
  try {
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink()) return `symlink -> ${fs.readlinkSync(p)}`;
    if (st.isDirectory()) return 'dir';
    return `file (${st.size}B)`;
  } catch {
    return 'ABSENT';
  }
}

say(`probe-root: ${ROOT}`);
say(`probe-at: ${new Date().toISOString()}`);

// --- 1. codex CLI presence -------------------------------------------------
const codexBin = commandOnPath('codex');
say(`codex-cli: ${codexBin ? `present (${codexBin})` : 'absent'}`);

// --- 2. .codex surface inventory ------------------------------------------
say('--- .codex surface inventory ---');
let codexEntries = [];
try {
  codexEntries = fs.readdirSync(CODEX_DIR).sort();
} catch {
  say('.codex/: ABSENT (run `node bin/ukit install` first)');
}
for (const name of codexEntries) {
  say(`  .codex/${name}: ${lstatKind(path.join(CODEX_DIR, name))}`);
}

// --- 3. .codex/agents resolution -------------------------------------------
say('--- .codex/agents resolution ---');
const agentsDir = path.join(CODEX_DIR, 'agents');
let agentFiles = [];
try {
  agentFiles = fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md')).sort();
} catch {
  // absent
}
say(`  resolved-agent-files: ${agentFiles.length} [${agentFiles.join(', ')}]`);
for (const wanted of ['code-reviewer.md', 'handoff-planner.md', 'handoff-review.md']) {
  say(`  ${wanted}: ${agentFiles.includes(wanted) ? 'present' : 'absent'}`);
}

// --- 4. review-lane reachability via .codex/ukit ---------------------------
say('--- review-lane reachability (via .codex/ukit symlink) ---');
const verdictCli = path.join(CODEX_DIR, 'ukit', 'index', 'review-verdict.mjs');
const panelCli = path.join(CODEX_DIR, 'ukit', 'index', 'review-panel-aggregate.mjs');
say(`  .codex/ukit/index/review-verdict.mjs: ${fs.existsSync(verdictCli) ? 'resolves' : 'missing'}`);
say(`  .codex/ukit/index/review-panel-aggregate.mjs: ${fs.existsSync(panelCli) ? 'resolves' : 'missing'}`);

let verdictReachable = false;
let panelReachable = false;
if (fs.existsSync(verdictCli) || fs.existsSync(panelCli)) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-codex-probe-'));
  try {
    if (fs.existsSync(verdictCli)) {
      const findings = path.join(tmp, 'findings.json');
      fs.writeFileSync(findings, JSON.stringify({
        findings: [{ id: 'P1', severity: 'minor', file: 'probe.js', line: 1, claim: 'probe finding' }],
      }));
      // Isolate config: empty root/home => decisionPlane stage resolves 'off',
      // so no gateway call — deterministic fallback is the demonstrated path.
      const r = spawnSync('node', [verdictCli, '--file', findings], {
        encoding: 'utf8',
        env: { ...process.env, UKIT_TEST_ROOT: tmp, UKIT_TEST_HOME: tmp },
        timeout: 15000,
      });
      const parsed = JSON.parse(r.stdout.trim() || '{}');
      say(`  review-verdict run: exit=${r.status} verdict=${parsed.verdict ?? 'UNPARSED'} `
        + `stage=${parsed.stage ?? '-'} verdictSource=${parsed.verdictSource ?? '-'} `
        + `outcomeClass=${parsed.outcomeClass ?? '-'}`);
      verdictReachable = r.status === 0 && typeof parsed.verdict === 'string';
    }
    if (fs.existsSync(panelCli)) {
      const task = path.join(tmp, 'PROBE-TASK.md');
      fs.writeFileSync(task, [
        '# probe task',
        '## Reviewer Verdict',
        'MEMBER: probe-reviewer-a',
        'VERDICT: APPROVED',
        '## Reviewer Verdict',
        'MEMBER: probe-reviewer-b',
        'VERDICT: APPROVED',
        '## Other',
        'tail',
        '',
      ].join('\n'));
      const r = spawnSync('node', [panelCli, task], { encoding: 'utf8', timeout: 15000 });
      const verdictLine = (r.stdout || '').split('\n').find((l) => /^VERDICT:/.test(l)) ?? '(no VERDICT line)';
      say(`  review-panel-aggregate run: exit=${r.status} ${verdictLine.trim()}`);
      panelReachable = r.status === 0 && /^VERDICT: approved/.test(verdictLine.trim());
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// --- 5. instruction mediation ----------------------------------------------
say('--- instruction mediation ---');
const readmePath = path.join(CODEX_DIR, 'README.md');
const settingsPath = path.join(CODEX_DIR, 'settings.json');
try {
  const readme = fs.readFileSync(readmePath, 'utf8');
  const hits = (readme.match(/\.codex\/ukit\/index\/[\w-]+\.mjs/g) ?? []);
  say(`  .codex/README.md helper references: ${[...new Set(hits)].join(', ') || 'none'}`);
} catch {
  say('  .codex/README.md: ABSENT');
}
try {
  const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8').replace(/^\uFEFF/, ''));
  const helper = settings?.skillRouter?.helperCommand ?? '(none)';
  say(`  .codex/settings.json skillRouter.helperCommand: ${helper}`);
} catch {
  say('  .codex/settings.json: ABSENT/unparseable');
}

// --- verdicts ---------------------------------------------------------------
say('--- verdicts ---');
const agentsSurface = agentFiles.length > 0;
say(`codex.subagents: ${codexBin ? 'PENDING-LIVE' : 'INCONCLUSIVE'}`
  + ` (.codex/agents surface ${agentsSurface ? 'shipped+resolved' : 'not resolvable'};`
  + ` host consumption ${codexBin ? 'requires live-session drive' : 'unprovable — codex CLI absent'})`);
say(`codex.review-lane: ${verdictReachable && panelReachable ? 'ADVISORY-REACHABLE' : 'INCONCLUSIVE'}`
  + ` (instruction-mediated Bash via .codex/ukit symlink;`
  + ` review-verdict=${verdictReachable ? 'ran' : 'failed'},`
  + ` panel-aggregate=${panelReachable ? 'ran' : 'failed'};`
  + ' enforcement: advisory — Codex exposes no hook surface)');
say('probe-end');
