import { readFileSync, writeFileSync, unlinkSync, mkdirSync } from 'node:fs';
import path from 'node:path';

// Release freeze marker: while a release verifier owns a candidate fingerprint, generators that write
// into the candidate tree (self-improve AUTO tasks) must defer. Lives under .ukit/storage/, which the
// fingerprint excludes. A marker is live only while its owner pid is alive and within the TTL.
export const FREEZE_REL = path.join('.ukit', 'storage', 'release-freeze.json');
const TTL_MS = 3 * 60 * 60 * 1000;

export function engageFreeze(root, info = {}) {
  const file = path.join(root, FREEZE_REL);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), ...info })}\n`);
  return () => { try { if (JSON.parse(readFileSync(file, 'utf8')).pid === process.pid) unlinkSync(file); } catch { /* already thawed */ } };
}

export function activeFreeze(root, now = Date.now()) {
  let marker;
  try { marker = JSON.parse(readFileSync(path.join(root, FREEZE_REL), 'utf8')); } catch { return null; }
  if (!marker || !Number.isInteger(marker.pid) || !(now - Date.parse(marker.startedAt) <= TTL_MS)) return null;
  try { process.kill(marker.pid, 0); } catch (error) { if (error.code !== 'EPERM') return null; }
  return marker;
}
