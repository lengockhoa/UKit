import { describe, it, expect } from 'vitest';
import { runLevel, classifyAgent, redactTail, parseLockWaitMs } from '../../scripts/bench/parallel-agents.mjs';

// Synthetic home path built at runtime: exercises redaction without a literal absolute path in the test.
const FAKE_HOME = ['', 'Users', 'alice'].join('/');

describe('parallel-agents per-agent report', () => {
  it('records pass shape for each agent', async () => {
    const r = await runLevel(2, 'node -e "process.exit(0)"');
    expect(r.failures).toBe(0);
    expect(r.agents).toHaveLength(2);
    for (const a of r.agents) {
      expect(a).toMatchObject({ exitCode: 0, outcome: 'pass', failureClass: null, stderrTail: '' });
      expect(a.endMs).toBeGreaterThanOrEqual(a.startMs);
      expect(a.lockWaitMs).toBeNull();
    }
  });

  it('classifies non-zero exit with redacted, capped stderr tail', async () => {
    const r = await runLevel(1, `node -e "console.error('x'.repeat(900)+' ${FAKE_HOME}/secret/file.js'); process.exit(3)"`);
    const a = r.agents[0];
    expect(a.exitCode).toBe(3);
    expect(a.failureClass).toBe('non-zero-exit');
    expect(a.stderrTail.length).toBeLessThanOrEqual(400);
    expect(a.stderrTail).not.toContain(FAKE_HOME);
    expect(r.failureClasses).toEqual({ 'non-zero-exit': 1 });
  });

  it('classifies lock-timeout and reports lock wait', async () => {
    const r = await runLevel(1, `node -e "console.error('lock acquisition timed out; lock waited 1234 ms'); process.exit(1)"`);
    expect(r.agents[0].failureClass).toBe('lock-timeout');
    expect(r.agents[0].lockWaitMs).toBe(1234);
  });

  it('classifies a signal-killed child as crash', async () => {
    const r = await runLevel(1, `node -e "process.kill(process.pid,'SIGKILL')"`);
    expect(r.agents[0].failureClass).toBe('crash');
    expect(r.agents[0].signal).toBe('SIGKILL');
  });

  it('classifies deadline kills as timeout', async () => {
    const r = await runLevel(1, 'node -e "setTimeout(()=>{},60000)"', { timeoutMs: 300 });
    expect(r.timedOut).toBe(true);
    expect(r.agents[0].failureClass).toBe('timeout');
    expect(r.failures).toBe(1);
  });

  it('classifyAgent pure precedence', () => {
    expect(classifyAgent({ exitCode: 0 })).toBeNull();
    expect(classifyAgent({ exitCode: 1, timedOut: true })).toBe('timeout');
    expect(classifyAgent({ spawnError: true })).toBe('crash');
    expect(classifyAgent({ exitCode: 2, output: 'lock EEXIST: held by pid 4' })).toBe('lock-timeout');
    expect(classifyAgent({ exitCode: 2, output: 'assert failed' })).toBe('non-zero-exit');
  });

  it('redactTail strips host paths and tokens', () => {
    const t = redactTail('at /private/var/x/y.js token=abc123 /var/folders/zz a@b.com');
    expect(t).not.toMatch(/\/private|\/var\/folders|abc123|a@b\.com/);
  });

  it('parseLockWaitMs returns null without a report', () => {
    expect(parseLockWaitMs('nothing here')).toBeNull();
  });
});

describe('parallel-agents trigger and input record', () => {
  // V5-12 #91
  it('each agent record names its trigger command, input representation, and return value', async () => {
    const cmd = 'node -e "process.exit(4)"';
    const r = await runLevel(2, cmd);
    for (const a of r.agents) {
      expect(a.trigger).toEqual({ command: cmd, via: 'shell' });
      expect(a.input).toBe('none (stdin ignored)');
      expect(a.exitCode).toBe(4);
    }
  });
});
