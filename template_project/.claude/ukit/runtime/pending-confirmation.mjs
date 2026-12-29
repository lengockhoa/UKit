// pending-confirmation.mjs — one pending owner-confirmation proposal per session, answered in natural language.
// Only for genuinely owner-only decisions OUTSIDE the authorised scope (cost, infrastructure/account changes, data
// loss, scope expansion). Work inside the scope the owner already gave never creates a proposal: the agent follows the
// Recommended option itself. The owner answers in chat ("Có", "OK", "đồng ý", "cứ làm theo đề xuất", "Không", "thôi"…)
// or with the AskUserQuestion buttons — never a slash command, a copied path or an exact phrase.
// Node built-ins only; atomic writes under a per-session lock; every read path fails soft (no proposal).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_TTL_MS = 3600000;
const KINDS = new Set(['generic', 'sol-review-activate', 'sol-review-attach', 'route-choice']);

function safeSeg(value) {
  return String(value || 'default').trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
}
// Same collision-free naming as sol-review state files: ids that are not already safe lowercase names get a hash.
const sidFile = (sid) => { const s = safeSeg(sid); return s === String(sid || 'default') && s === s.toLowerCase() ? s : `${s.slice(0, 80).toLowerCase()}~${crypto.createHash('sha256').update(String(sid)).digest('hex').slice(0, 16)}`; };
export const confirmationDir = (root) => path.join(root, '.ukit', 'storage', 'confirmations');
export const confirmationFile = (root, sid) => path.join(confirmationDir(root), `${sidFile(sid)}.json`);
const realRoot = (root) => { try { return fs.realpathSync(root); } catch { return path.resolve(root); } };

function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function sleepMs(ms) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* ignore */ } }
const LOCK_STALE_MS = 10000;
function withLock(file, fn) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const deadline = Date.now() + 3000;
  for (;;) {
    try { fs.closeSync(fs.openSync(lock, 'wx')); break; } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) { fs.unlinkSync(lock); continue; } } catch { continue; }
      if (Date.now() > deadline) { const err = new Error('confirmation lock timeout'); err.code = 'CONFIRM_LOCK_TIMEOUT'; throw err; }
      sleepMs(20);
    }
  }
  try { return fn(); } finally { try { fs.unlinkSync(lock); } catch { /* gone */ } }
}

function readRaw(root, sid) {
  try { const p = JSON.parse(fs.readFileSync(confirmationFile(root, sid), 'utf8')); return p && typeof p === 'object' ? p : null; } catch { return null; }
}

export function readConfirmationConfig(projectRoot) {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8').replace(/^\uFEFF/, ''))?.confirmations || {}; } catch { /* defaults */ }
  const t = Number(c.ttlMs);
  return { ttlMs: Number.isFinite(t) && t > 0 ? t : DEFAULT_TTL_MS };
}

const clip = (x, n) => { const t = String(x || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// Registers the session's single pending proposal (a newer one replaces an older pending one).
// `options` (V5-14, optional, 2-6 entries of `{id, label, difference?}`) turns it into a short multi-option choice: the reply
// selects one by number or label and the selected option identity is recorded; `difference` is the material tradeoff that
// needs the owner. Without options it stays the yes/no proposal.
function cleanOptions(options) {
  if (!Array.isArray(options)) return null;
  const out = [];
  for (const o of options.slice(0, 6)) {
    const label = clip(typeof o === 'string' ? o : o?.label, 80);
    if (!label) continue;
    const id = clip(typeof o === 'object' && o?.id ? o.id : `o${out.length + 1}`, 40);
    const difference = clip(typeof o === 'object' ? o?.difference : '', 200);
    if (out.some((x) => x.id === id)) continue;
    out.push({ id, label, ...(difference ? { difference } : {}) });
  }
  return out.length >= 2 ? out : null;
}

export function proposeConfirmation({ projectRoot, sessionId, engine = 'claude', taskInstanceId = null, kind = 'generic', action = null, summary, impact, options = null, ttlMs, now = Date.now() }) {
  if (!projectRoot || !sessionId) throw new Error('proposeConfirmation: projectRoot and sessionId are required');
  if (!String(summary || '').trim()) throw new Error('proposeConfirmation: summary is required');
  const ttl = Number(ttlMs) > 0 ? Number(ttlMs) : readConfirmationConfig(projectRoot).ttlMs;
  const p = {
    id: `C-${crypto.randomBytes(4).toString('hex')}`,
    sessionId: String(sessionId), engine: String(engine || 'claude'), projectRoot: realRoot(projectRoot),
    taskInstanceId: taskInstanceId || null, kind: KINDS.has(kind) ? kind : 'generic', action: action ?? null,
    summary: clip(summary, 300), impact: clip(impact || 'không rõ', 300), options: cleanOptions(options), selectedOption: null,
    createdAt: now, expiresAt: now + ttl, status: 'pending', resolvedAt: null, consumedBy: null,
  };
  withLock(confirmationFile(projectRoot, sessionId), () => atomicWrite(confirmationFile(projectRoot, sessionId), JSON.stringify(p, null, 2)));
  return p;
}

// The session's proposal while it is still pending (expired ones are reported by resolveConfirmation).
export function readPendingConfirmation(projectRoot, sessionId) {
  const p = readRaw(projectRoot, sessionId);
  if (!p || p.status !== 'pending' || p.sessionId !== String(sessionId) || p.projectRoot !== realRoot(projectRoot)) return null;
  return p;
}

const norm = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
const STOP_TOKENS = new Set(['stop', 'dung', 'ngung', 'huy', 'cancel', 'abort', 'halt', 'pause']);
const YES_CORE = new Set(['co', 'ok', 'okay', 'oke', 'okie', 'yes', 'yep', 'yeah', 'y', 'duoc', 'vang', 'da', 'u', 'uh', 'ung', 'chot']);
const YES_PHRASES = ['cu lam theo de xuat', 'cu lam di', 'cu lam luon', 'lam theo de xuat', 'theo de xuat', 'dong y', 'lam di', 'lam luon', 'cu lam', 'go ahead', 'de xuat', 'recommended'];
const NO_CORE = new Set(['khong', 'ko', 'k', 'no', 'nope', 'thoi']);
const NO_PHRASES = ['khong can', 'bo qua', 'khong dong y'];
const SOFT = new Set(['nhe', 'nha', 'a', 'ha', 'please', 'pls', 'ban', 'oi', 'roi', 'luon', 'di', 'vay', 'the', 'thi', 'em', 'anh', 'chi', 'minh']);

// 'yes' | 'no' | null. A short natural reply (≤ 8 words, no question mark) made only of agreement or refusal words.
// STOP words, questions, mixed answers and anything carrying its own instruction return null (stays pending).
export function classifyConfirmationReply(text) {
  const raw = String(text ?? '').trim();
  if (!raw || raw.length > 80 || /[?？]/.test(raw)) return null;
  const tokens = norm(raw).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 8) return null;
  if (tokens.some((t) => STOP_TOKENS.has(t))) return null;
  // "Dạ không" / "dạ thôi": before a refusal, "dạ" is politeness, not a yes.
  let rest = ` ${(tokens[0] === 'da' && (NO_CORE.has(tokens[1]) || tokens[1] === 'bo') ? tokens.slice(1) : tokens).join(' ')} `;
  let yes = false; let no = false;
  for (const ph of NO_PHRASES) if (rest.includes(` ${ph} `)) { no = true; rest = rest.split(` ${ph} `).join(' '); }
  for (const ph of YES_PHRASES) if (rest.includes(` ${ph} `)) { yes = true; rest = rest.split(` ${ph} `).join(' '); }
  for (const t of rest.split(/\s+/).filter(Boolean)) {
    if (YES_CORE.has(t)) yes = true;
    else if (NO_CORE.has(t)) no = true;
    else if (!SOFT.has(t)) return null; // a word that is neither an answer nor filler: the reply carries something else
  }
  if (yes === no) return null; // none, or both ("không có", "ok thôi") — ambiguous
  return yes ? 'yes' : 'no';
}

// A reply selects exactly one option: a bare number ("2", "phương án 2", "option 2"), or a label named by exactly one option.
// Anything naming zero or several options stays ambiguous; a plain refusal declines the whole choice.
// Negation is read on the accented text (đừng ≠ dùng once folded) and scoped to the clause that names the option.
const NEG_BEFORE = new Set(['not', 'no', "don't", 'dont', 'never', 'avoid', 'without', 'except', 'không', 'ko', 'đừng', 'tránh', 'chẳng', 'chứ', 'bỏ', 'trừ']);
const NEG_AFTER = /^(?:(?:thì|là)\s+)?(?:không|ko|thôi|bỏ)(?![\p{L}])/u;
function optionNegated(raw, label) {
  const want = norm(label).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (!want.length) return false;
  for (const clause of String(raw).normalize('NFC').toLowerCase().split(/[,.;:!—–]+/)) {
    const toks = clause.split(/[^\p{L}\p{N}']+/u).filter(Boolean);
    const folded = toks.map((w) => norm(w).replace(/[^a-z0-9]/g, ''));
    for (let i = 0; i + want.length <= folded.length; i += 1) {
      if (!want.every((w, j) => folded[i + j] === w)) continue;
      if (toks.slice(Math.max(0, i - 3), i).some((w) => NEG_BEFORE.has(w.replace(/’/g, "'")))) return true;
      if (NEG_AFTER.test(toks.slice(i + want.length, i + want.length + 2).join(' '))) return true;
    }
  }
  return false;
}
const OPTION_NUMBER = /^(?:(?:phuong an|option|so|chon|lua chon)\s+)*(\d{1,2})$/;
function selectOption(options, reply) {
  const raw = String(reply ?? '').trim();
  if (!raw || raw.length > 80 || /[?？]/.test(raw)) return null;
  const t = norm(raw).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const num = OPTION_NUMBER.exec(t);
  if (num) return options[Number(num[1]) - 1] || null;
  const hits = options.filter((o) => { const l = norm(o.label).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); return l && (t === l || ` ${t} `.includes(` ${l} `)); });
  // A rejected option is never a selection: "not GCS", "don't use S3", "tránh GCS", "GCS thì không" stay ambiguous.
  if (hits.length === 1) {
    if (optionNegated(raw, hits[0].label)) return null;
    // "no, GCS" may refuse GCS or refuse the question and pick GCS: a leading stand-alone refusal clause stays ambiguous.
    const [lead, ...rest] = raw.split(/[,.;:!—–]+/);
    if (rest.length && classifyConfirmationReply(lead.trim()) === 'no') return null;
    return hits[0];
  }
  return hits.length === 0 && classifyConfirmationReply(raw) === 'no' ? 'declined' : null;
}

// One-shot resolution under the lock. Status:
//  none (no pending proposal) · confirmed · declined · expired (reported, never executed) · wrong-task (stays pending)
//  · ambiguous (stays pending).
export function resolveConfirmation({ projectRoot, sessionId, taskInstanceId = null, reply, now = Date.now() }) {
  if (!projectRoot || !sessionId) return { status: 'none' };
  const file = confirmationFile(projectRoot, sessionId);
  if (!fs.existsSync(file)) return { status: 'none' };
  return withLock(file, () => {
    const p = readRaw(projectRoot, sessionId);
    if (!p || p.status !== 'pending' || p.sessionId !== String(sessionId) || p.projectRoot !== realRoot(projectRoot)) return { status: 'none' };
    if (now > Number(p.expiresAt)) {
      Object.assign(p, { status: 'expired', resolvedAt: now });
      atomicWrite(file, JSON.stringify(p, null, 2));
      return { status: 'expired', proposal: p };
    }
    if (Array.isArray(p.options) && p.options.length) {
      if (p.taskInstanceId && taskInstanceId && p.taskInstanceId !== taskInstanceId) return { status: 'wrong-task', proposal: p };
      const picked = selectOption(p.options, reply);
      if (picked === 'declined') { Object.assign(p, { status: 'declined', resolvedAt: now, consumedBy: crypto.createHash('sha256').update(String(reply)).digest('hex').slice(0, 16) }); atomicWrite(file, JSON.stringify(p, null, 2)); return { status: 'declined', proposal: p }; }
      if (!picked) return { status: 'ambiguous', proposal: p };
      Object.assign(p, { status: 'selected', selectedOption: picked.id, resolvedAt: now, consumedBy: crypto.createHash('sha256').update(String(reply)).digest('hex').slice(0, 16) });
      atomicWrite(file, JSON.stringify(p, null, 2));
      return { status: 'selected', option: picked, proposal: p };
    }
    const answer = classifyConfirmationReply(reply);
    if (!answer) return { status: 'ambiguous', proposal: p };
    if (p.taskInstanceId && taskInstanceId && p.taskInstanceId !== taskInstanceId) return { status: 'wrong-task', proposal: p };
    Object.assign(p, { status: answer === 'yes' ? 'confirmed' : 'declined', resolvedAt: now,
      consumedBy: crypto.createHash('sha256').update(String(reply)).digest('hex').slice(0, 16) });
    atomicWrite(file, JSON.stringify(p, null, 2));
    return { status: p.status, proposal: p };
  });
}

// The proposal this prompt answers and does nothing else ("2", the option name alone, "Có", "Không"), or null. Works
// before or after resolveConfirmation ran for the same prompt, and never changes the proposal. A reply that also carries
// an instruction ("S3, and add a README") is not a bare answer: the mission keeps it as a requirement.
const ANSWER_WINDOW_MS = 120000;
export function bareAnswerOf({ projectRoot, sessionId, reply, now = Date.now() }) {
  try {
    const p = projectRoot && sessionId ? readRaw(projectRoot, sessionId) : null;
    if (!p || p.sessionId !== String(sessionId) || p.projectRoot !== realRoot(projectRoot)) return null;
    const options = Array.isArray(p.options) && p.options.length ? p.options : null;
    const yesNo = classifyConfirmationReply(reply);
    const flat = (v) => norm(v).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const picked = options ? selectOption(options, reply) : null;
    const bare = options
      ? picked === 'declined' || Boolean(picked && (flat(reply) === flat(picked.label) || OPTION_NUMBER.test(flat(reply))))
      : Boolean(yesNo);
    if (!bare) return null;
    if (p.status === 'pending') return now <= Number(p.expiresAt) ? { id: p.id, kind: p.kind } : null;
    const consumed = p.consumedBy === crypto.createHash('sha256').update(String(reply)).digest('hex').slice(0, 16);
    return consumed && ['selected', 'confirmed', 'declined'].includes(p.status) && now - Number(p.resolvedAt) <= ANSWER_WINDOW_MS ? { id: p.id, kind: p.kind } : null;
  } catch { return null; }
}

// Owner STOP (or an explicit cancel) drops the pending proposal; STOP always wins.
export function cancelConfirmation({ projectRoot, sessionId, reason = 'cancelled', now = Date.now() }) {
  try {
    const file = confirmationFile(projectRoot, sessionId);
    if (!fs.existsSync(file)) return false;
    return withLock(file, () => {
      const p = readRaw(projectRoot, sessionId);
      if (!p || p.status !== 'pending') return false;
      Object.assign(p, { status: 'cancelled', resolvedAt: now, consumedBy: String(reason) });
      atomicWrite(file, JSON.stringify(p, null, 2));
      return true;
    });
  } catch { return false; }
}

export function renderProposal(p) {
  if (Array.isArray(p.options) && p.options.length) {
    const list = p.options.map((o, i) => `${i + 1}. ${o.label}${o.difference ? ` (${o.difference})` : ''}${i === 0 ? ' (Đề xuất)' : ''}`).join(' · ');
    return `Đề xuất: ${p.summary}. Ảnh hưởng: ${p.impact}. Chọn: ${list}. Trả lời số hoặc tên lựa chọn, hoặc “Không” để dừng bước này. [ukit-confirm ${p.id}]`;
  }
  return `Đề xuất: ${p.summary}. Ảnh hưởng: ${p.impact}. Trả lời “Có” (Đề xuất) để tiếp tục, hoặc “Không” để dừng bước này. [ukit-confirm ${p.id}]`;
}

// ---------- CLI ----------
function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1]; if (v === undefined || v.startsWith('--')) o[k] = true; else { o[k] = v; i++; } } else o._.push(a);
  }
  return o;
}

function liveTaskId(root, sid) {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${safeSeg(sid)}.json`), 'utf8'));
    return (r.sessionId || r.session_id) === sid && r.taskInstanceId && !r.routePublicationIncomplete ? r.taskInstanceId : null;
  } catch { return null; }
}

const USAGE = 'pending-confirmation.mjs propose --summary "<step>" --impact "<impact>" [--kind generic] | status | cancel | answer --reply "<owner answer>"  [--session id] [--root dir]';

async function main(argv) {
  const o = parseArgs(argv);
  const cmd = o._[0];
  const root = path.resolve(o.root || process.env.CLAUDE_PROJECT_DIR || process.cwd());
  const out = (obj, code) => { process.stdout.write(`${JSON.stringify(obj)}\n`); process.exitCode = code; };
  let ident = null;
  try { ident = (await import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'sol-review.mjs')).href)).hostIdentity(process.env); } catch { ident = null; }
  const sid = ident?.id || (typeof o.session === 'string' ? o.session : null);
  if (ident?.id && typeof o.session === 'string' && o.session !== ident.id) return out({ status: 'usage', reason: `session-mismatch: --session ${o.session} is not this session (${ident.id})` }, 2);
  if (!sid || !['propose', 'status', 'cancel', 'answer'].includes(cmd)) return out({ status: 'usage', usage: USAGE }, 2);
  if (cmd === 'propose') {
    if (typeof o.summary !== 'string' || !o.summary.trim()) return out({ status: 'usage', usage: USAGE, reason: '--summary required' }, 2);
    const kind = typeof o.kind === 'string' && KINDS.has(o.kind) ? o.kind : 'generic';
    if (kind !== 'generic') return out({ status: 'usage', reason: 'only generic proposals are registered from the CLI' }, 2);
    const p = proposeConfirmation({ projectRoot: root, sessionId: sid, engine: ident?.engine || 'claude', taskInstanceId: liveTaskId(root, sid), kind, summary: o.summary, impact: typeof o.impact === 'string' ? o.impact : '' });
    return out({ status: 'pending', id: p.id, expiresAt: new Date(p.expiresAt).toISOString(), ask: renderProposal(p), options: ['Có (Đề xuất)', 'Không'] }, 0);
  }
  if (cmd === 'status') { const p = readPendingConfirmation(root, sid); return out(p ? { status: 'pending', proposal: p, ask: renderProposal(p) } : { status: 'none' }, 0); }
  if (cmd === 'cancel') return out({ status: cancelConfirmation({ projectRoot: root, sessionId: sid, reason: 'cli-cancel' }) ? 'cancelled' : 'none' }, 0);
  // answer: records an AskUserQuestion button answer (the chat path is resolved by the prompt hook).
  const r = resolveConfirmation({ projectRoot: root, sessionId: sid, taskInstanceId: liveTaskId(root, sid), reply: typeof o.reply === 'string' ? o.reply : '' });
  return out({ status: r.status, ...(r.proposal ? { id: r.proposal.id, summary: r.proposal.summary } : {}) }, 0);
}

// A symlinked entry path keeps its link spelling in argv[1] while import.meta.url is the real path: compare both.
const isDirectRunMain = () => {
  if (!process.argv[1]) return false;
  try {
    const a = path.resolve(process.argv[1]);
    if (a === fileURLToPath(import.meta.url)) return true;
    return fs.realpathSync(a) === fileURLToPath(import.meta.url);
  } catch { return false; }
};
if (isDirectRunMain()) {
  main(process.argv.slice(2)).catch((e) => { process.stdout.write(`${JSON.stringify({ status: 'failed', reason: String(e?.message || e).slice(0, 200) })}\n`); process.exitCode = 3; });
}
