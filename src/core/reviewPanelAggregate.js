// reviewPanelAggregate.js — TASK-004 / Cycle C50 (mechanic #10, FR-008)
//
// Deterministic aggregation of `## Reviewer Verdict` blocks written by the
// `modelRoles['review-panel']` diversity-review panel (mechanic #6). The
// orchestrator stays context-lean: this script does the consensus math.
//
// Exports:
//   parseVerdictBlock(text) → { member, verdict, findings } | null
//   aggregatePanelVerdicts(verdicts: string[]) →
//     { agreementMap: [{ finding, members[] }],
//       verdict: 'approved' | 'approved_minor' | 'changes_requested',
//       highSignal: [{ finding, members[] }],
//       unparsed: string[] }
//
// Consensus rules (SPEC §5 FR-008):
//   changes_requested — ≥1 CRITICAL verdict, ≥1 critical-severity finding,
//                       ≥1 CHANGES-REQUESTED verdict, or zero parseable
//                       blocks. Fail closed: when in doubt, the more
//                       conservative verdict wins.
//   approved          — ≥2 APPROVED verdicts and no critical/change request.
//   approved_minor    — everything else.
//
// High signal: a finding reported by ≥2 panel members, or any critical-severity
// finding (a lone critical must never be buried below the lead's judgment).
//
// Advisory class: the CLI twin always exits 0.
//
// Parsing is deliberately markdown-light and dependency-free so the logic can be
// duplicated byte-for-byte into the shipped CLI twin
// (template_project/.claude/ukit/index/review-panel-aggregate.mjs) — same
// pattern as taskBudgetValidator (C12).

const SEVERITIES = ['critical', 'important', 'minor'];

// Parse one `## Reviewer Verdict` block (format: code-reviewer.md §Output).
// Returns null when no recognizable VERDICT line exists — the block is then
// counted as absent and named in `unparsed`.
export function parseVerdictBlock(text) {
  const src = String(text ?? '');
  const verdictMatch = src.match(/^VERDICT\s*:\s*(APPROVED-WITH-MINOR|APPROVED|CHANGES-REQUESTED|CRITICAL)\s*$/im);
  if (!verdictMatch) return null;

  const memberMatch = src.match(/^PANEL_MEMBER\s*:\s*(\S+)\s*$/im);
  const member = memberMatch && memberMatch[1] !== '-' ? memberMatch[1] : null;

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

  return { member, verdict: verdictMatch[1].toUpperCase(), findings };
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

  let verdict;
  if (hasCritical || changeRequests >= 1 || parsed.length === 0) verdict = 'changes_requested';
  else if (approvals >= 2) verdict = 'approved';
  else verdict = 'approved_minor';

  return { agreementMap, verdict, highSignal, unparsed };
}
