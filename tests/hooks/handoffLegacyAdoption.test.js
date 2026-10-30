import { describe, expect, it } from 'vitest';
import { mkdtemp, rm, mkdir, cp, readFile, writeFile, readdir, chmod } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  adoptLegacyHandoffRun, bindHandoffRun, legacyHandoffRunId, describeLegacyHandoffCursor,
  resolveCursorApplicability, authorityPath, provenancePath,
} from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';

// Legacy = a live cursor written before ownership authority existed (no RunId line).
const LEGACY = 'Command: handoff-fullstack\nGoal: finish queue\nPhase: I3\nNext: continue TASK-1\nExitPredicate: tasks done when it looks done\n';

async function sandbox(cursor = LEGACY) {
  const projectRoot = await mkdtemp(path.join(tmpdir(), 'ukit-legacy-adopt-'));
  await cp(path.resolve('template_project/.claude'), path.join(projectRoot, '.claude'), { recursive: true });
  const dir = path.join(projectRoot, 'docs/AI_HANDOFF');
  await mkdir(dir, { recursive: true });
  const cursorPath = path.join(dir, 'RUN.md');
  await writeFile(cursorPath, cursor);
  const hook = path.join(projectRoot, '.claude/hooks/skill-router.sh');
  const expansion = (session_id, args) => ({ hook_event_name: 'UserPromptExpansion', session_id, expansion_type: 'slash_command', command_name: 'ukit:handoff-fullstack', ...(args ? { command_args: args } : {}) });
  const run = (input) => spawnSync('bash', [hook], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, input: JSON.stringify(input), encoding: 'utf8' });
  const runAsync = (input) => new Promise((resolve) => {
    const child = spawn('bash', [hook], { cwd: projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stderr += d; });
    child.on('close', status => resolve({ status, stdout, stderr }));
    child.stdin.end(JSON.stringify(input));
  });
  return { projectRoot, cursorPath, expansion, run, runAsync, id: legacyHandoffRunId(Buffer.from(cursor)) };
}
const cleanup = (projectRoot) => rm(projectRoot, { recursive: true, force: true });
const stamped = (id) => LEGACY.replace(/^(Command:[^\n]*\n)/, `$1RunId: ${id}\n`);

describe('explicit legacy handoff-run adoption', () => {
  it('offers adoption on a bare invocation but never adopts, and leaves every byte untouched', async () => {
    const s = await sandbox();
    try {
      const result = s.run(s.expansion('fresh'));
      expect(result.status, result.stderr).toBe(0);
      const out = JSON.parse(result.stdout);
      expect(out.decision).toBe('block');
      expect(out.reason).toContain(`--adopt-legacy-run=${s.id}`);
      expect(await readFile(s.cursorPath, 'utf8')).toBe(LEGACY);
      await expect(readFile(provenancePath(s.projectRoot, s.id))).rejects.toMatchObject({ code: 'ENOENT' });
      // An ordinary prompt (the session-start / routing path) must not adopt either.
      expect(s.run({ session_id: 'fresh', prompt: 'continue the handoff' }).status).toBe(0);
      expect(await readFile(s.cursorPath, 'utf8')).toBe(LEGACY);
      await expect(readFile(provenancePath(s.projectRoot, s.id))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await cleanup(s.projectRoot); }
  });

  it('adopts through the production expansion hook: same authority, RunId stamped, content preserved, not done', async () => {
    const s = await sandbox();
    try {
      const result = s.run(s.expansion('owner', `--adopt-legacy-run=${s.id}`));
      expect(result.status, result.stderr).toBe(0);
      const out = JSON.parse(result.stdout);
      expect(out.decision).toBeUndefined();
      expect(out.hookSpecificOutput.additionalContext).toContain(s.id);
      // Only a RunId line is added; phase, next and the (unrepaired) predicate are byte-identical.
      expect(await readFile(s.cursorPath, 'utf8')).toBe(stamped(s.id));
      expect(await readFile(s.cursorPath, 'utf8')).toMatch(/^Phase: I3$/m);
      const owned = await resolveCursorApplicability({ projectRoot: s.projectRoot, sessionId: 'owner' });
      expect(owned.status).toBe('OWNED');
      expect(owned.generation).toBe(0);
      // The same authority record a normal bind creates: binding + authority files, no second store.
      const files = await readdir(path.dirname(provenancePath(s.projectRoot, s.id)));
      expect(files.sort()).toEqual([path.basename(provenancePath(s.projectRoot, s.id)), path.basename(authorityPath(s.projectRoot, s.id))].sort());
      // An unrelated session is NOT_OWNED, and cannot adopt or resume it.
      expect((await resolveCursorApplicability({ projectRoot: s.projectRoot, sessionId: 'other' })).status).not.toBe('OWNED');
      const again = s.run(s.expansion('other', `--adopt-legacy-run=${s.id}`));
      expect(JSON.parse(again.stdout).decision).toBe('block');
      expect(await readFile(s.cursorPath, 'utf8')).toBe(stamped(s.id));
      expect((await resolveCursorApplicability({ projectRoot: s.projectRoot, sessionId: 'owner' })).status).toBe('OWNED');
    } finally { await cleanup(s.projectRoot); }
  });

  it('refuses a stale snapshot: the cursor changed after the owner identified the run', async () => {
    const s = await sandbox();
    try {
      await writeFile(s.cursorPath, `${LEGACY}Cursor: moved on\n`);
      const out = JSON.parse(s.run(s.expansion('owner', `--adopt-legacy-run=${s.id}`)).stdout);
      expect(out.decision).toBe('block');
      expect(out.reason).toContain('changed since the run was identified');
      expect(await readFile(s.cursorPath, 'utf8')).toBe(`${LEGACY}Cursor: moved on\n`);
      await expect(readFile(provenancePath(s.projectRoot, s.id))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await cleanup(s.projectRoot); }
  });

  it.each([
    ['a completed run', LEGACY.replace('Phase: I3', 'Phase: done')],
    ['a cursor that already has a RunId', `${LEGACY}RunId: handoff-${'e'.repeat(64)}\n`],
  ])('refuses %s', async (_label, cursor) => {
    const s = await sandbox(cursor);
    try {
      const out = JSON.parse(s.run(s.expansion('owner', `--adopt-legacy-run=${s.id}`)).stdout);
      expect(out.decision).toBe('block');
      expect(await readFile(s.cursorPath, 'utf8')).toBe(cursor);
      await expect(readFile(provenancePath(s.projectRoot, s.id))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await cleanup(s.projectRoot); }
  });

  it('refuses a run whose identity state is corrupt or already owned, without modifying either', async () => {
    for (const mode of ['owned', 'corrupt-authority', 'authority-without-binding']) {
      const s = await sandbox();
      try {
        const owner = { projectRoot: s.projectRoot, sessionId: 'first', taskInstanceId: 't1', routeGeneration: 't1', runId: s.id };
        if (mode === 'owned') await bindHandoffRun(owner);
        if (mode === 'corrupt-authority') { await bindHandoffRun(owner); await writeFile(authorityPath(s.projectRoot, s.id), '{broken'); }
        if (mode === 'authority-without-binding') { await mkdir(path.dirname(authorityPath(s.projectRoot, s.id)), { recursive: true }); await writeFile(authorityPath(s.projectRoot, s.id), '{}'); }
        const before = await Promise.all([authorityPath, provenancePath].map(f => readFile(f(s.projectRoot, s.id), 'utf8').catch(() => null)));
        const out = JSON.parse(s.run(s.expansion('second', `--adopt-legacy-run=${s.id}`)).stdout);
        expect(out.decision, mode).toBe('block');
        expect(await readFile(s.cursorPath, 'utf8'), mode).toBe(LEGACY);
        expect(await Promise.all([authorityPath, provenancePath].map(f => readFile(f(s.projectRoot, s.id), 'utf8').catch(() => null))), mode).toEqual(before);
      } finally { await cleanup(s.projectRoot); }
    }
  });

  it('recovers a crash between the authority commit and the cursor stamp: only the same session may finish it', async () => {
    const s = await sandbox();
    try {
      // The crash window: authority committed (bindHandoffRun is the sole commit point), cursor still legacy.
      await bindHandoffRun({ projectRoot: s.projectRoot, sessionId: 'owner', taskInstanceId: 'crashed-task', routeGeneration: 'crashed-task', runId: s.id });
      expect(await readFile(s.cursorPath, 'utf8')).toBe(LEGACY);
      // An unrelated session cannot take over the half-adopted run.
      const intruder = JSON.parse(s.run(s.expansion('intruder', `--adopt-legacy-run=${s.id}`)).stdout);
      expect(intruder.decision).toBe('block');
      expect(intruder.reason).toContain('another owner');
      expect(await readFile(s.cursorPath, 'utf8')).toBe(LEGACY);
      // The recorded session re-invokes: the run is claimed for the new task and the stamp completes.
      const retry = s.run(s.expansion('owner', `--adopt-legacy-run=${s.id}`));
      expect(JSON.parse(retry.stdout).decision, retry.stdout).toBeUndefined();
      expect(await readFile(s.cursorPath, 'utf8')).toBe(stamped(s.id));
      const owned = await resolveCursorApplicability({ projectRoot: s.projectRoot, sessionId: 'owner' });
      expect(owned.status).toBe('OWNED');
      expect(owned.generation).toBe(1);
    } finally { await cleanup(s.projectRoot); }
  });

  it('re-invocation after a completed adoption is refused and changes nothing', async () => {
    const s = await sandbox();
    try {
      expect(JSON.parse(s.run(s.expansion('owner', `--adopt-legacy-run=${s.id}`)).stdout).decision).toBeUndefined();
      const after = await readFile(s.cursorPath, 'utf8');
      const again = JSON.parse(s.run(s.expansion('owner', `--adopt-legacy-run=${s.id}`)).stdout);
      expect(again.decision).toBe('block');
      expect(await readFile(s.cursorPath, 'utf8')).toBe(after);
      expect((await resolveCursorApplicability({ projectRoot: s.projectRoot, sessionId: 'owner' })).generation).toBe(0);
    } finally { await cleanup(s.projectRoot); }
  });

  it('serializes concurrent adoption by two production hook processes: exactly one winner', async () => {
    const s = await sandbox();
    try {
      const results = await Promise.all(['a', 'b', 'c'].map(id => s.runAsync(s.expansion(`sess-${id}`, `--adopt-legacy-run=${s.id}`))));
      const winners = results.filter(r => r.status === 0 && !JSON.parse(r.stdout).decision);
      expect(winners).toHaveLength(1);
      const text = await readFile(s.cursorPath, 'utf8');
      expect(text).toBe(stamped(s.id));
      const owners = [];
      for (const id of ['a', 'b', 'c']) if ((await resolveCursorApplicability({ projectRoot: s.projectRoot, sessionId: `sess-${id}` })).status === 'OWNED') owners.push(id);
      expect(owners).toHaveLength(1);
    } finally { await cleanup(s.projectRoot); }
  });

  it('the model-driven Skill path cannot adopt', async () => {
    const s = await sandbox();
    try {
      const settings = JSON.parse(await readFile(path.join(s.projectRoot, '.claude/settings.json'), 'utf8'));
      const command = settings.hooks.PreToolUse.find(e => e.matcher === 'Skill').hooks[0].command;
      const result = spawnSync('bash', ['-c', command], {
        cwd: s.projectRoot, env: { ...process.env, CLAUDE_PROJECT_DIR: s.projectRoot },
        input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 'model', tool_name: 'Skill', tool_input: { skill: 'ukit:handoff-fullstack', args: `--adopt-legacy-run=${s.id}` } }), encoding: 'utf8',
      });
      expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
      expect(await readFile(s.cursorPath, 'utf8')).toBe(LEGACY);
      await expect(readFile(provenancePath(s.projectRoot, s.id))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await cleanup(s.projectRoot); }
  });

  it('rejects malformed adoption arguments and does not treat the flag as a resume', async () => {
    const s = await sandbox();
    try {
      for (const args of ['--adopt-legacy-run=', '--adopt-legacy-run=handoff-xyz', `--adopt-legacy-run=${s.id} extra`]) {
        expect(JSON.parse(s.run(s.expansion('owner', args)).stdout).decision, args).toBe('block');
      }
      expect(await readFile(s.cursorPath, 'utf8')).toBe(LEGACY);
    } finally { await cleanup(s.projectRoot); }
  });

  it('a post-commit route publication failure is reported as committed-but-unreconciled, never as done', async () => {
    const s = await sandbox();
    try {
      // Block route publication only: a read-only route-state directory is readable (no prior route) but unwritable.
      const routeDir = path.join(s.projectRoot, '.ukit/storage/cache/route-state');
      await mkdir(routeDir, { recursive: true });
      await chmod(routeDir, 0o555);
      let out;
      try { out = JSON.parse(s.run(s.expansion('owner', `--adopt-legacy-run=${s.id}`)).stdout); }
      finally { await chmod(routeDir, 0o755); }
      expect(out.decision).toBe('block');
      expect(out.reason).toContain('committed-but-unreconciled');
      expect(out.reason).toContain(`--recover-run=${s.id} --generation=0`);
      // Authority and stamp are committed and durable; the cursor is not marked done and not rewritten further.
      expect(await readFile(s.cursorPath, 'utf8')).toBe(stamped(s.id));
      const record = JSON.parse(await readFile(authorityPath(s.projectRoot, s.id), 'utf8'));
      expect(record.owner.sessionId).toBe('owner');
      expect(await readFile(s.cursorPath, 'utf8')).toMatch(/^Phase: I3$/m);
    } finally { await cleanup(s.projectRoot); }
  });

  it('library contract: describe and adopt validate under the lock and use the legacy identity of the exact bytes', async () => {
    const s = await sandbox();
    try {
      expect(await describeLegacyHandoffCursor({ runRoot: s.projectRoot })).toEqual({ runId: s.id });
      await expect(adoptLegacyHandoffRun({ projectRoot: s.projectRoot, sessionId: 'x', taskInstanceId: 't', routeGeneration: 't', runId: `handoff-${'0'.repeat(64)}` })).rejects.toThrow('changed since');
      await adoptLegacyHandoffRun({ projectRoot: s.projectRoot, sessionId: 'x', taskInstanceId: 't', routeGeneration: 't', runId: s.id });
      expect(await describeLegacyHandoffCursor({ runRoot: s.projectRoot })).toBeNull();
    } finally { await cleanup(s.projectRoot); }
  });
});
