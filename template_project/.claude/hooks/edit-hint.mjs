// edit-hint.mjs — PostToolUse Edit|Write chain step (advisory, always code 0).
// After a successful edit of file X, hands the MODEL the edit-graph hint once per
// file per task (mirror to fix, tests to run, cited memory). Claude Code: JSON
// hookSpecificOutput.additionalContext; omp: the bridge appends stdout verbatim,
// so plain text. Async fs only; self-deadline 400 ms; any failure emits nothing.
import fsp from 'node:fs/promises';
import path from 'node:path';

const DEADLINE_MS = 400; // once per file per task; the step slot is 8 s
const MEMORY_MS = 250; // memory sub-budget: a miss still emits mirrors/tests
const MAX_SEEN = 200;
const MAX_BYTES = 16 * 1024;
const NONE = { code: 0, stdout: '', stderr: '' };
const safe = (v, d) => String(v || d).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || d;
const readJson = async (file) => {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; }
};

// Retention: over 64 entries, drop this step's own `<safe>.<safe>.json` files older than 7 days (max 32 deletions, 128 stats per run). Fire-and-forget.
async function prune(dir, keep) {
  try {
    const names = await fsp.readdir(dir);
    if (names.length <= 64) return;
    let left = 32;
    let stats = 128;
    for (const n of names) {
      if (left <= 0 || stats <= 0) break;
      if (n === keep || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.json$/.test(n)) continue;
      stats -= 1;
      try {
        const f = path.join(dir, n);
        if (Date.now() - (await fsp.stat(f)).mtimeMs <= 7 * 864e5) continue;
        await fsp.unlink(f);
        left -= 1;
      } catch { /* ignore */ }
    }
  } catch { /* retention is best-effort */ }
}

function emit(text, p, env) {
  if (!text) return NONE;
  const omp = p.ukit_harness === 'omp' || env.UKIT_HARNESS === 'omp';
  const stdout = omp
    ? `${text}\n`
    : `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } })}\n`;
  return { code: 0, stdout, stderr: '' };
}

// null: not a memory source (fall through to the graph hint); '' clean; else one advisory line.
async function memoryAdvisory(projectRoot, rel, config, signal) {
  try {
    const recall = await import('../ukit/runtime/memory-recall.mjs');
    const entries = recall.normalizeMemorySources(config ?? {});
    // Sync pre-check: no directory listing for edits that are not a memory source.
    if (!recall.matchesMemorySource(entries, rel)) return null;
    const sources = await recall.expandMemorySources(projectRoot, entries);
    if (!sources.includes(rel)) return null;
    const check = await import('../ukit/runtime/memory-check.mjs');
    const res = await check.checkMemorySources(projectRoot, {
      sources, engine: { tokenize: recall.tokenize, parseMarkdownBullets: recall.parseMarkdownBullets }, files: [rel],
    });
    return signal.aborted ? '' : check.formatCheckLine(res);
  } catch {
    return '';
  }
}

async function hint(ctx, signal, commit) {
  const { payload: p = {}, projectRoot, env = {} } = ctx;
  if (env.UKIT_EDIT_HINTS === '0' || process.env.UKIT_EDIT_HINTS === '0') return NONE;
  if (!['Edit', 'Write'].includes(p.tool_name) || !projectRoot) return NONE;
  const res = p.tool_response;
  if (res && (res.is_error === true || res.isError === true || res.success === false)) return NONE;
  const raw = p.tool_input?.file_path;
  if (typeof raw !== 'string' || !raw) return NONE;
  const rel = path.relative(projectRoot, path.resolve(p.cwd || projectRoot, raw)).split(path.sep).join('/');
  if (!rel || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return NONE;

  const config = await readJson(path.join(projectRoot, '.ukit/storage/config.json'));
  if (config?.memory?.editHints?.enabled === false) return NONE;
  const route = await readJson(path.join(projectRoot, '.claude/ukit/skill-router-state.json'));
  const session = safe(p.session_id, 'nosession');
  const task = typeof route?.taskInstanceId === 'string' && route.taskInstanceId ? route.taskInstanceId : session;
  const stateFile = path.join(projectRoot, '.ukit/storage/cache/edit-hints', `${session}.${safe(p.agent_id, 'main')}.json`);
  const prev = await readJson(stateFile);
  const strs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  const st = prev && prev.task === task && Array.isArray(prev.seen)
    ? { task, seen: strs(prev.seen), shownMem: strs(prev.shownMem), advised: strs(prev.advised) }
    : { task, seen: [], shownMem: [], advised: [] };
  const persist = async () => {
    st.seen = st.seen.slice(-MAX_SEEN);
    st.shownMem = st.shownMem.slice(-MAX_SEEN);
    st.advised = st.advised.slice(-MAX_SEEN);
    let body = JSON.stringify(st);
    while (body.length > MAX_BYTES && st.seen.length > 1) {
      st.seen.shift();
      st.shownMem.shift();
      st.advised.shift();
      body = JSON.stringify(st);
    }
    try {
      await fsp.mkdir(path.dirname(stateFile), { recursive: true });
      const tmp = `${stateFile}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, body);
      await fsp.rename(tmp, stateFile);
    } catch { /* state is best-effort */ }
    void prune(path.dirname(stateFile), path.basename(stateFile));
  };
  // 3.5.4: an edited memory source gets the checker's advisory line instead of a graph hint,
  // once per task per finding (the line names file:line and the code), so a project that
  // stays over the cap is not nagged on every edit.
  if (/^docs\/.+\.md$/i.test(rel)) {
    const advisory = await memoryAdvisory(projectRoot, rel, config, signal);
    if (advisory !== null) {
      if (!advisory || st.advised.includes(advisory) || signal.aborted) return NONE;
      commit.on = true;
      st.advised.push(advisory);
      await persist();
      return emit(advisory, p, env);
    }
  }
  if (st.seen.includes(rel)) return NONE;

  const lanes = await import('../ukit/runtime/memory-lanes.mjs');
  const out = await lanes.editHintFor({
    projectRoot, target: rel, config: config ?? {}, signal, memoryBudgetMs: MEMORY_MS,
    exclude: { paths: st.seen, memoryIds: st.shownMem },
  });
  if (signal.aborted) return NONE;
  // Memory missed its budget and there is no graph text: not "nothing to say", retry next edit.
  if (out?.memoryMissed && !out.text) return NONE;

  // Commit point: once state is being marked, finish and emit (a few ms of fs) so a
  // deadline firing mid-write can never mark the file seen without delivering the hint.
  commit.on = true;
  st.seen.push(rel);
  st.shownMem.push(...(out?.memoryIds || []));
  await persist();

  const text = typeof out?.text === 'string' ? out.text.trim() : '';
  if (!text) return NONE;
  const omp = p.ukit_harness === 'omp' || env.UKIT_HARNESS === 'omp';
  const stdout = omp
    ? `${text}\n`
    : `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } })}\n`;
  return { code: 0, stdout, stderr: '' };
}

export async function runHook(ctx = {}) {
  const ac = new AbortController();
  const commit = { on: false };
  const ms = Math.min(DEADLINE_MS, Number.isFinite(ctx.deadlineMs) ? ctx.deadlineMs : DEADLINE_MS);
  const timer = setTimeout(() => ac.abort(), Math.max(1, ms));
  const outer = ctx.signal;
  if (outer) outer.aborted ? ac.abort() : outer.addEventListener('abort', () => ac.abort(), { once: true });
  try {
    return await Promise.race([
      hint(ctx, ac.signal, commit),
      new Promise((resolve) => ac.signal.addEventListener('abort', () => { if (!commit.on) resolve(NONE); }, { once: true })),
    ]);
  } catch {
    return NONE;
  } finally {
    clearTimeout(timer);
  }
}
