// b48 lane 5, V5-01:055: the ready condition of a task admitted through the installed command, and each state that takes it away.
// Plan: 1 heavy case, one packed package and one project; every state is made by a real command and read with `close-check --json`.
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { CODE, MASTER, TESTS, host, parts, task } from './l5-admission.js';
import { mkBase, packPrefix } from './l5-installed.js';

/** What the closure names as missing, by the kind of state it is read from. */
const missing = (c) => ({ exit: c.exit, verdict: c.verdict, policy: c.ownerStop ? `owner STOP ${c.ownerStop.promptId}` : c.goalStopped ? 'goal stopped' : null, source: [c.refused.length > 0, c.stale.length > 0], execution: [c.unverified.length > 0, c.openJobs.length > 0] });
const READY = { exit: 0, verdict: 'closable', policy: null, source: [false, false], execution: [false, false] };

it('V5-01:055 an admitted task is ready only while policy, source and execution state all hold, and the check names the one that does not', () => {
  const base = mkBase('ready'); const p = packPrefix(base); const root = task(base, 'proj', p); const h = host(p, root, 'owner-1'); h.command(MASTER);
  const state = () => missing(h.closure()); const prove = () => expect(h.mission('verify', 'all', 'test', 'npm test', '--run').exit).toBe(0);
  h.edit('src/retry.js', CODE.fixed); h.edit('tests/retry.test.mjs', TESTS + parts.FATAL);
  // execution: no proof yet, then a job that has not ended
  expect(state()).toEqual({ ...READY, exit: 1, verdict: 'not-closable', execution: [true, false] });
  prove(); expect(state()).toEqual(READY);
  h.agent('w1', 'Look at src/retry.js.'); h.hook('PostToolUse', 'Agent', { tool_use_id: 'w1', tool_input: { description: 'w1', prompt: 'x' }, tool_response: { status: 'completed' } });
  expect(h.mission('job', 'start', 'soak', 'node', 'soak.mjs', '--pid', String(process.pid)).exit).toBe(0);
  expect(state()).toMatchObject({ verdict: 'not-closable', source: [false, false], execution: [false, true] });
  expect(h.mission('job', 'end', 'soak', 'completed').exit).toBe(0); expect(state()).toEqual(READY);
  // source: the file the proof ran on changes, then the stored original of the owner
  h.edit('src/retry.js', `${CODE.fixed}// touched\n`); expect(state()).toMatchObject({ exit: 1, verdict: 'not-closable', policy: null, source: [false, true] });
  prove(); expect(state()).toEqual(READY);
  const j = path.join(h.storage, 'mission', h.active(), 'journal.jsonl'); const kept = fs.readFileSync(j, 'utf8'); fs.writeFileSync(j, kept.replace('must end the retry after one call', 'may be retried as often as you like'));
  expect(state()).toMatchObject({ exit: 1, verdict: 'not-closable', policy: null, source: [true, false] }); fs.writeFileSync(j, kept); expect(state()).toEqual(READY);
  // policy: the owner says stop, and later to go on
  h.say('dừng lại'); expect(state()).toMatchObject({ exit: 1, verdict: 'not-closable', policy: expect.stringMatching(/^owner STOP P-\d+$/), source: [false, false] });
  h.say('tiếp tục'); expect(state()).toEqual(READY);
}, 400_000);
