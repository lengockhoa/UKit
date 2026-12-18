// @test-size small
// Owner report (2026-12-11): "tạo file PRD y chang QAS" produced an incomplete copy under v5 — the
// exact-copy wording was not recognised as a clone ask, routed `simple`, and the advisory never asked
// for a full source inventory. Guards detection, the disjoint reference flag and the inventory advice.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveRouteOrchestrationSignals } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sig = (promptText) => deriveRouteOrchestrationSignals({ promptText });

describe('exact-copy / parity asks count as clone asks', () => {
  it.each([
    'tạo file PRD y chang QAS, không được sót',
    'giống hệt màn hình Order',
    'make an identical copy of the orders schema',
    'copy schema từ QAS sang PRD',
    'replicate the billing module',
    'keep schema parity between staging and prod',
  ])('%s -> cloneIntent + parityIntent', (prompt) => {
    expect(sig(prompt)).toMatchObject({ cloneIntent: true, parityIntent: true });
  });

  it('a plain reference ask stays a reference ask, not a clone', () => {
    expect(sig('làm giống trang Customer')).toMatchObject({ referenceTarget: true, cloneIntent: false, parityIntent: false });
  });

  it('a generic clone ask is a clone without the parity flag', () => {
    expect(sig('clone the Customer page')).toMatchObject({ cloneIntent: true, parityIntent: false });
  });

  it.each([
    'fix the login button color',
    'Move the unit test to production folder',
    'Fix the dev to live redirect',
    'Viết test không được sót case nào',
    'không thiếu edge case',
    'Add a replicate function',
    'the result must be identical to the expected output',
    'write an exact copy constructor',
    'keep the docs in parity with source',
    'why does the UAT to PRD job fail?',
  ])('ordinary ask %s raises neither flag', (prompt) => {
    expect(sig(prompt)).toMatchObject({ cloneIntent: false, parityIntent: false });
  });

  it('a question about an env move counts only with a change verb', () => {
    expect(sig('can you copy schema from QAS to PRD?')).toMatchObject({ parityIntent: true });
  });

  it('a dev->prod move counts only with a migrate/deploy/sync verb', () => {
    expect(sig('sync schema from dev to prod')).toMatchObject({ parityIntent: true });
  });
});

describe('clone/parity guidance asks for a full inventory', () => {
  it('the router advisory requires inventory, build, diff and gap closing', () => {
    const src = fs.readFileSync(path.join(REPO, 'template_project/.claude/ukit/runtime/skill-router-core.mjs'), 'utf8');
    expect(src).toMatch(/Clone\/parity — nothing may be missed: \(1\) inventory EVERY source item/);
    expect(src).toMatch(/diff target vs source/);
  });

  it('the feature-implementation playbook carries the parity rule on every copy', () => {
    for (const p of ['template_user/playbooks/feature-implementation.md', 'src/index/taskRouting.js', 'template_project/.claude/ukit/index/route-task.mjs']) {
      expect(fs.readFileSync(path.join(REPO, p), 'utf8')).toMatch(/Clone\/exact copy \("nhân bản X", "y chang", QAS→PRD\) → list every source item/);
    }
  });
});
