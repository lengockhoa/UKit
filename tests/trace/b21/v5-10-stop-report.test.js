// @test-size medium
// b21 lane 2 — owner-facing Vietnamese report, scoped owner STOP/resume, original+steering retention, closure seeding.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { languageInstruction, checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionOwnerStopFor, readPlan, nextStep, setPlan, startJob } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive, writeJsonAtomicFile } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { listPrompts, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';

afterEach(cleanRoots);
const say = (c, sid, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, hook_event_name: 'UserPromptSubmit', prompt } });
const midOf = (c, sid) => readActive(c.projectRoot).sessions[sid].missionId;
const fork = (c) => { const a = readActive(c.projectRoot); a.activeMissionId = null; writeJsonAtomicFile(path.join(c.projectRoot, '.ukit', 'storage', 'mission', 'active.json'), a); };
const WORK = 'implement the export feature in src/export.js';
const VI_OK = [
  'Đã làm: thêm nút xuất báo cáo vào trang báo cáo và cập nhật tài liệu.',
  'Đã kiểm chứng: chạy `npx vitest run tests/export.test.js` thành công, tệp `dist/ukit-5.0.15.tgz` đã được tạo.',
  'Cần làm thêm: chủ dự án quyết định tên nhãn cuối cùng cho nút.',
].join('\n');
const EN = [
  'Done: added the export button to the report page and updated the docs.',
  'Verified: ran `npx vitest run tests/export.test.js` successfully and built `dist/ukit-5.0.15.tgz`.',
  'Remaining: the owner picks the final label for the button.',
].join('\n');

describe('b21 l2: owner-facing final result in Vietnamese', () => {
  it('[V5-10:017] [V5-08:017] the final-report instruction asks for Vietnamese whether the owner wrote in English or Vietnamese', () => {
    const en = languageInstruction({ lang: 'en', promptId: 'P-1', delivery: 'vi' });
    const vi = languageInstruction({ lang: 'vi', promptId: 'P-2', delivery: 'vi' });
    for (const s of [en, vi]) {
      expect(s).toMatch(/Final report to owner: Vietnamese, sections Đã làm \/ Đã kiểm chứng \/ Cần làm thêm/);
    }
    // the report checker enforces it: an English final report fails, the Vietnamese one passes
    expect(checkOwnerReport({ reply: EN, delivery: 'vi' }).findings.map((f) => f.code)).toContain('wrong-language');
    expect(checkOwnerReport({ reply: VI_OK, delivery: 'vi' })).toEqual({ ok: true, findings: [] });
    // counterfactual: only an explicit non-vi delivery drops the instruction
    expect(languageInstruction({ lang: 'en', promptId: 'P-3', delivery: 'en' })).not.toMatch(/Vietnamese/);
  });

  it('[V5-10:207] a Vietnamese final report keeps exact command and artifact identifiers; altered identifiers are flagged', () => {
    const lits = ['npx vitest run tests/export.test.js', 'dist/ukit-5.0.15.tgz'];
    expect(checkOwnerReport({ reply: VI_OK, delivery: 'vi', requiredLiterals: lits })).toEqual({ ok: true, findings: [] });
    const altered = VI_OK.replace('npx vitest run tests/export.test.js', 'npx vitest run tests/export').replace('ukit-5.0.15.tgz', 'ukit-5.0.16.tgz');
    const r = checkOwnerReport({ reply: altered, delivery: 'vi', requiredLiterals: lits });
    expect(r.ok).toBe(false);
    expect(r.findings.filter((f) => f.code === 'literal-altered').map((f) => f.detail)).toEqual(lits);
    // the identifiers alone in an English report do not make it a Vietnamese report
    expect(checkOwnerReport({ reply: EN, delivery: 'vi', requiredLiterals: lits }).findings.map((f) => f.code)).toEqual(['wrong-language', 'missing-section']);
  });
});

describe('b21 l2: authenticated owner STOP and explicit scoped resume', () => {
  it('[V5-08:165] only an explicit owner work order in the stopped task resumes it; acknowledgements and questions do not, and other tasks are unaffected', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    await say(c, 'A', 'stop');
    const midA = midOf(c, 'A');
    expect(missionOwnerStopFor(c.projectRoot, ['A'])).toBe(true);
    for (const keep of ['ok', 'what is the status?', 'đừng publish nhé']) {
      await say(c, 'A', keep);
      expect(missionOwnerStopFor(c.projectRoot, ['A'])).toBe(true);
    }
    // an unrelated mission (another session bound elsewhere) is not stopped and its own prompts cannot lift A's STOP
    fork(c);
    await say(c, 'B', 'add pagination to the audit table in src/audit.js');
    expect(midOf(c, 'B')).not.toBe(midA);
    expect(missionOwnerStopFor(c.projectRoot, ['B'])).toBe(false);
    expect(missionOwnerStopFor(c.projectRoot, ['A'])).toBe(true);
    // an explicit work order in the stopped task resumes it
    await say(c, 'A', 'tiếp tục implement the export feature');
    expect(missionOwnerStopFor(c.projectRoot, ['A'])).toBe(false);
  });

  it('[V5-08:373] STOP holds across input variations (English, Vietnamese, punctuation/case) and blocks new jobs while it stands', async () => {
    for (const word of ['stop', 'STOP!', 'dừng lại', 'Dừng lại.']) {
      const c = await setup('A');
      await say(c, 'A', WORK);
      const mid = midOf(c, 'A');
      await setPlan({ projectRoot: c.projectRoot, missionId: mid, objective: 'export', milestones: [{ id: 'M1', title: 'x' }] });
      await say(c, 'A', word);
      expect(listPrompts(c.projectRoot, mid).at(-1)).toMatchObject({ origin: 'user', ownerStop: true });
      expect(nextStep(readPlan(c.projectRoot, mid)).kind).toBe('stopped');
      expect(await startJob({ projectRoot: c.projectRoot, missionId: mid, jobId: `j-${word}`, kind: 'test' })).toMatchObject({ ok: false, reason: 'owner-stop' });
      for (const ack of ['ok', 'ừ', 'yes', '👍']) await say(c, 'A', ack);
      expect(missionOwnerStopFor(c.projectRoot, ['A'])).toBe(true);
      cleanRoots();
    }
    // counterfactual: a prompt merely mentioning stopping a timer is work, not an owner STOP
    const c = await setup('A');
    await say(c, 'A', 'add a stop button to the timer component in src/timer.js');
    expect(missionOwnerStopFor(c.projectRoot, ['A'])).toBe(false);
  });
});

describe('b21 l2: original requirement and steering stay reachable', () => {
  it('[V5-10:443] the exact original prompt and the latest owner steering are both reachable after a restore', async () => {
    const c = await setup('A');
    const ORIGINAL = 'Add a CSV export to the reports page with columns date, amount and status.';
    const STEER = 'Also include the customer name column in the CSV export.';
    await say(c, 'A', ORIGINAL);
    await say(c, 'A', STEER);
    const mid = midOf(c, 'A');
    const prompts = listPrompts(c.projectRoot, mid).filter((p) => p.origin === 'user');
    expect(prompts.map((p) => p.text)).toEqual([ORIGINAL, STEER]);
    const out = (await renderRestore({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'A' })).text;
    expect(out).toContain(ORIGINAL.slice(0, 60));
    expect(out).toContain(STEER.slice(0, 50));
  });

  it('[V5-10:443] a superseding owner steering keeps the exact original reachable next to the latest steering', async () => {
    const c = await setup('A');
    const ORIGINAL = 'Add a CSV export to the reports page with columns date, amount and status.';
    const STEER = 'Actually, change the CSV export to also include the customer name column.';
    await say(c, 'A', ORIGINAL);
    await say(c, 'A', STEER);
    const mid = midOf(c, 'A');
    const users = listPrompts(c.projectRoot, mid).filter((p) => p.origin === 'user');
    expect(users.map((p) => p.text)).toEqual([ORIGINAL, STEER]);
    const g = await loadGraph({ projectRoot: c.projectRoot, missionId: mid });
    const live = Object.values(g.state.reqs).filter((r) => r.status === 'active');
    expect(live.map((r) => r.promptId)).toEqual([users[1].promptId]);
    const out = (await renderRestore({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'A' })).text;
    expect(out).toContain(`objective ${users[0].promptId}: ${ORIGINAL}`);
    expect(out).toContain(STEER.slice(0, 60));
  });
});

describe('b21 l2: closure over verified, unavailable and unmet items', () => {
  it('[V5-10:402] with one verified item, one unavailable check and one unmet deliverable only the verified one counts', async () => {
    const c = await setup();
    const g = await loadGraph(c);
    const mk = async (text, i) => {
      const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
      const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
      const t = g.addTask({ reqIds: [rq.id], title: `t${i}`, paths: [] });
      return { rq: rq.id, ac: g.addAc({ taskId: t.id, reqId: rq.id }).id };
    };
    const v = await mk('Add the export button to the report page.', 0);
    const u = await mk('Add the import dialog to the settings page.', 1);
    const m = await mk('Add pagination to the audit table.', 2);
    expect(g.recordEvidence(v.ac, { kind: 'test', ref: 'vitest export 3 passed' })).toBe(true);
    expect(g.recordEvidence(u.ac, { kind: 'test', ref: 'unavailable: live gateway not reachable' })).toBe(false);
    expect(g.lastRejection).toBe('unavailable-evidence');
    await persistGraph(g, c);
    const r = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(r.verdict).toBe('not-closable');
    expect(r.requirements).toEqual({ total: 3, satisfied: 1 });
    expect(r.unverified.map((x) => x.id).sort()).toEqual([u.rq, m.rq].sort());
    expect(r.unverified.map((x) => x.id)).not.toContain(v.rq);
  });
});

describe('b21 l2: checkout / project identity mismatch is reconciled before use', () => {
  it('[V5-08:199] [V5-08:396] a restore in another checkout, on another branch or under a foreign controller says RECONCILE BEFORE MUTATING; a matching one does not', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    const mid = midOf(c, 'A');
    const same = await renderRestore({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'A' });
    expect(same.mismatches).toEqual([]);
    expect(same.text).not.toContain('RECONCILE BEFORE MUTATING');
    // the same mission store copied into another project root
    const other = mkRoot();
    fs.cpSync(path.join(c.projectRoot, '.ukit'), path.join(other, '.ukit'), { recursive: true });
    const moved = await renderRestore({ projectRoot: other, missionId: mid, sessionKey: 'A' });
    expect(moved.mismatches).toContain('project root differs from mission repository');
    expect(moved.text).toMatch(/^RECONCILE BEFORE MUTATING: .*project root differs from mission repository/m);
    // a different repository root reported by git
    const repo = await renderRestore({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'A', git: { repoRoot: other } });
    expect(repo.mismatches).toContain('repository root differs from mission repository');
    // another live controller owns the mission
    await acquireController({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'B', ttlMs: 60_000 });
    const foreign = await renderRestore({ projectRoot: c.projectRoot, missionId: mid, sessionKey: 'A' });
    expect(foreign.mismatches.some((m) => /^controller lease held by B \(generation 1\), not by this session$/.test(m))).toBe(true);
  });
});
