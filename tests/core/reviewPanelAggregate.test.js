import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { aggregatePanelVerdicts } from '../../src/core/reviewPanelAggregate.js';
import { aggregatePanelVerdicts as aggregatePanelVerdictsTwin } from '../../template_project/.claude/ukit/index/review-panel-aggregate.mjs';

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

describe('twin byte parity', () => {
  it('template_project and .claude twins are byte-identical', () => {
    for (const name of ['handoff-doc-validator.mjs', 'review-panel-aggregate.mjs']) {
      const a = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', name));
      const b = fs.readFileSync(path.join(ROOT, '.claude', 'ukit', 'index', name));
      expect(b.equals(a), `${name} twins diverged`).toBe(true);
    }
  });
});
