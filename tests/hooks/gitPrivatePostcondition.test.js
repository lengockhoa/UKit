import { describe, it, expect } from 'vitest';
import { bashOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import { foldOperationEvidence, operationEvidenceStatus } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';
const SHA = 'a'.repeat(40);
const goal = { domain: 'git-integrity', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: ['commit', 'push'], visibility: 'PRIVATE' };
function status({ visibility = 'PRIVATE', url = 'https://github.com/owner/repo', command = 'gh repo view owner/repo --json url,visibility', ok = true, observe = true } = {}) {
 const ledger = { taskInstanceId: 't', sessionKey: 's', operationBank: {}, gitAuthority: { head: SHA, branch: 'main', remote: 'origin', remoteUrl: 'git@github.com:owner/repo.git', clean: true } };
 const steps = [['git commit -m docs', '', true], ['git push origin main', '', true], ['git ls-remote origin refs/heads/main', `${SHA}\trefs/heads/main\n`, true]];
 if (observe) steps.push([command, JSON.stringify({url,visibility}), ok]);
 steps.forEach(([cmd, output, success], i) => {
  const r = bashOperationReceipt(cmd, output, success, goal, {sessionId: 's',harness:'claude'});
  if (r) ledger.operationBank = foldOperationEvidence(ledger.operationBank, {...r,taskInstanceId:'t',sessionKey:'s',toolUseId:`u${i}`,sequence:i+1}, ledger);
 });
 return operationEvidenceStatus({...goal,scope:'session:s'}, ledger);
}
describe('private GitHub publication postcondition', () => {
 it('requires native PRIVATE verification of the exact Git remote repository', () => expect(status().complete).toBe(true));
 it.each([
  ['missing', {observe:false}], ['public', {visibility:'PUBLIC'}], ['wrong repo', {url:'https://github.com/other/repo'}],
  ['failed', {ok:false}], ['masked', {command:'gh repo view owner/repo --json url,visibility | cat'}],
 ])('%s visibility cannot complete private publication', (_name, options) => expect(status(options).complete).toBe(false));
});
