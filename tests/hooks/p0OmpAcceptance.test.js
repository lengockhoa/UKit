import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { runBeforeAgentStart, runToolCall, runToolResult, runSessionStop } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const exec = promisify(execFile);
const forensic = fs.readFileSync(new URL('../fixtures/p0/omp-stall-investigation-prompt.txt', import.meta.url), 'utf8');

describe('P0 real OMP adapter isolated acceptance', () => {
  it('routes historical forensic intent, transports pre/post receipts and bounds implementation Stop recovery', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-p0-omp-'));
    const old = process.env.CLAUDE_PROJECT_DIR;
    process.env.CLAUDE_PROJECT_DIR = root;
    try {
      fs.cpSync(path.resolve('template_project/.claude'), path.join(root, '.claude'), { recursive: true });
      fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
      fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ decisionPlane: { enabled: false, stage: 'off' }, tokenPipeline: { enabled: false } }));
      const messages = [];
      const pi = {
        exec: async (cmd, args, options) => {
          try { const r = await exec(cmd, args, { ...options, timeout: 20000, maxBuffer: 8 * 1024 * 1024 }); return { code: 0, ...r }; }
          catch (e) { return { code: e.code || 1, stdout: e.stdout || '', stderr: e.stderr || String(e) }; }
        },
        sendMessage: (...args) => messages.push(args), logger: { warn: () => {} },
      };
      const sid = 'p0-omp-acceptance';
      const context = { cwd: root, sessionManager: { getSessionId: () => sid } };
      const route = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
      await runBeforeAgentStart(pi, { prompt: 'Implement retry logic in src/a.js and add tests', session_id: sid }, { projectRoot: root, context });
      const firstId = route().taskInstanceId;
      expect((await runSessionStop(pi, { session_id: sid }, { projectRoot: root, context, dedupeWindowMs: 0 }))?.continue).toBe(true);
      await runBeforeAgentStart(pi, { prompt: forensic, session_id: sid }, { projectRoot: root, context });
      expect(route().taskInstanceId).not.toBe(firstId);
      expect(route().routeSummary.executionContract.taskKind).toBe('READ_ONLY');
      const input = { path: path.join(root, 'incident.log') };
      fs.writeFileSync(input.path, 'fixture: investigation has insufficient live-freeze evidence\n');
      expect((await runToolCall(pi, { toolName: 'read', input, toolCallId: 'read-log' }, { projectRoot: root, context })).block).toBe(false);
      await runToolResult(pi, { toolName: 'read', input, toolCallId: 'read-log', content: [{ type: 'text', text: 'fixture log' }] }, { projectRoot: root, context });
      const scratch = path.join(os.tmpdir(), `p0-scratch-${path.basename(root)}.mjs`);
      await runToolResult(pi, { toolName: 'write', input: { path: scratch, content: '// scratch' }, toolCallId: 'scratch', content: [{ type: 'text', text: 'ok' }] }, { projectRoot: root, context });
      const ledger = await readExecutionLedger(root, { session_id: sid });
      expect(ledger.sourceSucceeded).toBe(true);
      expect(ledger.writeSucceeded).not.toBe(true);
      // Report outcome is intentionally INSUFFICIENT_EVIDENCE, not an implementation claim.
      expect(await runSessionStop(pi, { session_id: sid }, { projectRoot: root, context, dedupeWindowMs: 0 })).toBeUndefined();
      await runBeforeAgentStart(pi, { prompt: 'Investigate logs and write a report to docs/report.md', session_id: sid }, { projectRoot: root, context });
      fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
      fs.writeFileSync(path.join(root, 'docs/report.md'), 'INSUFFICIENT_EVIDENCE\n');
      await runToolResult(pi, { toolName: 'write', input: { path: path.join(root, 'docs/report.md'), content: 'INSUFFICIENT_EVIDENCE\n' }, toolCallId: 'report', content: [{ type: 'text', text: 'ok' }] }, { projectRoot: root, context });
      // Host process cwd is the UKit repo, not the isolated project: Stop must use projectRoot.
      expect(await runSessionStop(pi, { session_id: sid }, { projectRoot: root, context, dedupeWindowMs: 0 })).toBeUndefined();
      await runBeforeAgentStart(pi, { prompt: 'Implement source code and git push. Run yarn release:verify. If verification PASS release and publish. If verification FAIL do not publish.', session_id: sid }, { projectRoot: root, context });
      expect(route().routeSummary.executionContract.releasePolicy?.preflight).toBe('yarn release:verify');
      await runToolResult(pi, { toolName: 'write', input: { path: path.join(root, 'src/a.js'), content: '// changed' }, toolCallId: 'conditional-write', content: [{ type: 'text', text: 'ok' }] }, { projectRoot: root, context });
      await runToolResult(pi, { toolName: 'bash', input: { command: 'yarn release:verify' }, toolCallId: 'failed-preflight', isError: true, details: { exitCode: 1 }, content: [{ type: 'text', text: 'preflight failed' }] }, { projectRoot: root, context });
      const noGoLedger = await readExecutionLedger(root, { session_id: sid });
      expect(noGoLedger.releasePreflight?.failed).toBe(true);
      expect(await runSessionStop(pi, { session_id: sid }, { projectRoot: root, context, dedupeWindowMs: 0 })).toBeUndefined();
      expect(JSON.stringify(messages)).toContain('RELEASE_NO_GO');
      await runBeforeAgentStart(pi, { prompt: 'Implement retry logic in src/b.js and add tests', session_id: sid }, { projectRoot: root, context });
      expect(route().routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
      let released = false;
      for (let n = 0; n < 8; n++) {
        const stop = await runSessionStop(pi, { session_id: sid }, { projectRoot: root, context, dedupeWindowMs: 0 });
        if (!stop) { released = true; break; }
        expect(stop.additionalContext).toMatch(/write-evidence|unfinished/);
      }
      expect(released).toBe(true);
      expect(messages.length).toBeGreaterThan(0);
    } finally {
      if (old === undefined) delete process.env.CLAUDE_PROJECT_DIR; else process.env.CLAUDE_PROJECT_DIR = old;
      fs.rmSync(root, { recursive: true, force: true });
    }
  }, 120000);
});
