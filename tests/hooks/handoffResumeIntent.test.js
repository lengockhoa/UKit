import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// SessionStart resume hook × durable handoff intent.
//
// `/ukit:handoff-create` is planning-only: after compaction (or a resume), a
// session whose latest request is planning must NOT be ordered to implement a
// stale `docs/AI_HANDOFF/RUN.md`, even if it ran `/ukit:handoff-fullstack`
// earlier. A session actively driving (or explicitly resuming) a fullstack run
// must still be resumed — and an undetermined intent (no transcript path,
// unreadable transcript) keeps the existing conservative resume, so a real run
// is never stranded by a lost read.

const PROJECT_ROOT = path.resolve(process.cwd());
const TEMPLATE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');

let sandbox;
let hookPath;
const runId = `handoff-${'a'.repeat(64)}`;

beforeEach(async () => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-resume-intent-'));
  fs.mkdirSync(path.join(sandbox, '.claude', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'docs', 'AI_HANDOFF'), { recursive: true });
  hookPath = path.join(sandbox, '.claude', 'hooks', 'handoff-resume.sh');
  fs.copyFileSync(TEMPLATE_HOOK, hookPath);
  // The hook imports the shared classifier and (for the ordinary lane) the ledger.
  for (const name of ['handoff-intent.mjs', 'handoff-provenance.mjs', 'execution-ledger.mjs', 'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs', 'async-lock.mjs']) {
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(sandbox, '.claude', 'ukit', 'runtime', name));
  }
  const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
  await bindHandoffRun({ projectRoot: sandbox, sessionId: 's1', taskInstanceId: 'task-s1', routeGeneration: 'task-s1', runId });
  const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
  fs.mkdirSync(routeDir, { recursive: true });
  fs.writeFileSync(path.join(routeDir, 's1.json'), JSON.stringify({ sessionId: 's1', taskInstanceId: 'task-s1', routeGeneration: 'task-s1', handoffRunId: runId }));
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

function writeLiveRun(phase = 'I3') {
  fs.writeFileSync(
    path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'),
    `RunId: ${runId}\nCommand: handoff-fullstack\nGoal: ship it\nBase: main\nPhase: ${phase}\nCursor: wave 1 done\nNext: wave 2 batch 1\n`,
    'utf8',
  );
}

function writeTranscript(lines) {
  const file = path.join(sandbox, 'transcript.jsonl');
  fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');
  return file;
}

function runHook(payload, { timeoutMs = 20_000 } = {}) {
  const result = spawnSync('bash', [hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

const createTurn = { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>' } };
const fullstackTurn = { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-fullstack</command-name>' } };
const resumeInjection = {
  type: 'attachment',
  attachment: { type: 'hook_success', hookEvent: 'SessionStart', content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.' },
};
// Native omp shapes — no `<command-name>` tag: the command body is the user turn,
// and the resume injection is a host-injected `custom_message`.
const ompUser = (text) => ({ type: 'message', message: { role: 'user', content: [{ type: 'text', text }] } });
const ompFullstackTurn = ompUser('# /ukit:handoff-fullstack — Full Pipeline: Plan → Implement → Review\n\n**Role: ORCHESTRATOR**');
const ompCreateTurn = ompUser('# /ukit:handoff-create — Phase 1 + 2: Plan\n\n**Role: PLANNER**');
const ompResumeInjection = {
  type: 'custom_message',
  customType: 'ukit-hook-context',
  content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.',
};

describe('handoff-resume × handoff intent (create only plans)', () => {
  it('regression: create AFTER fullstack — compaction must NOT force the run', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([fullstackTurn, createTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toMatch(/planning/i);
  });

  it('create-only session after compaction emits the planning note, not a resume order', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([createTurn]);

    const res = runHook({ source: 'resume', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
  });

  it('an actively driving fullstack session is still resumed', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([fullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toContain('wave 2 batch 1');
  });

  it('carries every TaskScope mapping unchanged across compaction', () => {
    writeLiveRun();
    const mappings = ['TaskScope: TASK-001 = queue:alpha', 'TaskScope: TASK-001-R1 = repair:TASK-001'];
    fs.appendFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), `${mappings.join('\n')}\n`);
    const transcriptPath = writeTranscript([fullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    for (const mapping of mappings) expect(res.stdout).toContain(mapping);
  });

  it('a large TaskScope map stays bounded: CurrentTask cycle scope shown, remainder points at RUN.md, disk bytes untouched', () => {
    // 1000+ preserved mapping lines across cycles: stale unqualified lines from earlier
    // cycles, cycle-01 qualified history, and the CURRENT cycle-02 mappings (including
    // the CurrentTask and its repair ancestor). The resume injection must stay bounded,
    // show the current-cycle scope for the CurrentTask, and never rewrite the disk.
    const runPath = path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md');
    fs.writeFileSync(
      runPath,
      [
        `RunId: ${runId}`,
        'Command: handoff-fullstack',
        'Goal: ship it',
        'Base: main',
        'Phase: I3',
        'Cursor: wave 1 done',
        'Next: wave 2 batch 1',
        'Cycle: 02',
        'CurrentTask: TASK-007-R1',
        'ScopeQueue: beta',
      ].join('\n') + '\n',
      'utf8',
    );
    const stale = Array.from({ length: 600 }, (_, i) => `TaskScope: TASK-${String(100 + i).padStart(3, '0')} = queue:q${i}`);
    const history = Array.from({ length: 600 }, (_, i) => `TaskScope: cycle-01/TASK-${String(100 + i).padStart(3, '0')} = queue:q${i}`);
    const current = [
      'TaskScope: TASK-007 = queue:stale-old-cycle',
      'TaskScope: cycle-02/TASK-007 = queue:beta',
      'TaskScope: cycle-02/TASK-007-R1 = repair:TASK-007',
      'TaskScope: cycle-02/TASK-008 = queue:beta',
    ];
    const mappings = [...stale, ...history, ...current];
    fs.appendFileSync(runPath, `${mappings.join('\n')}\n`, 'utf8');
    const before = fs.readFileSync(runPath);
    const transcriptPath = writeTranscript([fullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    // The CurrentTask's CURRENT-cycle mapping and its repair chain are shown…
    expect(res.stdout).toContain('TaskScope: cycle-02/TASK-007 = queue:beta');
    expect(res.stdout).toContain('TaskScope: cycle-02/TASK-007-R1 = repair:TASK-007');
    // …the stale same-id line and unrelated history are withheld…
    expect(res.stdout).not.toContain('TaskScope: TASK-007 = queue:stale-old-cycle');
    expect(res.stdout).not.toContain('cycle-01/TASK-100');
    // …the injection stays bounded (no thousands-of-lines mapping dump)…
    const shown = res.stdout.split('\n').filter((l) => l.trim().startsWith('TaskScope:'));
    expect(shown.length).toBeLessThanOrEqual(30);
    // …and the remainder is retrievable from RUN.md on disk, which is byte-identical.
    expect(res.stdout).toMatch(/docs\/AI_HANDOFF\/RUN\.md/);
    expect(res.stdout).toMatch(/more TaskScope/);
    expect(fs.readFileSync(runPath).equals(before)).toBe(true);
  });

  it('a repair ancestor after an explicit qualified hop shows the inherited cycle, never the run-cycle same-id line', () => {
    // cycle-03 CurrentTask TASK-002 → repair:cycle-01/TASK-001 → its bare parent
    // TASK-003 must resolve in the INHERITED cycle-01 (queue:alpha), not in the run
    // cycle-03 (queue:beta) — showing cycle-03/TASK-003 here would misstate the chain.
    const runPath = path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md');
    const chain = [
      'TaskScope: cycle-03/TASK-002 = repair:cycle-01/TASK-001',
      'TaskScope: cycle-01/TASK-001 = repair:TASK-003',
      'TaskScope: cycle-01/TASK-003 = queue:alpha',
      'TaskScope: cycle-03/TASK-003 = queue:beta',
    ];
    const filler = Array.from({ length: 15 }, (_, i) => `TaskScope: cycle-00/TASK-${100 + i} = queue:old`);
    fs.writeFileSync(
      runPath,
      [
        `RunId: ${runId}`,
        'Command: handoff-fullstack',
        'Goal: frozen scope probe',
        'Base: main',
        'Phase: I3',
        'Cursor: repair in flight',
        'Next: repair TASK-002',
        'Cycle: 03',
        'CurrentTask: TASK-002',
        'ScopeQueue: alpha',
        ...chain,
        ...filler,
      ].join('\n') + '\n',
      'utf8',
    );
    const before = fs.readFileSync(runPath);
    const transcriptPath = writeTranscript([fullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toContain('TaskScope: cycle-03/TASK-002 = repair:cycle-01/TASK-001');
    expect(res.stdout).toContain('TaskScope: cycle-01/TASK-001 = repair:TASK-003');
    expect(res.stdout).toContain('TaskScope: cycle-01/TASK-003 = queue:alpha');
    expect(res.stdout).not.toContain('TaskScope: cycle-03/TASK-003 = queue:beta');
    expect(res.stdout).not.toContain('cycle-00/TASK-100');
    const shown = res.stdout.split('\n').filter((l) => l.trim().startsWith('TaskScope:'));
    expect(shown.length).toBeLessThanOrEqual(30);
    expect(res.stdout).toMatch(/more TaskScope/);
    expect(fs.readFileSync(runPath).equals(before)).toBe(true);
  });

  it('the bounded map still shows a small frozen scope verbatim, including a repair ancestor chain', () => {
    const runPath = path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md');
    fs.writeFileSync(
      runPath,
      [
        `RunId: ${runId}`,
        'Command: handoff-fullstack',
        'Goal: ship it',
        'Base: main',
        'Phase: I3',
        'Cursor: wave 1 done',
        'Next: wave 2 batch 1',
        'Cycle: 02',
        'CurrentTask: TASK-007-R1',
      ].join('\n') + '\n',
      'utf8',
    );
    const mappings = [
      'TaskScope: TASK-006 = queue:alpha',
      'TaskScope: cycle-02/TASK-007 = queue:beta',
      'TaskScope: cycle-02/TASK-007-R1 = repair:TASK-007',
    ];
    fs.appendFileSync(runPath, `${mappings.join('\n')}\n`, 'utf8');
    const transcriptPath = writeTranscript([fullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    for (const mapping of mappings) expect(res.stdout).toContain(mapping);
  });

  it('a session that received the resume injection is still resumed', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([resumeInjection]);

    const res = runHook({ source: 'resume', session_id: 's1', transcript_path: transcriptPath });

    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
  });

  it('create then fullstack again reacquires ownership and resumes', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([createTurn, fullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
  });

  it('undetermined intent (no transcript path) keeps the conservative resume', () => {
    writeLiveRun();

    const res = runHook({ source: 'compact', session_id: 's1' });

    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
  });

  it('startup still only notes the run and never orders a resume', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([fullstackTurn]);

    const res = runHook({ source: 'startup', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toMatch(/unfinished handoff-fullstack run/);
  });

  it('keeps the template and installed hook mirrors identical', () => {
    const live = path.join(PROJECT_ROOT, '.claude', 'hooks', 'handoff-resume.sh');
    if (!fs.existsSync(live)) return; // absent on fresh clones/worktrees
    expect(fs.readFileSync(live, 'utf8')).toBe(fs.readFileSync(TEMPLATE_HOOK, 'utf8'));
  });

  // Native omp: the hook must classify the SAME shapes the Stop gate does, or an
  // omp session mid-run is resumed/not-resumed inconsistently with its own gate.
  it('native omp: an active fullstack session is resumed after compaction', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([ompFullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toContain('wave 2 batch 1');
  });

  it('native omp: create after fullstack does NOT force the run', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([ompFullstackTurn, ompCreateTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toMatch(/planning/i);
  });

  it('native omp: the host hook-context injection still resumes', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([ompResumeInjection]);

    const res = runHook({ source: 'resume', session_id: 's1', transcript_path: transcriptPath });

    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
  });
});
