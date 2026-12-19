// @test-size medium — read-only over the committed tree + git plumbing; the "new consumer" is this
// batch-34 driving test itself, reusing the committed batch-33 closure evidence for subsequent
// authorized v5 work.
// b34 lane P, family 498 ("Keep task evidence and decisions reusable for subsequent authorized v5
// workstreams.", textSha 50c93dbe703774a0) — V5-07 + V5-08. One per-workstream it() per pooled row:
// the committed batch-33 closure evidence (docs/release/evidence/v5-batch33-closures.json) is
// located, re-validated NOW (outcome accepted, textSha equal to the current ledger textSha, every
// cited ref resolving in the current tree by tracked file + exact it() title), the recorded
// first-seam decision is re-verified against the current git history, and the batch-33 accepted-set
// decision is consumed to gate this batch (no batch-34 lane-P row duplicates an already-accepted
// batch-33 item). Per-workstream record bases are pinned in p-helpers.mjs (basis498); the ledger
// flip happens later via the auditor-gated apply script — this file produces evidence only.
// Cases: 2 (one per pooled row) + 1 shared reuse-contract case.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PRIOR_498, ROOT, ROWS, basis498, expectSentenceIdentity, ledgerRow,
} from './p-helpers.mjs';

const B33_EVIDENCE = path.join(ROOT, 'docs/release/evidence/v5-batch33-closures.json');
const SEAM_FILE = path.join(ROOT, 'src/core/installJournal.js');

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A cited ref resolves in the CURRENT tree: `test:` refs by tracked file + the exact it() title the
// ref cites; `doc:` refs by the cited doc file being tracked and present.
const refResolves = (ref) => {
  const text = String(ref);
  const testMatch = text.match(/^test:\s*(\S+)\#(.+)$/);
  if (testMatch) {
    const [, file, title] = testMatch;
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) return { ok: false, reason: `file missing: ${file}` };
    const tracked = git(['ls-files', '--', file]);
    if (!tracked) return { ok: false, reason: `file not git-tracked: ${file}` };
    // the exact it() title, byte-exact, allowing either quote style
    const titleRe = new RegExp(`it\\((['\"])${escapeRe(title)}\\1`);
    if (!titleRe.test(fs.readFileSync(abs, 'utf8'))) return { ok: false, reason: `title not present in ${file}: ${title.slice(0, 80)}` };
    return { ok: true, file, title };
  }
  const docMatch = text.match(/^doc:\s*(\S+)$/);
  if (docMatch) {
    const [, file] = docMatch;
    if (!fs.existsSync(path.join(ROOT, file))) return { ok: false, reason: `doc missing: ${file}` };
    if (!git(['ls-files', '--', file])) return { ok: false, reason: `doc not git-tracked: ${file}` };
    return { ok: true, file };
  }
  return { ok: false, reason: `unrecognized ref scheme: ${text.slice(0, 80)}` };
};

describe('b34 process-step lane, family 498 — batch-33 task evidence and decisions kept reusable for subsequent authorized v5 workstreams', () => {
  it('498 reuse contract: the committed batch-33 closure evidence loads, is internally consistent and gates this batch', () => {
    const evidence = JSON.parse(fs.readFileSync(B33_EVIDENCE, 'utf8'));
    expect(evidence.batch, 'the evidence doc declares its batch').toBe('b33');
    expect(evidence.entries.length, 'the evidence doc carries the closure entries').toBeGreaterThan(100);
    // every entry is shape-complete — the reusable artifact is machine-checkable, not prose
    for (const entry of evidence.entries) {
      expect(entry.item, 'each entry names its item').toBeTruthy();
      expect(entry.textSha, 'each entry carries its textSha').toMatch(/^[0-9a-f]{16}$/);
      expect(entry.outcome, 'each entry carries an outcome').toBeTruthy();
      expect(entry.basis, 'each entry carries its dated record basis').toBeTruthy();
      if (entry.outcome === 'accepted') {
        expect((Array.isArray(entry.refs) && entry.refs.length > 0) || typeof entry.ref === 'string',
          `${entry.item}: accepted entries cite at least one ref`).toBe(true);
      } else {
        expect(entry.reason ?? entry.basis, `${entry.item}: non-accepted entries carry their disposition`).toBeTruthy();
      }
    }
    // the DECISION is consumed: the accepted set is the gate for this batch
    const accepted = new Set(evidence.entries.filter((e) => e.outcome === 'accepted').map((e) => e.item));
    expect(accepted.size, 'the accepted set is non-empty and consumable').toBeGreaterThan(50);
    // no batch-34 lane-P row duplicates an already-accepted batch-33 item
    const b34Items = ROWS.map((r) => r.item);
    const overlap = b34Items.filter((item) => accepted.has(item));
    expect(overlap, 'the batch-34 lane-P row set is disjoint from the batch-33 accepted set').toEqual([]);
  });

  const drive498 = (ws) => {
      expectSentenceIdentity(ws, '498');
      const evidence = JSON.parse(fs.readFileSync(B33_EVIDENCE, 'utf8'));
      for (const item of PRIOR_498[ws]) {
        // locate the prior record by item — the reusable evidence, found by the new consumer
        const entry = evidence.entries.find((e) => e.item === item);
        expect(entry, `${ws}:498 the prior record ${item} is locatable in the committed batch-33 evidence`).toBeTruthy();
        // re-validate NOW: outcome accepted
        expect(entry.outcome, `${ws}:498 ${item} outcome is accepted`).toBe('accepted');
        // re-validate NOW: textSha equal to the CURRENT ledger textSha (identity held across batches)
        const [ledgerWs, ledgerId] = item.split(':');
        expect(entry.textSha, `${ws}:498 ${item} textSha matches the current ledger`).toBe(ledgerRow(ledgerWs, ledgerId).textSha);
        // re-validate NOW: every cited ref resolves in the current tree
        const citations = [...(Array.isArray(entry.refs) ? entry.refs : []), ...(typeof entry.ref === 'string' ? [entry.ref] : [])];
        const resolutions = citations.map(refResolves);
        for (const r of resolutions) {
          expect(r.ok, `${ws}:498 ${item} ref resolves in the current tree (${r.file ?? r.reason}#${(r.title ?? '').slice(0, 60)})`).toBe(true);
        }
        if (item.endsWith(':037')) {
          // re-verify the recorded first-seam DECISION against the current git history: the pinned
          // commit exists and the pinned seam file still carries the production seam
          const seam = String(entry.basis).match(/first-seam commit ([0-9a-f]{40})/);
          expect(seam, `${ws}:498 ${item} basis pins the first-seam commit`).toBeTruthy();
          const sha = seam[1];
          expect(() => git(['cat-file', '-e', `${sha}^{commit}`]),
            `${ws}:498 the pinned first-seam commit ${sha.slice(0, 8)} exists in the current history`).not.toThrow();
          expect(fs.readFileSync(SEAM_FILE, 'utf8'), `${ws}:498 the pinned seam file still carries the UKIT_TEST_FAULT_AT seam`).toContain('UKIT_TEST_FAULT_AT');
        } else {
          // the 455 record pins the two observation sources its decision rests on — still asserted
          expect(String(entry.basis), `${ws}:498 ${item} basis pins the packaged-artifact observation`).toContain('packaged');
          expect(String(entry.basis), `${ws}:498 ${item} basis pins the deterministic-fixture observation`).toContain('fixture');
        }
      }
      // the pinned per-workstream record (rows-file basis) states the reuse contract
      const basis = basis498(ws);
      expect(basis.includes(`${ws}:498 dated record (recorded 2026-12-19)`), `${ws}:498 the record is dated`).toBe(true);
      expect(basis, `${ws}:498 the record names the reused evidence doc`).toContain('docs/release/evidence/v5-batch33-closures.json');
      expect(basis, `${ws}:498 the record names the prior records it reuses`).toContain(PRIOR_498[ws].join(', '));
      expect(basis, `${ws}:498 the record names the first-seam decision`).toContain('080f5542');
      expect(basis, `${ws}:498 the record names the accepted-set gating decision`).toContain('already-accepted batch-33 item');
      expect(basis, `${ws}:498 the record cites the family driving test by its exact title`).toContain(`p-reuse-498.test.js#[${ws}:498]`);
  };
  // literal per-row it() titles — the rows-file refs cite them byte-exact
  it('[V5-07:498] batch-33 task evidence and decisions are kept reusable: a new subsequent-workstream consumer re-validates and reuses them', () => drive498('V5-07'), 30_000);
  it('[V5-08:498] batch-33 task evidence and decisions are kept reusable: a new subsequent-workstream consumer re-validates and reuses them', () => drive498('V5-08'), 30_000);
});
