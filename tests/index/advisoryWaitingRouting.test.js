// TASK-C89-008 (user-reported hotfix): a turn routed to a mutating lane whose
// honest output is advisory/no-change — the user is waiting on external input
// ("đang chờ kết quả test QAS, không có gì cần sửa") or the correct answer is
// "don't touch anything" — must stop WITHOUT fabricating an edit. The reported
// defect: the Stop hook blocked 9 consecutive stops demanding write-evidence on
// exactly such a waiting turn, because waiting/nothing-to-fix phrasing escaped
// every informational gate (not question-shaped, and "không có gì cần sửa" is
// not covered by the "không (cần) sửa" assertion pattern).
//
// Precedence rule under test: a real implement order OUTSIDE the waiting clause
// still wins ("waiting for CI results, then fix the null check" stays mutating);
// verbs inside a waiting clause belong to the wait, not to the request.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { deriveTaskRoute } from '../../src/index/taskRouting.js';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-advisory-wait-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const advisoryPrompts = [
  // The reported incident shape: waiting on external results, nothing to change.
  ['vi: waiting + nothing to fix', 'đang chờ kết quả test QAS, không có gì cần sửa'],
  ['vi: waiting on result only', 'đang chờ kết quả test QAS'],
  ['vi: nothing needs fixing', 'không có gì phải sửa'],
  ['vi: waiting for report', 'đang đợi kết quả QAS, không có gì thay đổi'],
  // 'đợi' (wait) folds to 'doi' — the same token as 'đổi' (change), a mutation
  // verb. The wait-object list must strip 'đợi CI xong' or its residue is read
  // as a surviving order. Guarded by 'đổi màu nền đi' staying mutating below.
  ['vi: wait-CI + deferred fix', 'đợi CI xong đi, chưa cần sửa'],
  ['en: waiting + nothing to fix', 'waiting for QAS test results, nothing to fix'],
  ['en: awaiting feedback, nothing to change', 'awaiting CI feedback, nothing needs changing'],
];

const mutatingPrompts = [
  // Regression guards: the escape must not weaken real implement lanes.
  ['en: direct fix order', 'fix the null check'],
  ['en: waiting clause + surviving order', 'waiting for CI results, then fix the null check'],
  ['vi: waiting clause + surviving order', 'đang chờ kết quả nhưng sửa file này đi'],
  // 'đổi' (change) is a real mutation verb — only 'đợi <waitable>' strips.
  ['vi: doi-folded real change order', 'đổi màu nền đi'],
];

describe('waiting/advisory turns carry no write debt (C89-008)', () => {
  describe.each(advisoryPrompts)('src canonical: %s', (_name, promptText) => {
    it('routes informational with no completion debt', async () => {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });
      expect(route.routingContext.executionMode).toBe('informational');
      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.completionState).toBeNull();
      expect(route.routeSummary.continuationState?.reasons ?? [])
        .not.toContain('missing-write-evidence');
    });
  });

  describe.each(mutatingPrompts)('src canonical regression: %s', (_name, promptText) => {
    it('keeps the mutating lane and write-evidence gate', async () => {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });
      expect(route.routingContext.executionMode).not.toBe('informational');
      expect(route.routeSummary.completionState?.missingEvidence).toContain('write-evidence');
    });
  });

  it('repeat advisory turns do not escalate the write demand (no stuck-risk false positive)', async () => {
    // Two consecutive waiting turns: each must resolve informational with an
    // empty continuation contract — a rising write demand or a 'real-blocker'
    // only stop would re-create the reported 9-stop loop.
    for (const promptText of [
      'đang chờ kết quả test QAS, không có gì cần sửa',
      'vẫn đang chờ kết quả test QAS',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });
      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.completionState).toBeNull();
      expect(route.routeSummary.continuationState?.required ?? false).toBe(false);
      expect(route.routeSummary.continuationState?.stopAllowedOnlyFor ?? []).toEqual([]);
    }
  });

  it('stop gate releases an informational route without a write receipt', () => {
    // The ledger end of the contract: the turn the router labeled advisory
    // must be able to stop silently — no 'missing write-evidence' block.
    const result = evaluateCompletion({
      state: {
        routeSummary: { executionMode: 'informational' },
        routingContext: { executionMode: 'informational' },
      },
      ledger: {},
      cwd: tmpDir,
    });
    expect(result.continue).toBe(false);
    expect(result.missingEvidence ?? []).toEqual([]);
  });

  describe.each([...advisoryPrompts, ...mutatingPrompts])('mirror parity: %s', (_name, promptText) => {
    it('route-task.mjs emits the same verdict as src', async () => {
      const { routeTask } = await loadRouteTaskModule();
      const [canonical, mirror] = await Promise.all([
        deriveTaskRoute({ rootDir: tmpDir, promptText }),
        routeTask({ rootDir: tmpDir, promptText, adapter: 'claude', commandNamespace: '.claude' }, { deadlineMs: 20_000 }),
      ]);
      expect(mirror.routeSummary.executionMode).toBe(canonical.routingContext.executionMode);
    });
  });
});
