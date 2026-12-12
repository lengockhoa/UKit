// @test-size medium
// V5-20 wave 16: generated operational artifacts (Plan render, Unic Decision request text, Playbook files, Goal and
// worker packets) follow the English working context for a Vietnamese master while owner quotes stay verbatim.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots } from './_wp3-helpers.js';
import { detectLanguage } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { renderPlan, readPlan, setPlan, setPlanBlocker } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { goalStatus, renderGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { RUNTIME_DECISIONS } from '../../src/decision/runtimeDecide.js';
import { viMission, worker } from './w162LanguageHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const PLAYBOOKS = path.resolve('template_user/playbooks');
const DIACRITIC = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/iu;

describe('V5-20 english plan, decision and playbook artifacts', () => {
  // V5-20 #124
  it('the plan render of a vietnamese mission is english framing around the owner objective quoted verbatim', async () => {
    const c = await viMission();
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'Giữ nguyên cột `total_vnd` trong bảng báo cáo', milestones: [{ id: 'M1', title: 'Implement the column guard', acceptance: 'tests pass' }] });
    await setPlanBlocker({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'B1', cause: 'owner decision pending', prerequisite: 'owner picks the column format' });
    const text = renderPlan(readPlan(c.projectRoot, c.missionId));
    expect(text).toContain('PLAN r');
    expect(text).toContain('milestones 0/1 done (parent active)');
    expect(text).toContain('blocked: B1 needs owner picks the column format');
    const framing = text.replace('Giữ nguyên cột `total_vnd` trong bảng báo cáo', '');
    expect(detectLanguage(framing).lang).toBe('en');
    expect(framing).not.toMatch(DIACRITIC);
    expect(text).toContain('Giữ nguyên cột `total_vnd` trong bảng báo cáo');
  });

  // V5-20 #124
  it('every unic decision request instruction and candidate is english', () => {
    expect(RUNTIME_DECISIONS.length).toBeGreaterThan(0);
    for (const d of RUNTIME_DECISIONS) {
      const text = `${d.instruction} ${(d.candidates || []).join(' ')}`;
      expect(text, d.decisionKey).not.toMatch(DIACRITIC);
      expect(detectLanguage(text).lang, d.decisionKey).toBe('en');
    }
  });

  // V5-20 #124
  it('every shipped playbook is written in english and keeps vietnamese only inside quoted owner phrases', () => {
    const files = fs.readdirSync(PLAYBOOKS).filter((f) => f.endsWith('.md'));
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const f of files) {
      const body = fs.readFileSync(path.join(PLAYBOOKS, f), 'utf8');
      const unquoted = body.replace(/"[^"]{0,90}"/g, ' ').replace(/`[^`\n]*`/g, ' ');
      expect(unquoted, f).not.toMatch(DIACRITIC);
      expect(detectLanguage(unquoted).lang, f).toBe('en');
    }
  });

  // V5-20 #322
  it('the goal render and the worker packet of a vietnamese mission are english framing around quoted requirements', async () => {
    const c = await viMission();
    const d = await worker(c, 'w1', 'T-1', 'Implement the bound task and keep the export module unchanged.');
    const packet = d.verdict.additionalContext;
    const quoted = packet.replace(/^- R-\d \(P-1 \d+-\d+\): .*$/gm, '');
    expect(packet).toMatch(/^- R-\d \(P-1 \d+-\d+\): Phải giữ nguyên nhãn/m);
    expect(quoted).not.toMatch(DIACRITIC);
    const gs = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    const goal = renderGoal(gs);
    expect(goal.replace(/P-1[^\n]*/g, '')).not.toMatch(DIACRITIC);
    expect(gs.dispatches.map((x) => x.toolUseId)).toEqual(['w1']);
  });
});
