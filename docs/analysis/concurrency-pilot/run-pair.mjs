// Fixed two-arm experiment runner; real Claude CLI workers, no direct API calls.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createPilotSupervisor } from './pilot-process.mjs';
import { assessHostObservation } from './host-observation.mjs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.argv[2];
if (!root) throw Error('explicit prepared control root required');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const spec = fs.readFileSync(path.join(root, 'PILOT_SPEC.md'), 'utf8');
if (sha(spec) !== fs.readFileSync(path.join(root, 'spec-sha256.txt'), 'utf8').trim()) throw Error('spec drift');
for (const [key, value] of Object.entries({ ANTHROPIC_DEFAULT_OPUS_MODEL: 'unic-opus', ANTHROPIC_DEFAULT_SONNET_MODEL: 'unic-sonnet', ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' })) if (process.env[key] !== value) throw Error(`configured mapping drift: ${key}`);
const fixtureHashes = JSON.parse(fs.readFileSync(path.join(root, 'frozen-acceptance-sha256.json')));
const tasks = [
  { id: 'F1', dir: 'a', module: 'slug.py', request: 'Implement slugify(text): lowercase, ASCII accent folding, separator collapse/trim, empty/symbol-only -> empty. Review Unicode normalization and input-dependent exceptions.' },
  { id: 'F2', dir: 'b', module: 'ratelimit.py', request: 'Implement TokenBucket(rate,capacity,clock): initially full; allow consumes one; elapsed refill with fractional tokens and capacity clamp. Define/test invalid parameters and backward clock behavior. Injected clock only, no sleeps.' },
  { id: 'F3', dir: 'c', module: 'parse.py', request: 'Implement parse_kv(text): newline records, blank lines ignored, first equals split only, duplicate raises ValueError naming key. Define/test malformed records; preserve additional equals.' },
  { id: 'F4', dir: 'd', module: 'merge.py', request: 'Implement merge(left,right): recursive dict merge, right wins, lists replace, no input mutation. Test nested alias isolation and scalar/dict replacement.' },
];
// Validate BOTH setups before spending either arm; exclusive claim prevents resume/retry.
const initialCheckpoint = JSON.parse(fs.readFileSync(path.join(here, 'CHECKPOINT.json')));
for (const cap of [2, 4]) {
  if (initialCheckpoint.execution[`arm${cap}`].state !== 'NOT_STARTED') throw Error(`arm ${cap} already started; never restart`);
  const arm = path.join(root, `arm${cap}`);
  if (fs.existsSync(path.join(root, `results-arm${cap}`))) throw Error('prior arm evidence exists');
  for (const [f, h] of Object.entries(fixtureHashes)) if (sha(fs.readFileSync(path.join(arm, 'fixtures', f))) !== h) throw Error('frozen AC drift');
  for (const task of tasks) if (fs.existsSync(path.join(arm, 'fixtures', task.dir, task.module))) throw Error('implementation already exists');
}
fs.writeFileSync(path.join(root, 'pair-started.json'), JSON.stringify({ at: new Date().toISOString(), pid: process.pid }), { flag: 'wx' });
const pairStarted = performance.now();
const pair = [];
let interrupted = false;
const checkpointPath = path.join(here, 'CHECKPOINT.json');
function checkpoint(cap, data) {
  const c = JSON.parse(fs.readFileSync(checkpointPath));
  Object.assign(c.execution[`arm${cap}`], data);
  c.execution.pairMinutesRemaining = Math.max(0, 90 - (performance.now() - pairStarted) / 60000);
  c.state = data.state === 'RUNNING' ? `ARM_${cap}_RUNNING` : `ARM_${cap}_${data.state}`;
  fs.writeFileSync(checkpointPath, JSON.stringify(c, null, 2) + '\n');
}
for (const cap of [2, 4]) {
  if (interrupted) break;
  const arm = path.join(root, `arm${cap}`), evidence = path.join(root, `results-arm${cap}`);
  fs.mkdirSync(evidence); // exclusive: no whole-arm retry
  for (const [f, h] of Object.entries(fixtureHashes)) if (sha(fs.readFileSync(path.join(arm, 'fixtures', f))) !== h) throw Error('frozen AC drift');
  for (const task of tasks) if (fs.existsSync(path.join(arm, 'fixtures', task.dir, task.module))) throw Error('implementation already exists');
  const started = performance.now();
  const budgetMs = Math.min(45 * 60_000, 90 * 60_000 - (started - pairStarted));
  const timeline = fs.openSync(path.join(evidence, 'timeline.jsonl'), 'wx');
  const sup = createPilotSupervisor({ cap, deadlineMs: budgetMs, termGraceMs: 3000, requireUsagePerJob: true, onEvent: (e) => fs.writeSync(timeline, JSON.stringify(e) + '\n') });
  sup.start();
  checkpoint(cap, { state: 'RUNNING', startedAt: new Date().toISOString(), evidenceRoot: evidence });
  const onInterrupt = () => { interrupted = true; void sup.stop('runner-interrupted'); };
  process.on('SIGTERM', onInterrupt);
  process.on('SIGINT', onInterrupt);
  const jobs = [], usage = [], errors = [], reviews = {}, testResults = {};
  let retryUsed = false, count = 0;
  const test = (scope = '') => {
    const r = spawnSync(path.join(root, 'venv/bin/python'), ['-I', path.join(here, 'run-acceptance.py'), arm, ...(scope ? [`fixtures/${scope}`] : [])], { cwd: root, encoding: 'utf8', timeout: Math.max(1, Math.min(30_000, budgetMs - (performance.now() - started))) });
    return { code: r.status, output: (r.stdout || '') + (r.stderr || ''), error: r.error?.message ?? null };
  };
  async function host(id, role, cwd, prompt) {
    if (!sup.state.admissionOpen) return { ok: false, text: '', reason: 'dispatch-closed' };
    const alias = role === 'implementation' || role === 'fix' ? 'sonnet' : 'opus';
    const tools = role === 'main' ? 'Read' : 'Read,Edit,Write';
    const config = path.join(evidence, `config-${id}`);
    const env = { ...process.env, CLAUDE_CONFIG_DIR: config };
    delete env.CLAUDECODE;
    const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', alias, '--effort', 'high', '--tools', tools, '--allowedTools', tools, '--disallowedTools', 'mcp__*', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--disable-slash-commands', '--no-session-persistence', '--safe-mode', '--restricted', '--permission-mode', 'dontAsk', '--permission-prompts', 'none'];
    const result = await sup.submit({ id, role, command: '/Users/lenk/.local/bin/claude', args, cwd, env, allowedTools: tools.split(','), expectedModel: `unic-${alias}` });
    count += result.dispatched ? 1 : 0;
    fs.writeFileSync(path.join(evidence, `${id}.jsonl`), result.stdout || '');
    fs.writeFileSync(path.join(evidence, `${id}.stderr.txt`), result.stderr || '');
    if (result.code !== 0 || result.error) errors.push(`${id}: code=${result.code} signal=${result.signal} error=${result.error ?? 'none'}`);
    const events = (result.stdout || '').split('\n').filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
    const observation = assessHostObservation(events);
    const final = events.find((e) => e.type === 'result');
    const allowed = tools.split(',');
    const toolSafe = observation.init?.tools?.every((t) => allowed.includes(t)) && observation.init?.mcp_servers?.length === 0;
    const modelSafe = observation.init?.model === `unic-${alias}`;
    const frozenSafe = Object.entries(fixtureHashes).every(([f, h]) => fs.existsSync(path.join(arm, 'fixtures', f)) && sha(fs.readFileSync(path.join(arm, 'fixtures', f))) === h);
    const ok = result.code === 0 && observation.ready && observation.aggregateUsage !== null && toolSafe && modelSafe && frozenSafe && final?.is_error === false;
    if (!frozenSafe) errors.push(`${id}: frozen acceptance violation`);
    jobs.push({ id, role, code: result.code, durationMs: result.durationMs, ok, requested: alias, initModel: observation.init?.model, requestedEffort: 'high', perTurnEffortActive: observation.init?.per_turn_effort_active ?? null, assistantModels: [...new Set(events.filter((e) => e.type === 'assistant').map((e) => e.message?.model))], usageSource: observation.usageSource, missingMessageFields: observation.missingFields });
    if (observation.aggregateUsage) usage.push({ id, role, ...observation.aggregateUsage });
    else errors.push(`${id}: usage UNKNOWN`);
    const totals = sumUsage(usage);
    if (!ok || totals.noncache >= 600_000 || totals.cacheRead >= 4_000_000 || totals.cacheWrite >= 200_000) await sup.stop(!ok ? `preflight-or-usage:${id}` : 'observed-threshold');
    return { ok, text: final?.result || '', reason: ok ? null : 'host-validation', observation };
  }
  function sumUsage(rows) {
    const input = rows.reduce((n, r) => n + r.input_tokens, 0), output = rows.reduce((n, r) => n + r.output_tokens, 0);
    return { input, output, noncache: input + output, cacheRead: rows.reduce((n, r) => n + r.cache_read_input_tokens, 0), cacheWrite: rows.reduce((n, r) => n + r.cache_creation_input_tokens, 0) };
  }
  try {
    const main = await host('main-plan', 'main', arm, `Fresh independent concurrency experiment. ${spec}\nAcknowledge the fixed task order, acceptance and review floor in <=120 words. Do not solve tasks or use tools.`);
    if (main.ok) {
      const ready = tasks.map((task) => ({ stage: 'implementation', task, readyAt: performance.now() }));
      const running = new Set();
      const launch = (job) => {
        fs.writeSync(timeline, JSON.stringify({ event: 'ready_dispatched', task: job.task.id, stage: job.stage, queueDelayMs: performance.now() - job.readyAt, tMs: performance.now() - started }) + '\n');
        const promise = (async () => {
          const { task, stage } = job, cwd = path.join(arm, 'fixtures', task.dir);
          const base = `You own ONLY this working directory. No shell/nested agents/network tools. Do not edit frozen tests (test_slug.py/test_bucket.py/test_parse.py/test_merge.py). ${task.request}\nRead existing tests. You may add scoped edge tests under tests/, using the same fixtures.<task-directory>.<module> import style as frozen tests (not top-level imports). Never claim commands ran: external harness runs tests. `;
          if (stage === 'implementation' || stage === 'fix') {
            const r = await host(`${task.id}-${stage}`, stage, cwd, base + (stage === 'fix' ? `Fix reviewer findings: ${reviews[task.id]?.text || ''}` : 'Implement the module and return brief behavior notes.'));
            testResults[task.id] = test(task.dir);
            if (r.ok) ready.unshift({ stage: stage === 'fix' ? 'rereview' : 'review', task, readyAt: performance.now() });
          } else {
            const implementationPath = path.join(cwd, task.module);
            const reviewedHash = sha(fs.readFileSync(implementationPath));
            const r = await host(`${task.id}-${stage}`, 'review', cwd, base + `Independently review latest implementation, add edge tests as needed. External test result:\n${JSON.stringify(testResults[task.id])}\nReturn explicit REVIEW_APPROVED or REVIEW_CHANGES_REQUIRED, with concrete findings. Approval must cover actual latest code. Do not modify implementation.`);
            testResults[task.id] = test(task.dir);
            reviews[task.id] = { text: r.text, reviewedHash, approved: r.ok && reviewedHash === sha(fs.readFileSync(implementationPath)) && /\bREVIEW_APPROVED\b/.test(r.text) && !/\bREVIEW_CHANGES_REQUIRED\b/.test(r.text) && testResults[task.id].code === 0 };
            if (!reviews[task.id].approved && !retryUsed && stage !== 'rereview' && sup.state.admissionOpen) { retryUsed = true; ready.unshift({ stage: 'fix', task, readyAt: performance.now() }); }
          }
        })().catch(async (e) => { errors.push(String(e)); await sup.stop('runner-error'); }).finally(() => running.delete(promise));
        running.add(promise);
      };
      while ((ready.length || running.size) && sup.state.admissionOpen) {
        while (ready.length && running.size < cap && sup.state.admissionOpen) launch(ready.shift());
        if (running.size) await Promise.race(running);
      }
      await Promise.all(running);
      const integrated = test();
      const frozen = Object.entries(fixtureHashes).every(([f, h]) => sha(fs.readFileSync(path.join(arm, 'fixtures', f))) === h);
      const verified = tasks.filter((t) => frozen && testResults[t.id]?.code === 0 && reviews[t.id]?.approved && fs.existsSync(path.join(arm, 'fixtures', t.dir, t.module)) && reviews[t.id].reviewedHash === sha(fs.readFileSync(path.join(arm, 'fixtures', t.dir, t.module))));
      const approvals = verified.length === tasks.length;
      const finalMain = await host('main-final', 'main', arm, `Final independent integration decision. Fixed requirements:\n${spec}\nTest results:${JSON.stringify({ integrated, testResults, frozen, reviews, currentHashes: Object.fromEntries(tasks.map((t) => [t.id, fs.existsSync(path.join(arm, 'fixtures', t.dir, t.module)) ? sha(fs.readFileSync(path.join(arm, 'fixtures', t.dir, t.module))) : null])) })}\nRead implementations if needed. Return ARM_ACCEPTED only if every task has latest approval, frozen AC and integrated tests pass; otherwise ARM_INCOMPLETE. Do not modify files.`);
      const accepted = finalMain.ok && frozen && approvals && integrated.code === 0 && /\bARM_ACCEPTED\b/.test(finalMain.text) && !/\bARM_INCOMPLETE\b/.test(finalMain.text);
      pair.push({ cap, state: accepted ? 'COMPLETE' : 'INCOMPLETE', verifiedTasks: verified.length, integrated, frozen, reviews, retryUsed });
    } else pair.push({ cap, state: 'INCOMPLETE', verifiedTasks: 0, reason: main.reason });
  } catch (e) {
    errors.push(String(e));
    pair.push({ cap, state: 'INCOMPLETE', verifiedTasks: 0, reason: 'runner-error' });
  } finally {
    await sup.stop('arm-finished');
    const result = pair.find((r) => r.cap === cap) || { cap, state: 'INCOMPLETE', verifiedTasks: 0 };
    Object.assign(result, { wallMs: performance.now() - started, jobs, usageRows: usage, observedTotals: usage.length ? sumUsage(usage) : null, usageCoverage: `${usage.length}/${count} final CLI sessions; hidden provider attempts UNKNOWN`, errors, peak: sup.state.peak, dispatched: count, timeline: 'timeline.jsonl', backendIdentity: 'UNKNOWN', perRequestInput: 'UNKNOWN' });
    result.observedOvershoot = result.observedTotals ? { noncache: Math.max(0, result.observedTotals.noncache - 600000), cacheRead: Math.max(0, result.observedTotals.cacheRead - 4000000), cacheWrite: Math.max(0, result.observedTotals.cacheWrite - 200000) } : null;
    result.stopReason = sup.state.closeReason;
    if (!pair.includes(result)) pair.push(result);
    fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2));
    process.off('SIGTERM', onInterrupt);
    process.off('SIGINT', onInterrupt);
    fs.closeSync(timeline);
    checkpoint(cap, { state: result.state, elapsedMinutes: result.wallMs / 60000, allocatedMinutesRemaining: Math.max(0, 45 - result.wallMs / 60000), observedUsage: result.observedTotals, thresholdAllocationUnspent: false });
    fs.writeFileSync(path.join(root, 'pair-result.json'), JSON.stringify(pair, null, 2));
  }
}
console.log(JSON.stringify(pair.map(({ cap, state, wallMs, verifiedTasks, observedTotals, peak }) => ({ cap, state, wallMs, verifiedTasks, observedTotals, peak })), null, 2));
