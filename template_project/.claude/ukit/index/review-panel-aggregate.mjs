#!/usr/bin/env node
// review-panel-aggregate.mjs — TASK-004 / Cycle C50 (shipped CLI twin)
//
// Self-contained twin of src/core/reviewPanelAggregate.js for user installs (no `src/`).
// The logic below is a literal port — keep the two files behavior-identical when editing.
//
// ADVISORY — always exits 0. Aggregation output feeds the lead reviewer's
// AGREEMENT_MAP field and the orchestrator's INDEX status update; it must never
// break a pipeline.
//
// Usage:
//   node .claude/ukit/index/review-panel-aggregate.mjs <TASK-xxx.md> [TASK-xxx.md...]
//
// Reads the latest review round's `## Reviewer Verdict` blocks from the given
// task files (re-review appends ` (round N)`; superseded rounds don't vote), then prints:
//   AGREEMENT_MAP: finding → member, member   (one line per finding)
//   HIGH_SIGNAL:   finding → member, member   (≥2 members or any critical)
//   UNPARSED:      <file>#verdict[<i>]         (blocks with no VERDICT line)
//   VERDICT: approved | approved_minor | changes_requested

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SEVERITIES = ['critical', 'important', 'minor'];

// Parse one `## Reviewer Verdict` block (format: code-reviewer.md §Output).
// Returns null when no recognizable VERDICT line exists — the block is then
// counted as absent and named in `unparsed`.
export function parseVerdictBlock(text) {
  const src = String(text ?? '');
  // `-` and `_` are one vocabulary: the handoff commands and some reviewers
  // write `changes_requested` / `critical_block` while others write the hyphen
  // forms — both spellings parse to the same canonical verdict so a blocking
  // reviewer can never be dropped as unparsed while the panel approves.
  // `[ \t]` (not `\s`) around the colon: `\s` would swallow the newline and
  // let a stray word on the next line fabricate a verdict.
  // Every VERDICT line is read; contradictory lines fail closed (most severe wins)
  // so an echoed/quoted earlier APPROVED can never mask a later block.
  const verdictRe = /^VERDICT[ \t]*:[ \t]*(APPROVED[-_]WITH[-_]MINOR|APPROVED|CHANGES[-_]REQUESTED|CRITICAL[-_]BLOCK|CRITICAL)[ \t]*\r?$/img;
  const VERDICT_RANK = { APPROVED: 0, 'APPROVED-WITH-MINOR': 1, 'CHANGES-REQUESTED': 2, CRITICAL: 3 };
  let verdict = null;
  // A blocking verdict still counts when the reviewer bolds it or adds a reason after it: dropping that block would
  // let the other members approve. An approval has to stand alone on its line.
  const blockingRe = /^\**VERDICT\**[ \t]*:[ \t*]*(CHANGES[-_]REQUESTED|CRITICAL(?:[-_]BLOCK)?)\b(?![ \t*]*\|)/img;
  for (const m of [...src.matchAll(verdictRe), ...src.matchAll(blockingRe)]) {
    const raw = m[1].toUpperCase().replace(/_/g, '-');
    const v = raw === 'CRITICAL-BLOCK' ? 'CRITICAL' : raw;
    if (verdict === null || VERDICT_RANK[v] > VERDICT_RANK[verdict]) verdict = v;
  }
  if (verdict === null) return null;

  const memberMatch = src.match(/^PANEL_MEMBER\s*:\s*(\S+)\s*$/im);
  const member = memberMatch && memberMatch[1] !== '-' ? memberMatch[1] : null;

  // VERIFICATION_RERUN status (PASS | FAIL | NOT_RUN | N/A). The status may
  // sit inline on the heading line AND/OR under the indented `result:` line —
  // both positions are read, and an explicit FAIL or NOT_RUN in either wins
  // over a PASS elsewhere (fail closed on contradiction). Bare prose
  // (`N pass / M fail`) and a literal template echo (`VERIFICATION_RERUN:
  // PASS | FAIL | …` — still carrying the `|` vocabulary) parse as no status,
  // leaving the field null (= no required metadata → pre-existing behavior).
  // FAIL = the re-run executed and failed; NOT_RUN = the required verification
  // never executed — either blocks approval.
  //
  // Layout is read exhaustively and conservatively: `[ \t]` (not `\s`) after
  // the heading colon so the match cannot swallow the newline before an
  // indented child (a `result:` FIRST child used to be hidden this way), the
  // global match reads REPEATED VERIFICATION_RERUN headers, and every
  // `result:` child line of each header is collected so a contradictory
  // second line cannot hide behind the first. FAIL/NOT_RUN dominate.
  const STATUS_RANK = { FAIL: 3, NOT_RUN: 2, PASS: 1, 'N/A': 0 };
  const statuses = [];
  const commands = [];
  const vrRe = /^VERIFICATION_RERUN[ \t]*:[ \t]*(.*)$/img;
  let vr;
  while ((vr = vrRe.exec(src)) !== null) {
    const inline = vr[1].trim();
    const inlineStatus = inline.includes('|') ? null : inline.match(/^(PASS|FAIL|NOT_RUN|N\/A)\b/i);
    if (inlineStatus) statuses.push(inlineStatus[1].toUpperCase());
    for (const line of src.slice(vr.index + vr[0].length).split('\n')) {
      if (/^\S/.test(line)) break; // next top-level field ends this header's children
      const result = line.match(/^[ \t]*result[ \t]*:[ \t]*(.*)$/i);
      if (result) {
        const status = result[1].trim().match(/^(PASS|FAIL|NOT_RUN|N\/A)\b/i);
        if (status) statuses.push(status[1].toUpperCase());
        continue; // keep reading — a contradictory later `result:` must still block
      }
      const command = line.match(/^[ \t]*command[ \t]*:[ \t]*(.*)$/i);
      if (command) commands.push(command[1].trim());
    }
  }
  const dominant = statuses.length > 0
    ? [...statuses].sort((a, b) => STATUS_RANK[b] - STATUS_RANK[a])[0]
    : null;
  // Fail closed on applicability: an N/A claim beside a DECLARED executable
  // command contradicts the block's own evidence — the required check exists,
  // so the N/A counts as NOT_RUN (the check was not run). A placeholder
  // command (`-`, `none`, `(none …)`, `n/a …`) or no command line keeps N/A
  // legitimate for genuinely check-free reviews.
  const hasExecutableCommand = commands.some((c) => {
    const t = c.trim().toLowerCase();
    return t !== '' && t !== '-' && t !== 'none' && !t.startsWith('(none') && !t.startsWith('n/a');
  });
  const verificationRerun = dominant === 'N/A' && hasExecutableCommand ? 'NOT_RUN' : dominant;

  const findings = { critical: [], important: [], minor: [] };
  const findingsMatch = src.match(/^FINDINGS:\s*$/im);
  if (findingsMatch) {
    const rest = src.slice(findingsMatch.index + findingsMatch[0].length);
    let severity = null;
    for (const line of rest.split('\n')) {
      if (line.trim() === '') continue;
      // Non-canonical layouts are tolerated: severity headers may carry any
      // indentation or capitalization, and inline text after the colon
      // (e.g. `Critical: auth bypass`) still counts as a finding.
      const sev = line.match(/^\s*(critical|important|minor)\s*:\s*(.*)$/i);
      if (sev) {
        severity = sev[1].toLowerCase();
        const inline = sev[2].trim();
        // Placeholders — `none`, `(none)`, `-`, `(none — reason)` — are not
        // findings; `critical: (none)` must not fabricate a critical.
        const lc = inline.toLowerCase();
        if (inline !== '' && lc !== '-' && lc !== 'none' && !lc.startsWith('(none')) {
          findings[severity].push(inline);
        }
        continue;
      }
      const item = line.match(/^\s*[-*]\s+(.+?)\s*$/);
      if (item && severity) {
        // Same placeholder set for bullets — `- (none)` under `critical:` must
        // not fabricate a critical.
        const text2 = item[1].toLowerCase();
        if (text2 !== 'none' && text2 !== '-' && !text2.startsWith('(none')) findings[severity].push(item[1]);
        continue;
      }
      if (/^\S/.test(line)) break; // next top-level field ends FINDINGS
    }
  }

  return { member, verdict, findings, verificationRerun };
}

// Normalize a finding bullet for identity comparison: two members report the
// "identical finding" when the normalized text matches.
function normalizeFinding(text) {
  return String(text).replace(/\s+/g, ' ').trim().toLowerCase();
}

export function aggregatePanelVerdicts(verdicts) {
  const list = Array.isArray(verdicts) ? verdicts : [];
  const parsed = [];
  const unparsed = [];

  list.forEach((block, i) => {
    const p = parseVerdictBlock(block);
    if (p) parsed.push({ ...p, label: p.member || `verdict[${i}]` });
    else unparsed.push(`verdict[${i}]`);
  });

  // Agreement Map: finding → set of panel members reporting it.
  const map = new Map(); // normalized → { finding, members:Set, critical:boolean }
  for (const p of parsed) {
    for (const sev of SEVERITIES) {
      for (const f of p.findings[sev]) {
        const key = normalizeFinding(f);
        let entry = map.get(key);
        if (!entry) {
          entry = { finding: f, members: new Set(), critical: sev === 'critical' };
          map.set(key, entry);
        }
        entry.members.add(p.label);
        if (sev === 'critical') entry.critical = true;
      }
    }
  }

  const agreementMap = [...map.values()].map((e) => ({
    finding: e.finding,
    members: [...e.members],
  }));
  const highSignal = [...map.values()]
    .filter((e) => e.members.size >= 2 || e.critical)
    .map((e) => ({ finding: e.finding, members: [...e.members] }));

  const approvals = parsed.filter((p) => p.verdict === 'APPROVED').length;
  const changeRequests = parsed.filter((p) => p.verdict === 'CHANGES-REQUESTED').length;
  const hasCritical =
    parsed.some((p) => p.verdict === 'CRITICAL') || parsed.some((p) => p.findings.critical.length > 0);

  // Fail closed on explicit verification evidence: a re-run that FAILED, or
  // one never executed (NOT_RUN), cannot sit behind an approving prose
  // verdict — the block stops counting toward approval entirely.
  const hasBlockingVerification = parsed.some(
    (p) => p.verificationRerun === 'FAIL' || p.verificationRerun === 'NOT_RUN',
  );

  let verdict;
  if (hasCritical || changeRequests >= 1 || hasBlockingVerification || parsed.length === 0) verdict = 'changes_requested';
  else if (approvals >= 2) verdict = 'approved';
  else verdict = 'approved_minor';

  return { agreementMap, verdict, highSignal, unparsed };
}

// CLI-only helpers below (not part of the canonical module).

// Extract the latest review round's `## Reviewer Verdict` blocks from a task
// file. A block runs from its heading to the next `## ` heading or EOF.
// Re-reviews after a fix round append `## Reviewer Verdict (round N)`; a bare
// heading is round 1, or inherits the highest explicit round seen so far — a
// trailing bare heading is never silently dropped (fail closed). Verdicts from
// superseded rounds do not vote.
function extractVerdictBlocks(markdown) {
  const entries = [];
  const re = /^##\s+Reviewer Verdict(?:\s*\(\s*[rR]ound\s+(\d+)\s*\))?\s*$/gm;
  let m;
  let latest = 1;
  while ((m = re.exec(markdown)) !== null) {
    const start = m.index;
    const rest = markdown.slice(start + m[0].length);
    const next = rest.search(/^##\s+/m);
    const round = m[1] ? Number(m[1]) : latest;
    if (round > latest) latest = round;
    entries.push({ round, block: next === -1 ? rest : rest.slice(0, next) });
  }
  return entries.filter((e) => e.round === latest).map((e) => e.block);
}

function main() {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('usage: review-panel-aggregate.mjs <TASK-xxx.md> [TASK-xxx.md...]');
    process.exit(0); // advisory — never break a pipeline
  }

  const blocks = [];
  const labels = [];
  for (const file of files) {
    let markdown;
    try {
      markdown = fs.readFileSync(file, 'utf8');
    } catch (err) {
      console.log(`UNPARSED: ${file} (unreadable: ${err.message})`);
      continue;
    }
    for (const block of extractVerdictBlocks(markdown)) {
      labels.push(file);
      blocks.push(block);
    }
  }

  const { agreementMap, verdict, highSignal, unparsed } = aggregatePanelVerdicts(blocks);

  console.log('AGREEMENT_MAP:');
  for (const e of agreementMap) console.log(`  ${e.finding} → ${e.members.join(', ')}`);
  if (agreementMap.length === 0) console.log('  (none)');
  console.log('HIGH_SIGNAL:');
  for (const e of highSignal) console.log(`  ${e.finding} → ${e.members.join(', ')}`);
  if (highSignal.length === 0) console.log('  (none)');
  if (unparsed.length === 0) console.log('UNPARSED: (none)');
  for (const u of unparsed) {
    const idx = Number(u.slice('verdict['.length, -1));
    console.log(`UNPARSED: ${labels[idx] ?? '?'}#${u}`);
  }
  console.log(`VERDICT: ${verdict}`);
  process.exit(0);
}

const isMainModule = (() => {
  try {
    const invoked = process.argv[1] ?? '';
    if (!invoked) return false;
    const self = path.resolve(fileURLToPath(import.meta.url));
    const target = path.resolve(invoked);
    if (self === target) return true;
    // Installed mirrors may be reached through a symlinked directory (e.g.
    // .codex/ukit -> ../.claude/ukit): realpath resolves the link, basename
    // equality keeps same-named unrelated scripts from matching.
    return path.basename(invoked) === 'review-panel-aggregate.mjs'
      && fs.realpathSync(target) === self;
  } catch {
    return false;
  }
})();

if (isMainModule) {
  main();
}
