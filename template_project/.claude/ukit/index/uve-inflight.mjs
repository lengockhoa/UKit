// Two sessions that ask the native program the same question at the same moment need one answer. The first to ask leads: it
// makes a folder named after the question and runs the program. A session that finds the folder waits there and takes the
// leader's answer. An answer is used only if it is signed with the per-user key, belongs to exactly this question, and nothing
// the program reads was touched since the leader asked. In every other case (leader failed, gone or slow, a file changed, no
// right to write) the session asks for itself, so sharing can save work but never change an answer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readJson, sha256 } from './lib/kit.mjs';
import { computation, keyOf } from './uve-keys.mjs';

export const WAIT_MS = 10_000; // longest wait for another session
const LEFT_MS = 60_000;        // a folder older than this was left behind
const POLL_MS = 5;
const random = () => crypto.randomBytes(6).toString('hex');
const nap = new Int32Array(new SharedArrayBuffer(4));

/** Name of a question: the request and the program that answers it. */
export const questionKey = (op, bin, request) => {
  let program; try { const st = fs.statSync(bin); program = [fs.realpathSync(bin), st.size, st.mtimeMs, st.ino]; } catch { return null; }
  return computation('answer', keyOf('action', op), { [keyOf('file', bin)]: program, [keyOf('data', 'request')]: sha256(JSON.stringify(request)) }).digest;
};

// True when no listed file, and no folder on the way to it, was changed, replaced, added or removed since `sinceMs`. The change time
// is used because a program can set the modification time back but not this one. A link proves nothing: its target may lie anywhere.
// File systems that keep whole seconds need a wider margin than those that keep fractions.
export function untouchedSince(base, files, sinceMs) {
  const limit = sinceMs - (sinceMs % 1000 === 0 ? 2000 : 20); const known = new Map();
  const still = (at) => { // null: not there
    if (known.has(at)) return known.get(at);
    let ok; try { const st = fs.lstatSync(at); ok = !st.isSymbolicLink() && st.ctimeMs < limit; } catch (e) { ok = e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? null : false; }
    known.set(at, ok); return ok;
  };
  const top = path.resolve(base);
  return files.every((f) => {
    let at = path.resolve(top, f); if (still(at) === false) return false;
    while (at !== top && at !== path.dirname(at)) { at = path.dirname(at); if (still(at) === false) return false; }
    return true;
  });
}

function retire(at) { // renamed first, so that nobody can join a folder that is being removed
  const gone = `${at}.${random()}.gone`;
  try { fs.renameSync(at, gone); fs.rmSync(gone, { recursive: true, force: true }); } catch { /* somebody else did */ }
}
const age = (at) => { try { return Date.now() - fs.statSync(at).mtimeMs; } catch { return 0; } };

function enter(dir, key) {
  fs.mkdirSync(dir, { recursive: true });
  const at = path.join(dir, key); const token = random();
  try { fs.mkdirSync(at); } catch (e) {
    if (e?.code !== 'EEXIST') throw e;
    if (age(at) > LEFT_MS) { retire(at); return { role: 'alone' }; }
    const mark = path.join(at, `wait-${token}`); fs.writeFileSync(mark, ''); return { role: 'waits', at, mark };
  }
  fs.writeFileSync(path.join(at, 'owner'), JSON.stringify({ pid: process.pid, token }));
  for (const n of fs.readdirSync(dir)) if (n !== key && age(path.join(dir, n)) > LEFT_MS) retire(path.join(dir, n));
  return { role: 'leads', at, token };
}

// What a waiting session sees: undefined = not yet, null = no answer will come, else { value }.
function look(spot, { key, valid, untouched }) {
  const owner = readJson(path.join(spot.at, 'owner')); const rec = readJson(path.join(spot.at, 'answer'));
  if (rec) { const since = fs.statSync(path.join(spot.at, 'owner')).mtimeMs; return owner && rec.key === key && rec.token === owner.token && valid(rec) && untouched(since) ? { value: rec.value } : null; }
  if (!fs.existsSync(spot.mark)) return null;
  if (!owner && age(spot.at) < 1000) return undefined; // just being made
  if (owner) { try { process.kill(owner.pid, 0); return undefined; } catch (e) { if (e?.code === 'EPERM') return undefined; } }
  retire(spot.at); return null; // the leader died
}
function leave(spot) {
  try { fs.rmSync(spot.mark, { force: true }); const left = fs.readdirSync(spot.at); if (left.includes('answer') && !left.some((n) => n.startsWith('wait-'))) retire(spot.at); } catch { /* already gone */ }
}
// The answer is written only when somebody waits for it.
function hand(spot, key, value, sign) {
  try {
    if (value !== undefined && fs.readdirSync(spot.at).some((n) => n.startsWith('wait-'))) {
      const rec = { key, token: spot.token, value }; const tmp = path.join(spot.at, `answer.${random()}.tmp`);
      if (readJson(path.join(spot.at, 'owner'))?.token !== spot.token) return;
      fs.writeFileSync(tmp, JSON.stringify({ ...rec, integrity: sign(rec) })); fs.renameSync(tmp, path.join(spot.at, 'answer')); return;
    }
  } catch { /* the waiting sessions ask for themselves */ }
  if (readJson(path.join(spot.at, 'owner'))?.token === spot.token) retire(spot.at);
}
const start = (dir, key) => { try { return key ? enter(dir, key) : { role: 'alone' }; } catch { return { role: 'alone' }; } };
const seen = (spot, o) => { try { return look(spot, o); } catch { return null; } };

/**
 * Run `ask` once for all sessions that share `key`. `share(answer)` says whether an answer may be given to others.
 * Resolves { value, joined }. Options: dir, key, sign(record), valid(record), untouched(sinceMs), share, waitMs.
 */
export async function askTogether(o, ask) {
  const spot = start(o.dir, o.key);
  if (spot.role === 'waits') {
    const until = Date.now() + (o.waitMs ?? WAIT_MS); let got;
    try { while ((got = seen(spot, o)) === undefined && Date.now() < until) await new Promise((r) => { setTimeout(r, POLL_MS); }); } finally { leave(spot); }
    if (got) return { value: got.value, joined: true };
  }
  let value; let done = false;
  try { value = await ask(); done = true; return { value, joined: false }; } finally { if (spot.role === 'leads') hand(spot, o.key, done && o.share(value) ? value : undefined, o.sign); }
}

/** askTogether for a caller that cannot wait for a promise. */
export function askTogetherSync(o, ask) {
  const spot = start(o.dir, o.key);
  if (spot.role === 'waits') {
    const until = Date.now() + (o.waitMs ?? WAIT_MS); let got;
    try { while ((got = seen(spot, o)) === undefined && Date.now() < until) Atomics.wait(nap, 0, 0, POLL_MS); } finally { leave(spot); }
    if (got) return { value: got.value, joined: true };
  }
  let value; let done = false;
  try { value = ask(); done = true; return { value, joined: false }; } finally { if (spot.role === 'leads') hand(spot, o.key, done && o.share(value) ? value : undefined, o.sign); }
}
