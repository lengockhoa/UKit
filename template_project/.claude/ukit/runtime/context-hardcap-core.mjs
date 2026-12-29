// context-hardcap core: PreToolUse context-tier gate (tiers 100k/150k/200k/250k; >=250k STOP blocks
// Edit/Write/Bash except persist-to-disk writes). Shared by the in-proc chain step (hooks/context-hardcap-gate.mjs)
// and the CLI entry used by context-hardcap-gate.sh. Returns {code, stdout, stderr}. Infra failures fail OPEN
// but ANNOUNCED (systemMessage); only the deliberate STOP tier returns code 2.
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const fsp = fsSync.promises;
// Gate only mutating/costly tools; the settings matcher regex also matches NotebookEdit/MultiEdit.
const GATED_TOOLS = new Set(['Edit', 'Write', 'Bash', 'NotebookEdit', 'MultiEdit']);
const COOLDOWN_MS = 10 * 60 * 1000;
// Every fs access is async: a sync read on a stalled mount would park the loop and the deadline could never fire.
async function readJsonSafe(filePath, fallback = null) {
  try { return JSON.parse((await fsp.readFile(filePath, 'utf8')).replace(/^\uFEFF/, '')); } catch { return fallback; }
}
// Canonical form of a path's folders (nearest existing one); the last name is never followed, so a link to a file
// elsewhere cannot turn that path into a persist target.
async function realParent(absPath) {
  const tail = [path.basename(absPath)];
  for (let dir = path.dirname(absPath); ; dir = path.dirname(dir)) {
    try { return path.join(await fsp.realpath(dir), ...tail); } catch { /* not there yet */ }
    if (path.dirname(dir) === dir) return absPath;
    tail.unshift(path.basename(dir));
  }
}
const msg = (systemMessage) => `${JSON.stringify({ systemMessage })}\n`;

export const lateMessage = (ms) => msg(`UKit context hard-cap gate: evaluation exceeded its ${ms}ms deadline; this tool call proceeded without the hard-cap check.`);

export async function evaluateHardcapGate({ payload, projectRoot, runtimeDir, salvagedToolName = '' }) {
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  try {
    payload = payload && typeof payload === 'object' ? payload : {};
    // Degraded (truncated) input: the shell salvaged just tool_name.
    if (salvagedToolName) payload.tool_name = salvagedToolName;
    const toolName = payload.tool_name || '';
    if (!GATED_TOOLS.has(toolName)) return ok();

    const config = await readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'config.json'), {}) || {};
    // Session-scoped pressure bookkeeping: decide for THIS session's record.
    const sessionConfig = {
      ...config,
      sessionId: typeof payload.session_id === 'string' && payload.session_id.trim() ? payload.session_id.trim() : undefined,
    };
    // Liveness backstop: only an explicit boolean true enables it; a wrong-shaped value never bricks mutations.
    const rawHardCapBlock = config?.compact?.hardCapBlock;
    if (rawHardCapBlock === false || (rawHardCapBlock !== undefined && typeof rawHardCapBlock !== 'boolean')) return ok();

    const thresholdModulePath = path.join(runtimeDir, 'compact-threshold.mjs');
    try { await fsp.access(thresholdModulePath); } catch {
      return ok(msg('UKit context hard-cap gate: compact-threshold runtime missing — gate skipped this pass; run: ukit install'));
    }

    const mod = await import(pathToFileURL(thresholdModulePath).href);
    const pressurePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'compact-pressure.json');
    const rawState = await readJsonSafe(pressurePath, null);

    // Sync with the transcript's compact_boundary entries (a compaction the PreCompact hook missed), persist the reset once.
    let state = await mod.buildCompactPressureState(rawState, sessionConfig);
    try {
      const synced = await mod.syncCompactPressureStateWithTranscript(state, sessionConfig, payload.transcript_path);
      if (synced.reset || synced.probed) {
        // withFileLock is fail-closed: a contended lock skips the write (undefined); keep the synced in-memory state.
        state = (await mod.writeCompactPressureState(projectRoot, synced.state, sessionConfig)) ?? synced.state;
      }
    } catch {
      state = await mod.buildCompactPressureState(rawState, sessionConfig);
    }
    // projectRoot explicit: negotiate the cap from THIS project's published capacity record.
    const thresholds = await mod.buildCompactThresholds({ ...config, projectRoot });

    const rawSessionId = typeof payload.session_id === 'string' && payload.session_id.trim() ? payload.session_id.trim() : 'default';
    const sessionKey = rawSessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
    const advisoryPath = path.join(projectRoot, '.ukit', 'storage', 'cache', `hardcap-grace.${sessionKey}.json`);

    const capacityModule = await import(pathToFileURL(path.join(runtimeDir, 'context-capacity.mjs')).href);
    const tiers = thresholds.tiers || capacityModule.resolveContextTiers(config);
    const tier = capacityModule.classifyContextTier(state.estimatedTotalTokens, tiers);

    if (tier === 'green' || tier === 'yellow') {
      try { await fsp.rm(advisoryPath, { force: true }); } catch { /* advisory only */ }
      return ok();
    }
    const message = capacityModule.contextTierMessage(tier, state.estimatedTotalTokens, tiers);

    if (tier === 'stop') {
      // Persist-to-disk writes stay allowed so the session can land its state before auto-compaction.
      const input = payload?.tool_input || {};
      const target = String(input.file_path || input.notebook_path || '');
      const isPersist = (from, to) => /^(docs\/(STATUS|WORKLOG|TASKS)\.md|docs\/AI_HANDOFF\/|\.ukit\/)/
        .test(path.relative(from, to).split(path.sep).join('/'));
      const absolute = target ? path.resolve(projectRoot, target) : '';
      // A linked project folder gives one file two spellings: retry with both sides canonical.
      const persistWrite = toolName !== 'Bash' && absolute !== '' && (isPersist(projectRoot, absolute)
        || isPersist(await fsp.realpath(projectRoot).catch(() => projectRoot), await realParent(absolute)));
      if (persistWrite) return ok(msg(message));
      return { code: 2, stdout: '', stderr: `${message}\nAllowed now: Write/Edit to docs/STATUS.md, docs/AI_HANDOFF/** or .ukit/**.\n` };
    }

    const last = await readJsonSafe(advisoryPath, null);
    if (last && last.tier === tier && Number.isFinite(last.ts) && Date.now() - last.ts >= 0 && Date.now() - last.ts < COOLDOWN_MS) return ok();
    try {
      await fsp.mkdir(path.dirname(advisoryPath), { recursive: true });
      await fsp.writeFile(advisoryPath, JSON.stringify({ ts: Date.now(), tier, tokens: state.estimatedTotalTokens }));
    } catch { /* losing the cooldown only repeats the advisory */ }
    return ok(msg(message));
  } catch (err) {
    // Logic error fails OPEN but is announced (SPEC §8(ii)); stderr mirrors the old inline catch.
    return {
      code: 0,
      stdout: msg(`UKit context hard-cap gate: internal error (${String(err?.message ?? err).slice(0, 200)}) — the gate failed open and did NOT run the context advisory this call; run: ukit install to repair.`),
      stderr: `context-hardcap-gate: internal error, failing open: ${err?.message ?? err}\n`,
    };
  }
}

// CLI (context-hardcap-gate.sh): INPUT_FILE staged payload, PROJECT_ROOT; deadline announces then exits 0.
const isCli = (() => { try { return !!process.argv[1] && fsSync.realpathSync(process.argv[1]) === fsSync.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isCli) {
  const deadlineMs = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
  setTimeout(() => {
    try { process.stdout.write(lateMessage(deadlineMs)); } catch {}
    process.exit(0);
  }, deadlineMs).unref();
  let payload = {};
  try { payload = JSON.parse(await fsp.readFile(process.env.INPUT_FILE || '', 'utf8')); } catch {}
  const res = await evaluateHardcapGate({
    payload,
    projectRoot: process.env.PROJECT_ROOT || process.cwd(),
    runtimeDir: path.dirname(fileURLToPath(import.meta.url)),
    salvagedToolName: process.env.UKIT_SALVAGE_ACTIVE === '1' ? (process.env.UKIT_SALVAGED_TOOL_NAME || '') : '',
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  process.exitCode = res.code;
  setImmediate(() => process.exit(res.code));
}
