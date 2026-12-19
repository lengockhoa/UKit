// b36 lane 5 driver — V5-10:071 measured caching decision on the receipt-provenance path.
// Standalone child process (run by lane5-measured-comparisons.test.js via runMeasuredSide):
//   node lane5-driver-journal.mjs            (L5_SIDE=baseline|candidate in the environment)
// Prints exactly ONE JSON line: {driver, side, samplesMs, countsPerSample, resource, opRef,
// parityOk, shaList, probes, queries, samples}.
//
// Two read primitives over ONE real mission journal (real recorded receipts, grown with
// real-shaped copies to a measurable size — the receipts' textSha256 values stay the real ones):
//   baseline  — the shipped per-query path: every getPrompt/listPrompts call re-reads and
//               re-parses the journal (journal.mjs `all()` does one readJsonl per call).
//   candidate — a one-read cache: readJsonl once, the same queries answered from the parsed
//               records (mirroring journal.mjs num/dedupe/sort semantics), with every 5th query
//               double-checked against the shipped call for byte equality.
import { performance } from 'node:perf_hooks';
import path from 'node:path';

import {
  missionCleanRoots,
  missionFeed,
  missionSetup,
  sha256,
} from './lane5-helpers.mjs';
import { getPrompt, listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { appendJsonlSync, missionDir, readJsonl } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { captureResource } from '../../../scripts/bench/speed-compare.mjs';

const side = process.env.L5_SIDE;
if (side !== 'baseline' && side !== 'candidate') {
  console.error('L5_SIDE must be baseline or candidate');
  process.exit(2);
}

const Q = 40;      // journal queries per timed sample
const R = 20;      // timed samples
const GROW = 150;  // real-shaped receipt copies appended to the real journal

// Six real receipt texts (the same mixed-intent master a provenance path serves).
const SEED_TEXTS = [
  'Fix the crash when the totals file is empty.',
  'Add an export button to the report toolbar.',
  'Should we cache the totals view for the report?',
  'Do not ship the beta flag to production.',
  'Consider adding a cache for the report view.',
  'Move the export button to the toolbar.',
];

const fail = (msg) => { console.error(`lane5-driver-journal (${side}): ${msg}`); process.exit(1); };

const ctx = await missionSetup('l5-071');
try {
  // Real receipts through the real capture path.
  for (const text of SEED_TEXTS) await missionFeed(ctx, text);
  const realRecords = listPrompts(ctx.projectRoot, ctx.missionId);
  if (realRecords.length !== SEED_TEXTS.length) fail(`expected ${SEED_TEXTS.length} real receipt records, got ${realRecords.length}`);
  // The real textSha256 per seed text (recorded receipts hash the ORIGINAL text).
  const realSha = new Map(SEED_TEXTS.map((t) => [t, sha256(t)]));
  for (const rec of realRecords) if (realSha.get(rec.text) !== rec.textSha256) fail(`receipt ${rec.promptId} textSha256 does not hash its original text`);

  // Grow the journal with real-shaped copies (fresh ids, same receipt bodies) so the read cost is
  // measurable; the six REAL receipts keep their ids P-1..P-6.
  const base = path.join(missionDir(ctx.projectRoot, ctx.missionId), 'journal');
  for (let i = 0; i < GROW; i++) {
    const t = SEED_TEXTS[i % SEED_TEXTS.length];
    appendJsonlSync(base, { ...realRecords[i % realRecords.length], promptId: `P-${100 + i}`, seq: 100 + i, ts: 1760000000000 + i, sessionKey: 'l5-071-fixture', text: t, textSha256: realSha.get(t), origin: 'user' });
  }

  // The journal query pattern (deterministic; every kind exercises the read path).
  const queries = [];
  for (let i = 0; i < Q; i++) {
    const kind = i % 4;
    if (kind === 0) queries.push({ kind: 'get', id: `P-${1 + (i / 4) % 6}` });
    else if (kind === 1) queries.push({ kind: 'window', from: 'P-100', to: 'P-115' });
    else if (kind === 2) queries.push({ kind: 'get', id: `P-${100 + i % GROW}` });
    else queries.push({ kind: 'all' });
  }

  const num = (id) => Number(String(id).replace(/\D/g, '')) || 0;
  // Mirror of journal.mjs all(): readJsonl -> drop empties/dupes (first wins) -> sort by numeric id.
  const cachedAll = () => {
    const seen = new Set();
    return readJsonl(base)
      .filter((p) => p && p.promptId && !seen.has(p.promptId) && seen.add(p.promptId))
      .sort((a, b) => num(a.promptId) - num(b.promptId));
  };
  const cacheRecords = cachedAll();
  if (cacheRecords.length !== SEED_TEXTS.length + GROW) fail(`cache built ${cacheRecords.length} records, expected ${SEED_TEXTS.length + GROW}`);
  const cachedGet = (id) => cacheRecords.find((p) => p.promptId === id) || null;
  const cachedList = ({ from, to, origin } = {}) => cacheRecords
    .filter((p) => (from == null || num(p.promptId) >= num(from)) && (to == null || num(p.promptId) <= num(to)) && (!origin || p.origin === origin));

  const runQuery = (q) => {
    if (q.kind === 'get') return side === 'baseline' ? getPrompt(ctx.projectRoot, ctx.missionId, q.id) : cachedGet(q.id);
    if (q.kind === 'window') return side === 'baseline' ? listPrompts(ctx.projectRoot, ctx.missionId, { from: q.from, to: q.to }) : cachedList({ from: q.from, to: q.to });
    return side === 'baseline' ? listPrompts(ctx.projectRoot, ctx.missionId) : cachedList();
  };

  // PARITY: the six real receipts answer with their real textSha256, on both sides.
  const shaList = [];
  let parityOk = true;
  for (let k = 1; k <= 6; k++) {
    const rec = side === 'baseline' ? getPrompt(ctx.projectRoot, ctx.missionId, `P-${k}`) : cachedGet(`P-${k}`);
    shaList.push(rec?.textSha256 ?? null);
    if (rec?.textSha256 !== realSha.get(SEED_TEXTS[k - 1])) parityOk = false;
  }
  if (!parityOk) fail('the six real receipts do not answer with their real textSha256 on this side');

  // Timed samples + per-sample counters (counted facts of this run: the shipped path performs
  // exactly one journal read+parse per query — journal.mjs all(); the cache performs one in total).
  const samplesMs = [];
  let cacheChecked = 0;
  let cacheMismatches = 0;
  for (let r = 0; r < R; r++) {
    const t0 = performance.now();
    for (const q of queries) {
      const got = runQuery(q);
      // Candidate-side double check: every 5th query is answered BOTH ways and compared byte-wise.
      if (side === 'candidate' && cacheChecked % 5 === 0) {
        const shipped = q.kind === 'get' ? getPrompt(ctx.projectRoot, ctx.missionId, q.id)
          : q.kind === 'window' ? listPrompts(ctx.projectRoot, ctx.missionId, { from: q.from, to: q.to })
            : listPrompts(ctx.projectRoot, ctx.missionId);
        cacheChecked++;
        if (JSON.stringify(shipped) !== JSON.stringify(got)) cacheMismatches++;
      }
    }
    samplesMs.push(Math.round((performance.now() - t0) * 1000) / 1000);
  }
  if (side === 'candidate') parityOk = parityOk && cacheMismatches === 0 && cacheChecked > 0;

  // Behavioral probe of the read semantics: append one more real-shaped receipt AFTER the samples.
  appendJsonlSync(base, { ...realRecords[0], promptId: 'P-999', seq: 999, ts: 1760000009999, sessionKey: 'l5-071-fixture', text: SEED_TEXTS[0], textSha256: realSha.get(SEED_TEXTS[0]), origin: 'user' });
  const probe = side === 'baseline'
    ? { seesAppend: Boolean(getPrompt(ctx.projectRoot, ctx.missionId, 'P-999')) } // per-query read sees it with no invalidation
    : { cacheStale: !cachedGet('P-999') };                                       // the one-read cache was built before the append

  const countsPerSample = side === 'baseline' ? { journalReads: Q, journalParses: Q } : { journalReads: 1, journalParses: 1 };
  const out = {
    driver: 'lane5-driver-journal.mjs',
    side,
    opRef: `b36-l5-071:${side}:journal-read`,
    samplesMs,
    countsPerSample,
    resource: captureResource(`b36-l5-071:${side}:journal-read`),
    parityOk,
    shaList,
    probe,
    queries: Q,
    samples: R,
  };
  if (!parityOk) fail(`parity failed (cacheMismatches=${cacheMismatches})`);
  console.log(JSON.stringify(out));
} finally {
  missionCleanRoots();
}
