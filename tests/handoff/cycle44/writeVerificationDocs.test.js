#!/usr/bin/env node
/**
 * TASK-003 (cycle 44) — state-file write-verification rule in the handoff
 * procedure docs.
 *
 * node:test handoff suite (`tests/handoff/**` is intentionally excluded from the
 * Vitest glob; run with `node --test <file>`). The omp Write tool's own open()
 * can fail transiently (EAGAIN, live-reproduced on SPEC.md/PLAN.md during
 * planning) and the harness binary is unpatchable from here — so the procedure
 * must turn a silent lost write into a verified one. Four contracts are pinned:
 *
 *   1. handoff-fullstack.md defines one named rule block AND references it at
 *      ≥2 state-file write sites (P2 INDEX/ACTIVE writes, Phase F reset, …) —
 *      a defined-but-unreferenced rule protects nothing;
 *   2. handoff-clear.md applies the same rule to its archive/reset writes;
 *   3. the rule prescribes all three behaviors — read-back of the marker just
 *      written, exactly one retry on mismatch, and a loud STOP on persistent
 *      failure (never continue on unverified state);
 *   4. the rule names every state file it guards — INDEX.md, ACTIVE.md,
 *      RUN.md, SPEC.md, PLAN.md, tasks/TASK-*.md — so no write site can claim
 *      it was out of scope.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FULLSTACK = path.join(ROOT, 'template_project', '.claude', 'commands', 'ukit', 'handoff-fullstack.md');
const CLEAR = path.join(ROOT, 'template_project', '.claude', 'commands', 'ukit', 'handoff-clear.md');

const fullstack = fs.readFileSync(FULLSTACK, 'utf8');
const clear = fs.readFileSync(CLEAR, 'utf8');

/**
 * Extract the named rule block: from its heading through the line before the
 * next heading of any level. Returns '' when the heading is absent.
 */
function ruleBlock(md) {
  const m = md.match(/^#{2,4}\s+.*state-file write verification.*$/im);
  if (!m) return '';
  const rest = md.slice(m.index + m[0].length);
  const end = rest.search(/^#{1,4}\s/m);
  return end === -1 ? rest : rest.slice(0, end);
}

const RULE_REF = /verify the write/gi;

test('handoff-fullstack.md defines the rule once and references it at >=2 write sites', () => {
  const block = ruleBlock(fullstack);
  assert.notEqual(block, '', 'no "state-file write verification" rule block found in handoff-fullstack.md');

  // Reference sites live OUTSIDE the block — strip it before counting so the
  // definition cannot satisfy its own reference quota.
  const outside = fullstack.replace(block, '');
  const refs = outside.match(RULE_REF) || [];
  assert.ok(
    refs.length >= 2,
    `expected >=2 "verify the write" reference sites outside the rule block, found ${refs.length}`,
  );
});

test('handoff-clear.md applies the rule to its INDEX/ACTIVE reset writes', () => {
  assert.match(clear, /verify the write/i, 'handoff-clear.md never invokes the write-verification rule');
  assert.match(clear, /read[- ]?back|read it back/i, 'handoff-clear.md rule lacks read-back semantics');
  // The reset step is where INDEX.md/ACTIVE.md are rewritten — the rule must
  // sit in that context, not in an unrelated section.
  const resetStep = clear.slice(clear.search(/reset state files/i));
  assert.match(resetStep, /verify the write/i, 'rule is not applied at the state-file reset step');
});

test('the rule prescribes read-back + one retry + stop-on-persistent-failure', () => {
  const block = ruleBlock(fullstack);
  assert.notEqual(block, '', 'rule block missing');
  assert.match(block, /read[- ]?back|read it back/i, 'rule lacks read-back verification');
  assert.match(block, /retry[^.\n]*once|once[^.\n]*retry|one retry/i, 'rule lacks the single-retry bound');
  assert.match(block, /stop/i, 'rule lacks the stop-on-persistent-failure behavior');
  assert.match(block, /unverified|persistent/i, 'rule does not forbid continuing on unverified state');
});

test('the rule names every handoff state file it guards', () => {
  const block = ruleBlock(fullstack);
  assert.notEqual(block, '', 'rule block missing');
  for (const name of ['INDEX.md', 'ACTIVE.md', 'RUN.md', 'SPEC.md', 'PLAN.md']) {
    assert.ok(block.includes(name), `rule block does not name ${name}`);
  }
  assert.match(block, /TASK-\*|tasks\//i, 'rule block does not cover tasks/TASK-*.md');
});
