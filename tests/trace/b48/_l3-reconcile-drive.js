// Workers whose task or candidate moves on while they run, in an installed project. No assertions here.
import { installed } from './_l3-installed.js';

export function drive() {
  const I = installed({ 'package.json': '{"name":"rec","type":"module","scripts":{"test":"node --test"}}\n', 'src/calc.js': 'export const add = (a, b) => a - b;\n' }, 'l3-rec-');
  const out = { install: I.ukit('install').exit }; const A = 'rec-a'; const m = (...a) => I.ukit('mission', ...a);
  const input = (n) => ({ description: `fix ${n}`, subagent_type: 'feature-implementer', prompt: `Fix add() in src/calc.js, part ${n}. R-1` });
  const pre = (id, s = A) => I.event(s, 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: input(id) });
  const post = (id, name = 'PostToolUse', more = { tool_response: { status: 'completed', content: [{ type: 'text', text: 'done' }] } }) => I.event(A, name, { tool_name: 'Agent', tool_use_id: id, tool_input: input(id), ...more });
  const work = (id, moved) => { const start = pre(id); const change = moved?.(); return { start, change, end: post(id) }; };
  I.say(A, 'Fix add() in src/calc.js. It must add its two numbers.');
  I.put('plan.json', JSON.stringify({ objective: 'fix add', milestones: [{ id: 'M1', title: 'fix' }] })); out.plan = m('plan', 'set', 'plan.json', '--session', A).exit;
  m('plan', 'candidate', 'cand-one', '--session', A);
  out.same = work('w-same');
  out.candidate = work('w-cand', () => m('plan', 'candidate', 'cand-two', '--session', A));
  out.after = work('w-after');
  out.revised = work('w-rev', () => I.say(A, 'Fix add() in src/calc.js: it must also reject text values with a TypeError.'));
  // a background worker: launch answer first, completion as a host notification
  const bg = pre('w-bg'); post('w-bg', 'PostToolUse', { tool_response: { isAsync: true, status: 'async_launched', agentId: 'ag1' } }); m('plan', 'candidate', 'cand-three', '--session', A);
  out.background = { start: bg, end: I.say(A, '<task-notification>\n<task-id>ag1</task-id>\n<tool-use-id>w-bg</tool-use-id>\n<status>completed</status>\n</task-notification>') };
  // the CLI steps that Codex uses
  out.cliStart = m('dispatch', 'start', 'c1', 'Fix add() in src/calc.js R-1', '--session', A); m('plan', 'candidate', 'cand-four', '--session', A);
  out.foreign = m('dispatch', 'end', 'c1', 'completed', '--session', 'rec-b'); out.cliEnd = m('dispatch', 'end', 'c1', 'completed', '--session', A);
  // an operation reserved for one candidate, answered by a result from another
  out.jobStart = m('plan', 'job', 'start', 'gate', 'test', '--session', A); m('plan', 'candidate', 'cand-five', '--session', A);
  out.jobEnd = m('plan', 'job', 'end', 'gate', 'success', 'log.txt', '--candidate', 'cand-five', '--session', A); out.jobs = [...new Set(I.run('sh', ['-c', 'cat .ukit/storage/mission/M-*/events*.jsonl']).out.split('\n').filter((l) => l.includes('"job.end"')))].map((l) => JSON.parse(l).data);
  out.next = I.bash(A, 'echo go on'); out.I = I;
  return out;
}
