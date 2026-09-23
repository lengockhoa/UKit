import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { hashPayload } from '../../template_project/.claude/ukit/index/extract-image.mjs';

// TASK-066 — BUG-C22-14 + BUG-C22-18 (extract-image.mjs vision markers):
//  * C22-14: pruneMarkerDirs deleted marker dirs older than 24h INCLUDING the
//    analyzed-<sha>.json receipts isAlreadyAnalyzed() reads → every sweep
//    re-armed pending-<sha>.json for an already-analyzed image and the vision
//    gate re-fired forever. Dirs holding a live receipt are now kept until the
//    30d receipt TTL.
//  * C22-18: legacy top-level analyzed-*.json orphans matched neither pruner
//    and never converged; they are now removed past the same receipt TTL.

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXTRACTOR = path.join(REPO_ROOT, 'template_project/.claude/ukit/index/extract-image.mjs');

const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-c22-vision-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const PNG_B64 = Buffer.from('ukit-c22-vision-payload').toString('base64');
const SHA = hashPayload(PNG_B64);

function transcriptWithImage() {
  return JSON.stringify({
    type: 'attachment',
    attachment: {
      type: 'paste',
      prompt: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG_B64 } },
      ],
    },
  });
}

function runCli(args) {
  return spawnSync(process.execPath, [EXTRACTOR, ...args], {
    encoding: 'utf8',
    timeout: 15000,
  });
}

function setMtime(p, ms) {
  const d = new Date(ms);
  fs.utimesSync(p, d, d);
}

describe('BUG-C22-14 marker-dir sweep preserves analyzed receipts', () => {
  it('aged marker dir with a live analyzed receipt is kept → no re-arm', () => {
    const work = mkTmp('rearm');
    const out = path.join(work, 'vision');
    const markerDir = path.join(out, 's1');
    fs.mkdirSync(markerDir, { recursive: true });
    // Live analyzed receipt for the transcript's image sha.
    fs.writeFileSync(path.join(markerDir, `analyzed-${SHA}.json`), '{}');
    // Age the DIR past MARKER_MAX_AGE_MS (24h) — receipt file stays fresh.
    setMtime(markerDir, Date.now() - 2 * 24 * 60 * 60 * 1000);

    const session = path.join(work, 't.jsonl');
    fs.writeFileSync(session, `${transcriptWithImage()}\n`);

    const res = runCli(['--session', session, '--session-id', 's1', '--out', out, '--mark-pending', '--json']);
    expect(res.status).toBe(0);
    // The marker dir must survive the sweep and the sha must stay closed:
    // no pending-<sha>.json re-armed for an already-analyzed image.
    expect(fs.existsSync(markerDir)).toBe(true);
    expect(fs.existsSync(path.join(markerDir, `analyzed-${SHA}.json`))).toBe(true);
    expect(fs.existsSync(path.join(markerDir, `pending-${SHA}.json`))).toBe(false);
    const parsed = JSON.parse(res.stdout.trim().split('\n')[0]);
    expect(parsed.alreadyAnalyzed.map((a) => a.sha)).toContain(SHA);
    expect((parsed.pendingMarkers || []).map((m) => m.sha)).not.toContain(SHA);
  });

  it('aged marker dir whose receipt is past the receipt TTL is still pruned', () => {
    const work = mkTmp('expired');
    const out = path.join(work, 'vision');
    const markerDir = path.join(out, 's1');
    fs.mkdirSync(markerDir, { recursive: true });
    const receipt = path.join(markerDir, `analyzed-${SHA}.json`);
    fs.writeFileSync(receipt, '{}');
    // Receipt older than 30d AND dir older than 24h → whole dir prunes.
    setMtime(receipt, Date.now() - 31 * 24 * 60 * 60 * 1000);
    setMtime(markerDir, Date.now() - 31 * 24 * 60 * 60 * 1000);

    const session = path.join(work, 't.jsonl');
    fs.writeFileSync(session, `${transcriptWithImage()}\n`);

    const res = runCli(['--session', session, '--session-id', 's1', '--out', out, '--mark-pending', '--json']);
    expect(res.status).toBe(0);
    // Run 1: the still-present receipt suppresses re-arm, then the sweep prunes
    // the whole dir because the receipt is past its TTL.
    expect(fs.existsSync(markerDir)).toBe(false);
    // Run 2: with the receipt gone, re-arm is legitimate again.
    const res2 = runCli(['--session', session, '--session-id', 's1', '--out', out, '--mark-pending', '--json']);
    expect(res2.status).toBe(0);
    expect(fs.existsSync(path.join(markerDir, `pending-${SHA}.json`))).toBe(true);
  });
});

describe('BUG-C22-18 legacy top-level analyzed-*.json orphans pruned', () => {
  it('orphans past the receipt TTL are removed; fresh ones kept', () => {
    const work = mkTmp('orphans');
    const out = path.join(work, 'vision');
    fs.mkdirSync(out, { recursive: true });
    const old = path.join(out, 'analyzed-aaaa.json');
    const fresh = path.join(out, 'analyzed-bbbb.json');
    fs.writeFileSync(old, '{}');
    fs.writeFileSync(fresh, '{}');
    setMtime(old, Date.now() - 31 * 24 * 60 * 60 * 1000);

    const session = path.join(work, 't.jsonl');
    fs.writeFileSync(session, `${transcriptWithImage()}\n`);

    // Default decode mode runs pruneImageFiles at the end.
    const res = runCli(['--session', session, '--session-id', 's1', '--out', out, '--json']);
    expect(res.status).toBe(0);
    expect(fs.existsSync(old)).toBe(false);
    expect(fs.existsSync(fresh)).toBe(true);
  });
});
