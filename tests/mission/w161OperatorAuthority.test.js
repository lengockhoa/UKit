// @test-size small
// V5-09 (wave 16, N=1): operator-owned service restarts and shared processes keep their real authority.
import { describe, expect, it } from 'vitest';
import { bashOperationReceipt, preservesNativeOperationExit } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import { processIdentity, processLiveness } from '../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';

const goal = { domain: 'service-runtime', requiredTargets: ['nginx', 'api'] };
const rcpt = (cmd, o = {}) => bashOperationReceipt(cmd, o.response ?? { stdout: '' }, o.ok ?? true, o.goal ?? goal, { sessionId: 's1', harness: 'claude-code', ...o.ctx });

describe('a service restart counts only as the exact operator action it was', () => {
  // V5-09 #366
  it('a native restart of a required service is a session-scoped mutation naming that service', () => {
    expect(rcpt('systemctl restart nginx')).toMatchObject({ success: true, operation: { domain: 'service-runtime', role: 'mutation', target: 'nginx', scope: 'session:s1' } });
    expect(rcpt('pm2 restart api').operation.target).toBe('api');
  });

  // V5-09 #366
  it('a restart of a service the owner did not name is attributed to (other), never to a required target', () => {
    expect(rcpt('systemctl restart postgres').operation.target).toBe('(other)');
  });

  // V5-09 #366
  it('a restart with no session identity cannot be attributed and never succeeds', () => {
    const r = rcpt('systemctl restart nginx', { ctx: { sessionId: '' } });
    expect(r.success).toBe(false);
    expect(r.operation.scope).toBe(null);
  });

  // V5-09 #366
  it('a failed transport or a status-swallowing pipeline does not pass as a restart', () => {
    expect(rcpt('systemctl restart nginx', { ok: false }).success).toBe(false);
    const piped = rcpt('systemctl restart nginx | tee out.log');
    expect(piped).toMatchObject({ success: false, exitStatusUnproven: true });
    expect(rcpt('systemctl restart nginx || true').success).toBe(false);
  });

  // V5-09 #366
  it('read-only service commands are not restarts: no receipt is produced', () => {
    expect(rcpt('systemctl status nginx')).toBe(null);
    expect(rcpt('ls /etc/nginx')).toBe(null);
  });

  // V5-09 #366
  it('a deploy script counts only when the owner named it; an informational run (--status) changes nothing', () => {
    const g = { ...goal, deployCommand: 'sync_server.sh' };
    expect(rcpt('bash sync_server.sh --prod', { goal: g }).operation.role).toBe('mutation');
    expect(rcpt('bash sync_server.sh --status', { goal: g })).toBe(null);
    expect(rcpt('bash other_script.sh', { goal: g })).toBe(null);
  });

  // V5-09 #366
  it('exit attribution is kept only for simple foreground commands and && chains', () => {
    expect(preservesNativeOperationExit('systemctl restart nginx && systemctl restart api')).toBe(true);
    expect(preservesNativeOperationExit('systemctl restart nginx &')).toBe(false);
    expect(preservesNativeOperationExit('systemctl restart nginx; echo ok')).toBe(false);
    expect(preservesNativeOperationExit('nohup systemctl restart nginx')).toBe(false);
  });
});

describe('a shared process is not owned just because its pid is alive', () => {
  const START = 'Mon Dec  9 10:00:00 2026';
  // V5-09 #366
  it('an alive pid with a different start time is reused (another owner), not alive', () => {
    const proc = { pid: 4242, start: START, status: 'verified' };
    expect(processLiveness(proc, { probe: () => ({ exists: true, start: START }) })).toBe('alive');
    expect(processLiveness(proc, { probe: () => ({ exists: true, start: 'Tue Dec 10 09:00:00 2026' }) })).toBe('reused');
    expect(processLiveness(proc, { probe: () => ({ exists: false, start: null }) })).toBe('dead');
  });

  // V5-09 #366
  it('an unverifiable process stays unknown and is never guessed alive or dead', () => {
    expect(processLiveness({ pid: 4242, start: null, status: 'unknown' })).toBe('unknown');
    expect(processLiveness({ pid: 4242, start: START, status: 'verified' }, { probe: () => ({ exists: null, start: null }) })).toBe('unknown');
    expect(processIdentity(4242, { probe: () => ({ exists: null, start: null }) })).toEqual({ pid: 4242, start: null, status: 'unknown' });
    expect(processIdentity(-1)).toBe(null);
  });
});
