import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  aggregatePanelVerdicts,
  parseVerdictBlock,
} from '../../src/core/reviewPanelAggregate.js';
import {
  aggregatePanelVerdicts as aggregatePanelVerdictsTwin,
  parseVerdictBlock as parseVerdictBlockTwin,
} from '../../template_project/.claude/ukit/index/review-panel-aggregate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'review-panel-aggregate.mjs');

// Verdict block fixtures follow the `## Reviewer Verdict` contract in
// template_project/.claude/agents/code-reviewer.md.
function verdictBlock({ member, verdict, critical = [], important = [], minor = [] }) {
  const list = (items) => (items.length ? items.map((f) => `    - ${f}`).join('\n') : '    - none');
  return `## Reviewer Verdict

VERDICT: ${verdict}
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: ${member}
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test
  result: 1 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed
FINDINGS:
  critical:
${list(critical)}
  important:
${list(important)}
  minor:
${list(minor)}
NEXT_STATUS_FOR_INDEX: approved
NOTES: -
`;
}

const SHARED_MINOR = 'file: src/x.js:12 — rename helper for clarity';

const APPROVED_SMART = verdictBlock({ member: 'smart', verdict: 'APPROVED', minor: [SHARED_MINOR] });
const APPROVED_CODE = verdictBlock({ member: 'code', verdict: 'APPROVED', minor: [SHARED_MINOR] });

const CRITICAL_FINDING = 'file: src/auth.js:41 — token check bypassed on empty header';
const CRITICAL_SMART = verdictBlock({ member: 'smart', verdict: 'CRITICAL', critical: [CRITICAL_FINDING] });
const APPROVED_LITE = verdictBlock({ member: 'lite', verdict: 'APPROVED' });

const MALFORMED = 'this is not a verdict block at all\njust prose\n';

describe('aggregatePanelVerdicts', () => {
  it('returns approved when 2 members approve and no critical; agreement map populated', () => {
    const res = aggregatePanelVerdicts([APPROVED_SMART, APPROVED_CODE]);
    expect(res.verdict).toBe('approved');
    expect(res.unparsed).toEqual([]);
    const shared = res.agreementMap.find((e) => e.finding === SHARED_MINOR);
    expect(shared).toBeTruthy();
    expect([...shared.members].sort()).toEqual(['code', 'smart']);
    expect(aggregatePanelVerdictsTwin([APPROVED_SMART, APPROVED_CODE])).toEqual(res);
  });

  it('returns changes_requested on 1 CRITICAL + 1 APPROVED; critical finding is high-signal', () => {
    const res = aggregatePanelVerdicts([CRITICAL_SMART, APPROVED_LITE]);
    expect(res.verdict).toBe('changes_requested');
    const hs = res.highSignal.find((e) => e.finding === CRITICAL_FINDING);
    expect(hs).toBeTruthy();
    expect(hs.members).toEqual(['smart']);
    expect(aggregatePanelVerdictsTwin([CRITICAL_SMART, APPROVED_LITE])).toEqual(res);
  });

  it('counts an unparsable block as absent and names it in unparsed', () => {
    const res = aggregatePanelVerdicts([MALFORMED, APPROVED_LITE]);
    expect(res.unparsed.length).toBe(1);
    expect(res.unparsed[0]).toContain('verdict[0]');
    // one approval only → not a 2-member consensus
    expect(res.verdict).toBe('approved_minor');
    expect(aggregatePanelVerdictsTwin([MALFORMED, APPROVED_LITE])).toEqual(res);
  });

  it('returns changes_requested when ≥2 members request changes', () => {
    const a = verdictBlock({ member: 'smart', verdict: 'CHANGES-REQUESTED', important: ['file: a.js:1 — missing edge test'] });
    const b = verdictBlock({ member: 'code', verdict: 'CHANGES-REQUESTED', important: ['file: a.js:1 — missing edge test'] });
    const res = aggregatePanelVerdicts([a, b]);
    expect(res.verdict).toBe('changes_requested');
    // identical finding reported by 2 members → high signal
    expect(res.highSignal.some((e) => e.members.length >= 2)).toBe(true);
    expect(aggregatePanelVerdictsTwin([a, b])).toEqual(res);
  });

  it('a lone CHANGES-REQUESTED blocks approval (W3-AGG1)', () => {
    const res = aggregatePanelVerdicts([APPROVED_SMART, verdictBlock({ member: 'code', verdict: 'CHANGES-REQUESTED' })]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([APPROVED_SMART, verdictBlock({ member: 'code', verdict: 'CHANGES-REQUESTED' })])).toEqual(res);
  });

  it('zero parseable blocks fails closed, never approved_minor (W3-AGG2)', () => {
    const res = aggregatePanelVerdicts([MALFORMED, MALFORMED]);
    expect(res.verdict).toBe('changes_requested');
    expect(res.unparsed.length).toBe(2);
    expect(aggregatePanelVerdictsTwin([MALFORMED, MALFORMED])).toEqual(res);
  });

  it('non-canonical finding formats still classify criticals (W3-AGG3)', () => {
    const loose = [
      '## Reviewer Verdict',
      'MEMBER: sloppy',
      'VERDICT: APPROVED',
      'FINDINGS:',
      'Critical: auth bypass in src/session.js',
      '* IMPORTANT: missing rate limit on login',
      'minor:',
      '- naming nit in src/x.js',
    ].join('\n');
    const res = aggregatePanelVerdicts([loose]);
    expect(res.verdict).toBe('changes_requested');
    expect(res.highSignal.length).toBeGreaterThan(0);
    expect(aggregatePanelVerdictsTwin([loose])).toEqual(res);
  });

  it('fails closed on an empty panel — zero parseable blocks is never a minor approval', () => {
    const res = aggregatePanelVerdicts([]);
    expect(res.verdict).toBe('changes_requested');
    expect(res.agreementMap).toEqual([]);
    expect(res.unparsed).toEqual([]);
    expect(aggregatePanelVerdictsTwin([])).toEqual(res);
  });
});

describe('review-panel-aggregate.mjs CLI', () => {
  it('extracts verdict blocks from task files, prints the map, exits 0', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-panel-'));
    try {
      const taskFile = path.join(dir, 'TASK-001.md');
      fs.writeFileSync(
        taskFile,
        `# TASK-001 — demo\n\n## Goal\n\nx\n\n---\n\n${APPROVED_SMART}\n${APPROVED_CODE}`,
      );
      const run = spawnSync(process.execPath, [CLI, taskFile], { encoding: 'utf8' });
      expect(run.status).toBe(0);
      expect(run.stdout).toContain('VERDICT: approved');
      expect(run.stdout).toContain('AGREEMENT_MAP:');
      expect(run.stdout).toContain('smart');
      expect(run.stdout).toContain('code');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exits 0 even when every block is malformed', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-panel-'));
    try {
      const taskFile = path.join(dir, 'TASK-002.md');
      fs.writeFileSync(taskFile, `# TASK-002 — demo\n\n${MALFORMED}`);
      const run = spawnSync(process.execPath, [CLI, taskFile], { encoding: 'utf8' });
      expect(run.status).toBe(0);
      expect(run.stdout).toContain('UNPARSED');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// VERIFICATION_RERUN NOT_RUN: a reviewer that never executed the required
// verification must not be counted as an approval, even when its prose verdict
// says APPROVED. A read-only review with no executable required checks declares
// `result: N/A — <reason>` (with a placeholder or absent `command:` line) and
// is NOT blocked by this rule.
function verifiedBlock({ member, verdict, result, command = 'yarn test' }) {
  const commandLine = command === null ? '' : `  command: ${command}\n`;
  return `## Reviewer Verdict

VERDICT: ${verdict}
PANEL_MEMBER: ${member}
VERIFICATION_RERUN:
${commandLine}  result: ${result}
NEXT_STATUS_FOR_INDEX: approved
NOTES: -
`;
}

describe('aggregatePanelVerdicts — VERIFICATION_RERUN NOT_RUN never approves', () => {
  it('two APPROVED blocks with NOT_RUN verification are not approved', () => {
    const blocks = [
      verifiedBlock({ member: 'smart', verdict: 'APPROVED', result: 'NOT_RUN — reviewer did not execute yarn test' }),
      verifiedBlock({ member: 'code', verdict: 'APPROVED', result: 'NOT_RUN — sandbox blocked test runner' }),
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('a single NOT_RUN APPROVED block beside a PASS approval does not reach approved', () => {
    const blocks = [
      verifiedBlock({ member: 'smart', verdict: 'APPROVED', result: 'PASS — 1 pass / 0 fail' }),
      verifiedBlock({ member: 'code', verdict: 'APPROVED', result: 'NOT_RUN — no executable check run' }),
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).not.toBe('approved');
    expect(res.verdict).not.toBe('approved_minor');
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('read-only review declaring N/A with a placeholder command (no required checks) is not blocked', () => {
    // `command: -` is the documented placeholder (code-reviewer.md §Output:
    // "exact command, or `-` when N/A") — a genuinely check-free review.
    const blocks = [
      verifiedBlock({ member: 'smart', verdict: 'APPROVED', command: '-', result: 'N/A — read-only review, no executable required checks' }),
      verifiedBlock({ member: 'code', verdict: 'APPROVED', command: '-', result: 'N/A — read-only review, no executable required checks' }),
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('approved');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('inline status on the heading line is honored (NOT_RUN blocks, PASS does not)', () => {
    const inline = (member, line) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN: ${line}\n`;
    const res = aggregatePanelVerdicts([
      inline('smart', 'NOT_RUN — could not execute yarn test in sandbox'),
      inline('code', 'NOT_RUN — timed out before completion'),
    ]);
    expect(res.verdict).toBe('changes_requested');
    const ok = aggregatePanelVerdicts([
      inline('smart', 'PASS — 12 pass / 0 fail'),
      inline('code', 'PASS — 12 pass / 0 fail'),
    ]);
    expect(ok.verdict).toBe('approved');
    expect(aggregatePanelVerdictsTwin([
      inline('smart', 'NOT_RUN — could not execute yarn test in sandbox'),
      inline('code', 'NOT_RUN — timed out before completion'),
    ])).toEqual(res);
  });

  it('a literal template echo (PASS | FAIL | …) is never counted as PASS evidence', () => {
    const echo = (member) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN: PASS | FAIL | NOT_RUN | N/A\n`;
    const res = aggregatePanelVerdicts([echo('smart'), echo('code')]);
    // The echo leaves the status unknown — the blocks still count as plain
    // APPROVED prose verdicts (pre-existing behavior for absent evidence),
    // but they must NOT be upgraded by a fabricated PASS.
    expect(res.verdict).toBe('approved');
    const oneChanges = aggregatePanelVerdicts([echo('smart'), verifiedBlock({ member: 'code', verdict: 'CHANGES-REQUESTED', result: 'FAIL — 1 fail' })]);
    expect(oneChanges.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([echo('smart'), echo('code')])).toEqual(res);
  });
});

// Fail-closed on explicit verification evidence: a re-run that FAILED, or one
// never executed (NOT_RUN), must block approval in EVERY form it is declared —
// including a contradictory header line next to the indented `result:` line.
describe('aggregatePanelVerdicts — VERIFICATION_RERUN FAIL and contradictions fail closed', () => {
  it('explicit FAIL blocks approval even with APPROVED prose verdicts', () => {
    const blocks = [
      verifiedBlock({ member: 'smart', verdict: 'APPROVED', result: 'FAIL — 1 pass / 2 fail' }),
      verifiedBlock({ member: 'code', verdict: 'APPROVED', result: 'FAIL — 0 pass / 1 fail' }),
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('header PASS with contradictory indented result NOT_RUN still blocks', () => {
    const contradictory = (member) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN: PASS\n  result: NOT_RUN — command never executed in this session\n`;
    const res = aggregatePanelVerdicts([contradictory('smart'), contradictory('code')]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([contradictory('smart'), contradictory('code')])).toEqual(res);
  });

  it('header NOT_RUN with contradictory indented result PASS still blocks', () => {
    const contradictory = (member) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN: NOT_RUN — sandbox unavailable\n  result: PASS — 5 pass / 0 fail\n`;
    const res = aggregatePanelVerdicts([contradictory('smart'), contradictory('code')]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([contradictory('smart'), contradictory('code')])).toEqual(res);
  });

  it('one FAIL block beside a clean PASS approval prevents panel approval', () => {
    const blocks = [
      verifiedBlock({ member: 'smart', verdict: 'APPROVED', result: 'PASS — 12 pass / 0 fail' }),
      verifiedBlock({ member: 'code', verdict: 'APPROVED', result: 'FAIL — 11 pass / 1 fail' }),
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('agreeing PASS on header and result line still approves (no false block)', () => {
    const agreeing = (member) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN: PASS\n  result: PASS — 12 pass / 0 fail\n`;
    const res = aggregatePanelVerdicts([agreeing('smart'), agreeing('code')]);
    expect(res.verdict).toBe('approved');
    expect(aggregatePanelVerdictsTwin([agreeing('smart'), agreeing('code')])).toEqual(res);
  });
});

// Fail-closed applicability (review finding): N/A claims inapplicability, but a
// block that ALSO declares an executable command (`command: yarn test`) carries
// the required check in its own evidence — N/A there is a contradiction and must
// fail closed (count as NOT_RUN). A genuinely check-free review (placeholder
// `command: -` or no command line) stays legitimately N/A.
describe('aggregatePanelVerdicts — N/A beside a declared executable command fails closed', () => {
  it('N/A with an executable command (yarn test) blocks approval even with APPROVED prose', () => {
    const blocks = [
      verifiedBlock({ member: 'smart', verdict: 'APPROVED', command: 'yarn test', result: 'N/A — claimed not applicable' }),
      verifiedBlock({ member: 'code', verdict: 'APPROVED', command: 'yarn test', result: 'N/A — claimed not applicable' }),
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('one N/A-with-command block beside a PASS approval still prevents panel approval', () => {
    const blocks = [
      verifiedBlock({ member: 'smart', verdict: 'APPROVED', result: 'PASS — 12 pass / 0 fail' }),
      verifiedBlock({ member: 'code', verdict: 'APPROVED', command: 'yarn lint', result: 'N/A — skipped, looked clean' }),
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('N/A with no command line stays a legitimate no-check review', () => {
    const blocks = [
      verifiedBlock({ member: 'smart', verdict: 'APPROVED', command: null, result: 'N/A — read-only review, no executable required checks' }),
      verifiedBlock({ member: 'code', verdict: 'APPROVED', command: null, result: 'N/A — read-only review, no executable required checks' }),
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('approved');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('N/A inline with an indented executable command child fails closed', () => {
    const block = (member) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN: N/A — read-only\n  command: yarn test\n  result: N/A — never ran\n`;
    const res = aggregatePanelVerdicts([block('smart'), block('code')]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([block('smart'), block('code')])).toEqual(res);
  });
});

// Layout robustness (review finding): the heading regex must not swallow the
// newline before an indented child (`VERIFICATION_RERUN:` with `result:` as its
// FIRST child hid the whole status), repeated VERIFICATION_RERUN headers and
// repeated result lines are ALL read, and FAIL/NOT_RUN dominate every
// contradiction — a reviewer must not be able to bury a blocking status under a
// later-or-earlier PASS line.
describe('aggregatePanelVerdicts — heading layout and repeated evidence fail closed', () => {
  it('result: NOT_RUN as the heading\'s first child blocks approval', () => {
    const block = (member) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN:\n  result: NOT_RUN — required re-run never executed\nNEXT_STATUS_FOR_INDEX: approved\n`;
    const res = aggregatePanelVerdicts([block('smart'), block('code')]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([block('smart'), block('code')])).toEqual(res);
  });

  it('result: FAIL as the heading\'s first child blocks approval', () => {
    const block = (member) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN:\n  result: FAIL — 0 pass / 3 fail\n`;
    const res = aggregatePanelVerdicts([block('smart'), block('code')]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([block('smart'), block('code')])).toEqual(res);
  });

  it('result: NOT_RUN as first child is still read when a PASS header precedes it (repeated headers)', () => {
    const block = (member) => [
      '## Reviewer Verdict',
      `PANEL_MEMBER: ${member}`,
      'VERDICT: APPROVED',
      'VERIFICATION_RERUN: PASS — 12 pass / 0 fail',
      'NEXT_STATUS_FOR_INDEX: approved',
      'VERIFICATION_RERUN:',
      '  result: NOT_RUN — rerun attempted after upstream change, never completed',
      '',
    ].join('\n');
    const res = aggregatePanelVerdicts([block('smart'), block('code')]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([block('smart'), block('code')])).toEqual(res);
  });

  it('contradictory repeated result lines under one header block (FAIL/NOT_RUN dominate)', () => {
    const block = (member) => [
      '## Reviewer Verdict',
      `PANEL_MEMBER: ${member}`,
      'VERDICT: APPROVED',
      'VERIFICATION_RERUN:',
      '  result: PASS — 5 pass / 0 fail',
      '  result: NOT_RUN — second suite never executed',
      '',
    ].join('\n');
    const res = aggregatePanelVerdicts([block('smart'), block('code')]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([block('smart'), block('code')])).toEqual(res);
  });

  it('a PASS buried before a NOT_RUN under one header does not approve', () => {
    const block = (member) => [
      '## Reviewer Verdict',
      `PANEL_MEMBER: ${member}`,
      'VERDICT: APPROVED',
      'VERIFICATION_RERUN:',
      '  result: NOT_RUN — sandbox unavailable',
      '  result: PASS — fabricated after the fact',
      '',
    ].join('\n');
    const res = aggregatePanelVerdicts([block('smart'), block('code')]);
    expect(res.verdict).toBe('changes_requested');
    expect(aggregatePanelVerdictsTwin([block('smart'), block('code')])).toEqual(res);
  });

  it('agreeing PASS header + first-child result PASS still approves (no false block)', () => {
    const block = (member) => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: APPROVED\nVERIFICATION_RERUN: PASS\n  result: PASS — 12 pass / 0 fail\n`;
    const res = aggregatePanelVerdicts([block('smart'), block('code')]);
    expect(res.verdict).toBe('approved');
    expect(aggregatePanelVerdictsTwin([block('smart'), block('code')])).toEqual(res);
  });
});

// Vocabulary alignment (review finding): /ukit:handoff-review and
// /ukit:handoff-fullstack prescribe `critical_block`/`changes_requested`
// (underscore, lowercase) while the parser only accepted hyphen forms — a
// blocking reviewer following the command doc was dropped as unparsed and the
// panel could approve without it. Underscore aliases must parse to the same
// canonical verdicts; an unknown verdict still never votes (named in UNPARSED,
// zero-parseable fails closed).
describe('aggregatePanelVerdicts — underscore verdict aliases parse, blocking never dropped', () => {
  it('VERDICT: critical_block parses as CRITICAL and blocks beside two APPROVED votes', () => {
    const parsed = parseVerdictBlock('VERDICT: critical_block\nPANEL_MEMBER: smart\n');
    expect(parsed).not.toBeNull();
    expect(parsed.verdict).toBe('CRITICAL');
    expect(parseVerdictBlockTwin('VERDICT: critical_block\nPANEL_MEMBER: smart\n').verdict).toBe('CRITICAL');

    const blocks = [
      '## Reviewer Verdict\nPANEL_MEMBER: smart\nVERDICT: critical_block\n',
      '## Reviewer Verdict\nPANEL_MEMBER: code\nVERDICT: APPROVED\n',
      '## Reviewer Verdict\nPANEL_MEMBER: lite\nVERDICT: APPROVED\n',
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('changes_requested');
    expect(res.unparsed).toEqual([]);
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('VERDICT: changes_requested is the same blocking vote as CHANGES-REQUESTED', () => {
    const parsed = parseVerdictBlock('VERDICT: changes_requested\n');
    expect(parsed).not.toBeNull();
    expect(parsed.verdict).toBe('CHANGES-REQUESTED');
    const blocks = [
      '## Reviewer Verdict\nPANEL_MEMBER: smart\nVERDICT: changes_requested\n',
      '## Reviewer Verdict\nPANEL_MEMBER: code\nVERDICT: APPROVED\n',
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('changes_requested');
    expect(res.unparsed).toEqual([]);
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('VERDICT: APPROVED_WITH_MINOR votes as APPROVED-WITH-MINOR (two of them → approved_minor)', () => {
    const parsed = parseVerdictBlock('VERDICT: APPROVED_WITH_MINOR\n');
    expect(parsed).not.toBeNull();
    expect(parsed.verdict).toBe('APPROVED-WITH-MINOR');
    const blocks = [
      '## Reviewer Verdict\nPANEL_MEMBER: smart\nVERDICT: approved_with_minor\n',
      '## Reviewer Verdict\nPANEL_MEMBER: code\nVERDICT: APPROVED_WITH_MINOR\n',
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.verdict).toBe('approved_minor');
    expect(res.unparsed).toEqual([]);
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });

  it('an unknown verdict string still never votes — named in unparsed, never an approval', () => {
    const blocks = [
      '## Reviewer Verdict\nPANEL_MEMBER: smart\nVERDICT: sure looks fine\n',
      '## Reviewer Verdict\nPANEL_MEMBER: code\nVERDICT: APPROVED\n',
    ];
    const res = aggregatePanelVerdicts(blocks);
    expect(res.unparsed.length).toBe(1);
    expect(res.verdict).toBe('approved_minor');
    expect(aggregatePanelVerdictsTwin(blocks)).toEqual(res);
  });
});

describe('twin byte parity', () => {
  it('template_project and .claude twins are byte-identical', () => {
    for (const name of ['handoff-doc-validator.mjs', 'review-panel-aggregate.mjs']) {
      const a = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', name));
      const b = fs.readFileSync(path.join(ROOT, '.claude', 'ukit', 'index', name));
      expect(b.equals(a), `${name} twins diverged`).toBe(true);
    }
  });
});
