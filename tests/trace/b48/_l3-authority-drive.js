// Who may write and who may cause an external effect, in an installed project. No assertions here.
import { installed } from './_l3-installed.js';

export function drive() {
  const I = installed({ 'package.json': '{"name":"auth","type":"module","scripts":{"test":"node --test"}}\n', 'src/calc.js': 'export const add = (a, b) => a - b;\n' }, 'l3-auth-');
  const out = { I, install: I.ukit('install').exit }; const A = 'own-a'; const B = 'own-b'; const as = (s) => (...a) => I.ukit('mission', '--session', s, ...a); const a = as(A); const b = as(B);
  const launch = (s, id, more = {}) => I.event(s, 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'feature-implementer', prompt: 'Fix add() in src/calc.js. R-1', ...more } });
  const ended = (s, id) => I.event(s, 'PostToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'feature-implementer', prompt: 'x' }, tool_response: { status: 'completed', content: [] } });
  const data = (kind) => [...new Set(I.run('sh', ['-c', 'cat .ukit/storage/mission/M-*/events*.jsonl']).out.split('\n').filter((l) => l.startsWith('{')))].map((l) => JSON.parse(l)).filter((e) => e.kind === kind);
  I.say(A, 'Fix add() in src/calc.js. It must add its two numbers.'); I.put('plan.json', JSON.stringify({ objective: 'fix add', releaseGates: ['test'], milestones: [{ id: 'M1', title: 'fix' }] }));
  out.acquire = a('controller', 'acquire'); out.status = b('controller', 'status');
  // writes: a worker launch and the plan state
  out.ownerLaunch = launch(A, 'own-1'); ended(A, 'own-1'); out.otherLaunch = launch(B, 'other-1'); out.otherCli = b('dispatch', 'start', 'other-2', 'Fix add() in src/calc.js');
  out.otherPlan = b('plan', 'set', 'plan.json'); out.ownerPlan = a('plan', 'set', 'plan.json'); out.otherMilestone = b('plan', 'milestone', 'M1', 'done'); out.plan = JSON.parse(a('plan', 'json').out);
  // permission: the owner takes one worker lane away, then gives it back
  const cfg = '.ukit/storage/config.json'; const before = I.read(cfg); const off = JSON.parse(before); off.orchestration = { ...off.orchestration, routeFallback: { prohibited: ['lite', 'code', 'smart'] } };
  I.put(cfg, JSON.stringify(off)); out.prohibited = launch(A, 'own-2'); I.put(cfg, before); out.allowed = launch(A, 'own-3'); ended(A, 'own-3');
  // external effects: intent, publish guard, receipt
  a('plan', 'candidate', 'c1', '1.0.1');
  out.otherIntent = b('plan', 'intent', 'pub', 'npm', 'publish', 'auth@1.0.1'); out.guardOpen = a('guard', 'npm publish');
  out.gate = a('plan', 'evidence', 'test', 'npm-test'); out.guardMet = a('guard', 'npm publish'); out.ownerIntent = a('plan', 'intent', 'pub', 'npm', 'publish', 'auth@1.0.1');
  out.otherReceipt = b('plan', 'receipt', 'pub', 'success', 'x'); out.otherEvidence = b('plan', 'evidence', 'test', 'forged'); out.otherVerify = b('verify', 'AC-1', 'test', 'forged'); out.ownerReceipt = a('plan', 'receipt', 'pub', 'success', 'registry-1.0.1');
  I.say(A, 'STOP'); out.stopLaunch = launch(A, 'own-4'); out.stopIntent = a('plan', 'intent', 'pub2', 'npm', 'publish', 'auth@1.0.2'); out.stopGuard = a('guard', 'npm publish'); out.stopBash = I.event(A, 'PreToolUse', { tool_name: 'Bash', tool_use_id: 'bx', tool_input: { command: 'npm publish' } });
  I.say(A, 'Continue: finish the fix of add() in src/calc.js.'); a('controller', 'release'); out.take = b('controller', 'acquire'); out.taken = launch(B, 'other-3'); out.lost = a('plan', 'milestone', 'M1', 'done');
  out.events = Object.fromEntries(['dispatch', 'plan.set', 'candidate.set', 'evidence.add', 'mutation.intent', 'mutation.receipt'].map((k) => [k, data(k)]));
  return out;
}
