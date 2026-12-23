#!/usr/bin/env node
// Delivery-scope determination record (batch 34, lane P — family 461).
//
// "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5
// integration task or is the final authorized delivery scope." (ledger textSha f8605e2fb4f6ed1a)
//
// Emits the per-slice determination record TIED TO THE PUBLISHED CANDIDATE: one entry per V5
// workstream slice (V5-01..V5-20), every entry carrying the published version + candidate
// fingerprint, the slice's own accepted and open ledger rows, and the determination read from them:
// a slice with an open row is carried forward; `--final` is accepted only for a slice with no open
// row AND a recorded owner authorization for exactly this version + candidate. Every record carries
// publishGate.required = true: the closure of a 461 row completes ONLY when the batch's real
// publish supplies the real published version + candidate fingerprint — the apply/verify order
// gates this; regenerate the record against the published candidate at flip time.
//
// Usage:
//   node scripts/release/delivery-scope-determination.mjs --version 5.2.78 --candidate <hex> [--final V5-02 --authorization <owner-record.json>] [--ledger <dir>] [--out <path>]
//   (without --out the record JSON is printed to stdout)
//
// Default evidence pointer: docs/release/evidence/v5-batch34-closures.json (the audited batch-34
// closure doc the apply script commits); override with --evidence if the flip lands elsewhere.
import crypto from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The reference resolver is a repository tool; the npm package does not carry it, nor the tests it reads.
const { makeResolver } = await import('./trace-master.mjs').catch(() => ({}));

export const DELIVERY_SCOPE_SCHEMA = 'ukit-delivery-scope-determination/1';

// The V5 workstream slices (the ledger's workstream set; one entry per slice).
export const V5_SLICES = Object.freeze(
  Array.from({ length: 20 }, (_, i) => `V5-${String(i + 1).padStart(2, '0')}`),
);

export const DEFAULT_EVIDENCE = 'docs/release/evidence/v5-batch34-closures.json';
export const DRIVING_TEST = 'tests/trace/b34/p-delivery-scope.test.js';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const LEDGER_DIR = path.join(REPO_ROOT, 'docs/release/v5-trace');
// The determination (461) and its carry-forward (462) cannot be their own open work.
const SELF_ITEMS = new Set(['461', '462']);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const INTEGRATION_TASK = 'open v5 integration task';

const fail = (message) => { throw new TypeError(`delivery-scope-determination: ${message}`); };

const isValidVersion = (version) => /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(String(version ?? ''));
const isValidCandidate = (candidate) => /^[0-9a-f]{16,64}$/.test(String(candidate ?? ''));

export const CARRIED_FORWARD_REASON = (ws) =>
  `${ws} is still part of the ${INTEGRATION_TASK}: the verified slice is carried forward into the open v5 integration, not the final authorized delivery scope`;
export const FINAL_REASON = (ws) =>
  `${ws} is the final authorized delivery scope for this slice (owner-recorded), not carried forward into the ${INTEGRATION_TASK}`;

/** The real state of one slice, from its ledger file: accepted rows, open rows and the file's hash. */
export function readSliceState(ws, ledgerDir = LEDGER_DIR, root = ROOT) {
  let text;
  try { text = readFileSync(path.join(ledgerDir, `${ws}.json`), 'utf8'); } catch { fail(`no ledger for ${ws} in ${ledgerDir} — its scope is unknown`); }
  const { requirements: rows, refs = {} } = JSON.parse(text);
  if (!Array.isArray(rows) || rows.length === 0) fail(`ledger ${ws} has no requirements`);
  const closed = (r) => r.status === 'done' || r.status === 'na' || r.status === 'n/a'; // the ledger writes 'na'
  const cites = [...new Set(rows.filter(closed).flatMap((r) => r.evidence ?? []).map((id) => String(refs[id] ?? id).split('#')[0]))].sort();
  // The proof that is carried: every test, doc or file an accepted row cites, read in this checkout now. A row whose proof is
  // gone (file removed, test renamed) is carried as open work. Commit refs are history, not proof of the current tree.
  const files = new Set(); const unproved = []; const resolve = makeResolver?.(root);
  if (resolve) for (const r of rows.filter((x) => x.status === 'done')) {
    const cited = (r.evidence ?? []).map((id) => refs[id]).filter((ref) => ref && !ref.startsWith('commit:'));
    if (cited.some((ref) => !resolve(ref).ok)) unproved.push(`${ws}:${r.id}`);
    else for (const ref of cited) files.add(ref.slice(ref.indexOf(':') + 1).split('#')[0]);
  }
  const digest = crypto.createHash('sha256');
  // A row may cite a folder: then every file in it is part of the proof.
  const inside = (f) => (statSync(path.join(root, f)).isDirectory() ? readdirSync(path.join(root, f)).flatMap((n) => inside(`${f.replace(/\/$/, '')}/${n}`)) : [f]);
  for (const f of [...files].flatMap(inside).sort()) digest.update(`${f}\0`).update(readFileSync(path.join(root, f)));
  return {
    total: rows.length,
    accepted: rows.filter(closed).length,
    // the proof the accepted rows rest on, so the release carries it and not only a count
    cites,
    // a proof file that is no longer in the tree is named, never carried as if it still proved something
    missingProof: cites.filter((p) => /^(?:test|doc):/.test(p) && !existsSync(path.join(root, p.slice(p.indexOf(':') + 1)))),
    openItems: rows.filter((r) => !closed(r) && !SELF_ITEMS.has(String(r.id))).map((r) => `${ws}:${r.id}`),
    ledgerSha256: crypto.createHash('sha256').update(text).digest('hex'),
    proof: resolve ? { files: files.size, sha256: digest.digest('hex'), unproved } : null, // null: not readable here
  };
}

/** An owner record authorizes a slice only for the exact version and candidate it names. */
function assertAuthorized(ws, authorization, { version, candidate }) {
  const a = authorization ?? {};
  if (a.authority !== 'project-owner' || !a.recordedAt || !String(a.statement ?? '').trim()) fail(`${ws} cannot be final: no recorded owner authorization (authority project-owner, statement, recordedAt)`);
  if (!Array.isArray(a.slices) || !a.slices.includes(ws)) fail(`${ws} cannot be final: the owner authorization does not name it`);
  if (a.version !== version || a.candidate !== candidate) fail(`${ws} cannot be final: the owner authorization is for ${a.version} / ${String(a.candidate).slice(0, 12)}, not this candidate`);
  return { authority: a.authority, statement: a.statement, recordedAt: a.recordedAt };
}

/**
 * Build the delivery-scope determination record.
 *
 * @param {object} args
 * @param {string} args.version the PUBLISHED package version the determination is tied to
 * @param {string} args.candidate the candidate fingerprint (16-64 hex) of the published candidate
 * @param {string[]} [args.finalSlices] workstream ids the owner flags as final delivery (default none)
 * @param {object} [args.authorization] recorded owner authorization; required for any final slice
 * @param {string} [args.ledgerDir] trace ledger directory (default the repository's)
 * @param {string} [args.evidence] evidence pointer (default the batch-34 closures doc)
 * @param {string} [args.batch] batch tag (default 'b34')
 * @param {string} [args.determinedAt] ISO timestamp (default now)
 * @returns the record object
 */
export function buildDeliveryScopeDetermination({
  version,
  candidate,
  finalSlices = [],
  authorization = null,
  ledgerDir = LEDGER_DIR,
  evidence = DEFAULT_EVIDENCE,
  batch = 'b34',
  determinedAt = new Date().toISOString(),
}) {
  if (!isValidVersion(version)) fail(`--version must be a published semver version (e.g. 5.2.78), got '${version}'`);
  if (!isValidCandidate(candidate)) fail(`--candidate must be the candidate fingerprint (16-64 hex chars), got '${candidate}'`);
  if (!Array.isArray(finalSlices)) fail('finalSlices must be an array of workstream ids');
  const final = new Set();
  for (const ws of finalSlices) {
    if (!V5_SLICES.includes(ws)) fail(`unknown workstream slice '${ws}' — one of ${V5_SLICES.join(', ')} expected`);
    if (final.has(ws)) fail(`duplicate final slice '${ws}'`);
    final.add(ws);
  }
  if (!Number.isFinite(Date.parse(determinedAt))) fail(`determinedAt must be an ISO timestamp, got '${determinedAt}'`);
  const slices = V5_SLICES.map((ws) => {
    const isFinal = final.has(ws);
    const state = readSliceState(ws, ledgerDir);
    if (isFinal && state.openItems.length) fail(`${ws} cannot be final: ${state.openItems.length} open row(s), first ${state.openItems[0]}`);
    if (isFinal && !state.proof) fail(`${ws} cannot be final: its proof can only be read in the repository`);
    if (isFinal && (state.proof.unproved.length || state.missingProof.length)) fail(`${ws} cannot be final: the proof of ${state.proof.unproved.length} accepted row(s) is gone, first ${state.proof.unproved[0] ?? 'none'}; ${state.missingProof.length} accepted proof file(s) missing${state.missingProof.length ? `, first ${state.missingProof[0]}` : ''}`);
    return {
      workstream: ws,
      determination: isFinal ? 'final-delivery' : 'carried-forward',
      reason: isFinal ? FINAL_REASON(ws) : CARRIED_FORWARD_REASON(ws),
      ...(isFinal ? { authorization: assertAuthorized(ws, authorization, { version, candidate }) } : {}),
      accepted: { rows: state.accepted, total: state.total, ledgerSha256: state.ledgerSha256, proof: state.cites, missingProof: state.missingProof },
      openItems: state.openItems,
      proof: state.proof,
      // tied-to-candidate fields, present in EVERY entry
      version,
      candidate,
      evidence: {
        batch,
        closure: evidence,
        item: `${ws}:461`,
        drivingTest: DRIVING_TEST,
      },
    };
  });
  return {
    schema: DELIVERY_SCOPE_SCHEMA,
    package: '@ngockhoale/ukit',
    version,
    candidate,
    batch,
    determinedAt,
    integrationTask: INTEGRATION_TASK,
    counts: { total: slices.length, carriedForward: slices.length - final.size, finalDelivery: final.size },
    // The publish gate: a 461 closure completes only when the batch's real publish supplies the
    // real published version + candidate fingerprint (apply/verify order gates this).
    publishGate: {
      required: true,
      note: 'closure of a 461 row completes only when the batch\'s real publish supplies the real published version + candidate fingerprint — the apply/verify order gates this; regenerate this record against the published candidate at flip time',
    },
    slices,
  };
}

const parseArgs = (argv) => {
  const args = { finalSlices: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--version' || a === '--candidate' || a === '--evidence' || a === '--batch' || a === '--out' || a === '--authorization' || a === '--ledger') {
      if (i + 1 >= argv.length) fail(`${a} requires a value`);
      args[a.slice(2)] = argv[++i];
    } else if (a === '--final') {
      if (i + 1 >= argv.length) fail('--final requires a comma-separated list of workstream ids (e.g. --final V5-02,V5-05)');
      args.finalSlices.push(...argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    } else {
      fail(`unknown argument: ${a}`);
    }
  }
  return args;
};

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  let record;
  try {
    const { ledger, authorization, ...rest } = args;
    record = buildDeliveryScopeDetermination({
      ...rest,
      ...(ledger ? { ledgerDir: path.resolve(ledger) } : {}),
      ...(authorization ? { authorization: JSON.parse(readFileSync(authorization, 'utf8')) } : {}),
    });
  } catch (error) {
    console.error(`[release:delivery-scope] REFUSED: ${error.message}`);
    console.error('  usage: node scripts/release/delivery-scope-determination.mjs --version <published semver> --candidate <hex fingerprint> [--final V5-02 --authorization <owner-record.json>] [--ledger <dir>] [--out <path>]');
    process.exit(2);
  }
  const json = `${JSON.stringify(record, null, 2)}\n`;
  if (args.out) {
    if (existsSync(args.out) && !process.env.UKIT_DELIVERY_SCOPE_OVERWRITE) {
      console.error(`[release:delivery-scope] REFUSED: output file exists: ${args.out} (set UKIT_DELIVERY_SCOPE_OVERWRITE=1 to replace)`);
      process.exit(2);
    }
    writeFileSync(path.resolve(args.out), json);
    console.log(`[release:delivery-scope] wrote ${args.out}: ${record.counts.total} slices (${record.counts.carriedForward} carried-forward, ${record.counts.finalDelivery} final-delivery), tied to ${record.version} / candidate ${record.candidate.slice(0, 12)}…`);
  } else {
    process.stdout.write(json);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
