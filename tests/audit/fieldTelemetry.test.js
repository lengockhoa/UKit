// Field telemetry T0 (docs/plans/2026-11-20-field-telemetry-fix-program.md):
// normalizer, redaction and transcript parsing on an inline fixture.

import { describe, it, expect } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeMessage,
  beforeSince,
  parseArgs,
  redact,
  percentile,
  newAccumulator,
  parseTranscriptLine,
  parseTranscriptFile,
  aggregate,
  listTranscripts,
} from '../../scripts/audit/field-telemetry.mjs';
import { extractBashCommands, classifyResults, HOOKS } from '../../scripts/audit/field-replay.mjs';

describe('normalizeMessage', () => {
  it('collapses paths, ids and numbers', () => {
    expect(normalizeMessage('edit /Volumes/X/a/b.js failed id 3f9a2c1d4e after 120ms')).toBe('edit <p> failed id # after N');
    expect(normalizeMessage('task 9f1c2b3a-1234-4abc-8def-0123456789ab blocked 3 times')).toBe('task # blocked N times');
    expect(normalizeMessage('see docs/x.md and src/a/b/c')).toBe('see <p> and <p>');
  });
  it('keeps short slash labels readable', () => {
    expect(normalizeMessage('grep reads dotenv/secret env file')).toBe('grep reads dotenv/secret env file');
    expect(normalizeMessage('environment/history (may contain tokens)')).toBe('environment/history (may contain tokens)');
  });
  it('truncates to 140 chars and squeezes whitespace', () => {
    const out = normalizeMessage(`a  \n b ${'x'.repeat(300)}`);
    expect(out.length).toBe(140);
    expect(out.startsWith('a b ')).toBe(true);
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('redact', () => {
  it('masks assignment values and bearer tokens but keeps paths', () => {
    const out = redact('cd /Volumes/KHOA_EXTENAL/DOCKER_CREATE/BAGuide-wt/rel-1.2.88 && API_KEY=abc123 curl -H "Authorization: Bearer abcdefghijkl"');
    expect(out).toContain('/Volumes/KHOA_EXTENAL/DOCKER_CREATE/BAGuide-wt/rel-1.2.88');
    expect(out).toContain('API_KEY=<redacted>');
    expect(out).toContain('Bearer <redacted>');
    expect(out).not.toContain('abc123');
  });
});

describe('percentile', () => {
  it('uses nearest-rank', () => {
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 50)).toBe(null);
  });
});

// Shapes copied from real Claude Code 2.1.x transcript lines (values shortened).
const FIXTURE = [
  { type: 'assistant', timestamp: '2026-11-20T10:00:00.000Z', message: { content: [{ type: 'tool_use', id: 'toolu_A1', name: 'Bash', input: { command: 'ls scripts | grep -E "release|history"' } }] } },
  { type: 'attachment', timestamp: '2026-11-20T10:00:01.000Z', attachment: { type: 'hook_system_message', content: 'UKit blocked this call: 1 potential secret(s) detected (bare `history` dumps environment/history).', hookName: 'PreToolUse:Bash', toolUseID: 'toolu_A1', hookEvent: 'PreToolUse' } },
  {
    type: 'user',
    timestamp: '2026-11-20T10:00:01.100Z',
    permissionDecision: { decision: 'reject', source: 'hook', reasonType: 'hook', reasonCode: 'hook:PreToolUse' },
    message: { content: [{ type: 'tool_result', is_error: true, tool_use_id: 'toolu_A1', content: 'PreToolUse:Bash hook error: [node x]: BLOCKED (sensitive data): 1 potential secret(s) detected.\n  - bare `history` dumps environment/history in bash command: (value withheld)\nDetection is format-true only' }] },
  },
  { type: 'attachment', timestamp: '2026-11-19T08:00:00.000Z', attachment: { type: 'hook_blocking_error', hookName: 'Stop', hookEvent: 'Stop', toolUseID: '0677ac76-c36a-494f-aaef-88a57b2b5b8e', blockingError: { blockingError: 'UKit completion gate: missing verification-evidence. [task=task-0123abcd99 n=4]', command: 'node x' } } },
  { type: 'attachment', timestamp: '2026-11-20T08:00:00.000Z', attachment: { type: 'hook_blocking_error', hookName: 'Stop', hookEvent: 'Stop', blockingError: { blockingError: 'UKit completion gate: missing verification-evidence. [task=task-feedbeef77 n=9]' } } },
  { type: 'system', subtype: 'stop_hook_summary', timestamp: '2026-11-20T08:00:00.500Z', hookInfos: [{ command: 'a', durationMs: 20 }, { command: 'b', durationMs: 480 }], hookErrors: [] },
  { type: 'attachment', timestamp: '2026-11-20T08:00:00.600Z', attachment: { type: 'hook_success', hookName: 'PreToolUse:Bash', hookEvent: 'PreToolUse', durationMs: 33 } },
  { type: 'attachment', timestamp: '2026-11-01T08:00:00.000Z', attachment: { type: 'hook_system_message', content: 'old message before since', hookName: 'Stop', hookEvent: 'Stop' } },
];

describe('transcript parsing', () => {
  it('collects hook messages, resolves the preceding Bash command, honours --since', () => {
    const acc = newAccumulator();
    for (const row of FIXTURE) parseTranscriptLine(JSON.stringify(row), acc, { since: '2026-11-14' });
    parseTranscriptLine('not json {', acc, {});

    const kinds = acc.events.map((e) => e.kind).sort();
    expect(kinds).toEqual(['hook_blocking_error', 'hook_blocking_error', 'hook_system_message', 'tool_denial']);
    expect(acc.events.every((e) => e.cls !== 'old message before since')).toBe(true);
    const denial = acc.events.find((e) => e.kind === 'tool_denial');
    expect(denial).toMatchObject({ hookEvent: 'PreToolUse', command: 'ls scripts | grep -E "release|history"' });
    expect(denial.cls).toBe('bare `history` dumps environment/history in bash command: (value withheld)');
    expect(acc.stopDurations).toEqual([500]);
    expect(acc.stopHookDurations).toEqual([20, 480]);
    expect(acc.hookLatency['PreToolUse:Bash']).toEqual([33]);

    const rep = aggregate(acc);
    const stop = rep.classes.find((c) => c.hookEvent === 'Stop');
    expect(stop.count).toBe(2); // two task ids normalize into one class
    expect(stop.cls).toBe('UKit completion gate: missing verification-evidence. [task=task-# n=N]');
    expect(stop.perDay).toEqual({ '2026-11-19': 1, '2026-11-20': 1 });
    const pre = rep.classes.find((c) => c.kind === 'tool_denial');
    expect(pre.commands).toEqual([{ command: 'ls scripts | grep -E "release|history"', count: 1 }]);
    expect(rep.stop.perStop).toMatchObject({ n: 1, p50: 500, max: 500 });
  });

  it('streams files from matching project dirs (incl. nested subagents)', async () => {
    const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'ft-test-'));
    try {
      const proj = path.join(root, '-Volumes-KHOA-EXTENAL-demo', 'sess', 'subagents');
      await fsp.mkdir(proj, { recursive: true });
      await fsp.mkdir(path.join(root, 'other-project'));
      await fsp.writeFile(path.join(proj, 'agent.jsonl'), `${FIXTURE.map((r) => JSON.stringify(r)).join('\n')}\n`);
      await fsp.writeFile(path.join(root, 'other-project', 'x.jsonl'), `${JSON.stringify(FIXTURE[1])}\n`);
      const files = await listTranscripts({ projectsDir: root, match: ['KHOA-EXTENAL'], since: null });
      expect(files).toHaveLength(1);
      const acc = newAccumulator();
      await parseTranscriptFile(files[0], acc, { since: '2026-11-14' });
      expect(acc.events).toHaveLength(4);
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });
});

describe('field-replay helpers', () => {
  it('extracts and dedupes Bash commands', () => {
    const out = new Map();
    const line = JSON.stringify(FIXTURE[0]);
    extractBashCommands(line, out, { since: '2026-11-14' });
    extractBashCommands(line, out, { since: '2026-11-14' });
    extractBashCommands(line, out, { since: '2026-11-21' });
    expect([...out.entries()]).toEqual([['ls scripts | grep -E "release|history"', 2]]);
  });

  it('classifies blocked verdicts by stderr label', () => {
    const rep = classifyResults(
      [
        { command: 'env | grep X', verdict: { code: 2, stderr: 'BLOCKED\n  - bare `env` dumps environment/history in bash command: (value withheld)\n' } },
        { command: 'ls', verdict: { code: 0, stderr: '' } },
      ],
      HOOKS.sensitive,
    );
    expect(rep.blocked).toBe(1);
    expect(rep.classes).toEqual([{ cls: 'bare `env` dumps environment/history in bash command', count: 1, samples: ['env | grep X'] }]);
  });

describe('R5-6/R5-7', () => {
  it('--sample-chars controls sample length (redacted)', () => {
    const cmd = `echo ${'x'.repeat(500)} API_KEY=abc123`;
    const res = [{ command: cmd, verdict: { code: 2, stderr: 'BLOCKED\n  - label: (v)\n' } }];
    expect(classifyResults(res, HOOKS.sensitive).classes[0].samples[0].length).toBeLessThanOrEqual(200);
    const long = classifyResults(res, HOOKS.sensitive, { sampleChars: 700 }).classes[0].samples[0];
    expect(long.length).toBeGreaterThan(200);
    expect(long).not.toContain('abc123');
  });

  it('--json output survives a pipe fully (no process.exit truncation)', async () => {
    const { spawnSync } = await import('node:child_process');
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ft-pipe-'));
    const proj = path.join(dir, 'KHOA-EXTENAL-p');
    await fsp.mkdir(proj, { recursive: true });
    const lines = [];
    for (let i = 0; i < 3000; i += 1) lines.push(JSON.stringify({ type: 'assistant', timestamp: '2026-11-21T00:00:00Z', message: { content: [{ type: 'tool_use', id: `t${i}`, name: 'Bash', input: { command: `echo ${i}` } }] } }));
    await fsp.writeFile(path.join(proj, 's.jsonl'), lines.join('\n'));
    const r = spawnSync(process.execPath, ['-e', `
      const {spawn}=require('node:child_process');
      const c=spawn(process.execPath,[${JSON.stringify(path.resolve('scripts/audit/field-telemetry.mjs'))},'--projects-dir',${JSON.stringify(dir)},'--json'],{stdio:['ignore','pipe','inherit']});
      let d='';c.stdout.on('data',x=>{d+=x});c.on('close',()=>{JSON.parse(d);process.stdout.write('OK '+d.length)});`], { encoding: 'utf8' });
    await fsp.rm(dir, { recursive: true, force: true });
    expect(r.stdout).toMatch(/^OK \d+/);
  });
});
});

describe('round 6 telemetry fixes', () => {
  it('R6-3: host job / agent ids collapse into one class', () => {
    const a = normalizeMessage('UKit execution-ledger: background verification b0efx3x02 is pending.');
    const b = normalizeMessage('UKit execution-ledger: background verification b9t9a0mz3 is pending.');
    expect(a).toBe(b);
    expect(a).toContain('verification #');
    expect(normalizeMessage('Read tasks/b9t9a0mz3.output')).not.toContain('b9t9a0mz3');
    expect(normalizeMessage('ran sha256sum on file')).toBe('ran sha256sum on file');
  });
  it('R6-5: --since accepts an ISO datetime with hour precision', () => {
    expect(parseArgs(['--since', '2026-11-21T06:00']).since).toBe('2026-11-21T06:00');
    expect(parseArgs(['--since', '2026-11-21']).since).toBe('2026-11-21');
    expect(() => parseArgs(['--since', 'yesterday'])).toThrow(/--since/);
    expect(beforeSince('2026-11-21T05:59:00Z', '2026-11-21T06:00')).toBe(true);
    expect(beforeSince('2026-11-21T06:01:00Z', '2026-11-21T06:00')).toBe(false);
    expect(beforeSince('2026-11-20T23:00:00Z', '2026-11-21')).toBe(true);
    expect(beforeSince(undefined, '2026-11-21')).toBe(false);
  });
});
