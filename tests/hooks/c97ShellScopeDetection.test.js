import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// TASK-C97-007 — create-session shell scope: conservative boundaries and real writer
// coverage (MODULE03-SPEC FR-M3-001).
//
// Three candidate root causes, each proven separately by real hook verdicts:
//   1. destination boundary — `ls 2>/dev/null||true` was refused because the redirect
//      matcher read `/dev/null||true` as the destination token;
//   2. lexical command-position false match — `grep cp docs/a.md` was refused because
//      `cp`/`mv`/`rm`/… matched anywhere in the command, not only at a command position;
//   3. writer coverage — `sed --in-place`, `unlink`, `find … -delete` were NOT detected.
//
// Every fixture is a command STRING handed to the hook as JSON stdin; the hook only ever
// classifies it. NOTHING here is executed by a shell (no eval, no `sh -c`), and the
// negative controls prove the strengthened writer match does not weaken real refusal.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-model-guard.sh');
const SPAWN_TIMEOUT_MS = 20_000;

const CREATE_ENTRY = {
  type: 'user',
  message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>\n<command-args>plan x</command-args>' },
};
const IMPLEMENT_ENTRY = {
  type: 'user',
  message: { role: 'user', content: '<command-name>/ukit:handoff-implement</command-name>\n<command-args></command-args>' },
};

let tmpDir;

function runHook({ input, env = {} } = {}) {
  const cleanEnv = { ...process.env, CLAUDE_PROJECT_DIR: tmpDir };
  delete cleanEnv.UKIT_TIER_OVERRIDE;
  const result = spawnSync('bash', [HOOK], {
    cwd: tmpDir,
    env: { ...cleanEnv, ...env },
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return { status: Number.isFinite(result.status) ? result.status : 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function jsonl(entries) {
  return entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

function writeTranscript(entries, name = 'transcript.jsonl') {
  const file = path.join(tmpDir, name);
  fs.writeFileSync(file, jsonl(entries));
  return file;
}

function bashPayload(command, transcriptPath) {
  return { session_id: 's1', transcript_path: transcriptPath, tool_name: 'Bash', tool_input: { command } };
}

function editPayload(filePath, transcriptPath) {
  return { session_id: 's1', transcript_path: transcriptPath, tool_name: 'Edit', tool_input: { file_path: filePath, old_string: 'a', new_string: 'b' } };
}

beforeEach(() => {
  tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-007-scope-')));
  for (const d of ['docs/notes', 'tests/foo', 'src']) fs.mkdirSync(path.join(tmpDir, d), { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('C97-007 handoff-model-guard — shell scope detection (FR-M3-001)', () => {
  it('1 happy: planning docs Edit is allowed; source Edit is still refused', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const ok = runHook({ input: editPayload(path.join(tmpDir, 'docs/notes/a.md'), t) });
    expect({ status: ok.status, stderr: ok.stderr }).toEqual({ status: 0, stderr: '' });
    const bad = runHook({ input: editPayload(path.join(tmpDir, 'src/x.js'), t) });
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('handoff-create is planning-only');
    expect(bad.stderr).toContain('deny-exec-surface');
  });

  it('2 regression (cause: destination boundary): a null redirect with an adjacent || operator is not a shell write', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of ['ls 2>/dev/null||true', 'ls 2>/dev/null || true', 'ls 2>/dev/null||git status']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('3 boundary/security: a null redirect does not hide a real file redirect or a real writer', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of ['ls 2>/dev/null > src/a.js', 'ls 2>/dev/null||cp src/a src/b', 'ls >docs/notes/a.md 2>/dev/null']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('handoff-create is planning-only');
      expect(r.stderr).toContain('shell-write');
    }
  });

  it('4 regression (cause: command-position false match): `cp` used as an argument is not a writer', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of ['grep cp docs/a.md', 'grep -rn cp docs', 'cat docs/cp-notes.md', 'echo cp', 'git log --grep cp']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('5 security (negative controls): cp at a real command position is a writer', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of [
      'cp src/a src/b',
      '/usr/bin/cp src/a src/b',
      'sudo cp src/a src/b',
      'xargs cp',
      'cat src/a | cp src/a src/b',
      'true && rm -rf src',
      'mv src/a src/b',
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('shell-write');
    }
  });

  it('5a security/boundary: executing substitutions block; literal quoted cp passes', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    // Executing substitutions inside double quotes MUST still be seen (masks off executions).
    for (const cmd of ['echo "$(cp src/a src/b)"', 'echo "`cp src/a src/b`"']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('handoff-create is planning-only');
      expect(r.stderr).toContain('shell-write');
    }
    // Literal / read-only quoting: single-quoted content (and a bare quoted word) never executes.
    for (const cmd of ["echo 'cp src/a src/b'", 'echo "cp src/a src/b"', "echo '$(cp src/a src/b)'", "echo '`cp src/a src/b`'"]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('6 regression/security (cause: writer coverage): sed --in-place, unlink and find -delete are writers', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of [
      'sed --in-place s/a/b/ f',
      'sed --in-place=backup s/a/b/ f',
      'sed -E -i s/a/b/ f',
      'sed -i s/a/b/ f',
      'unlink src/a.js',
      'find . -delete',
      'find . -name "*.tmp" -delete',
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('handoff-create is planning-only');
      expect(r.stderr).toContain('shell-write');
    }
  });

  it('7 edge: read-only equivalents pass and create→implement reacquisition is unchanged', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of [
      'sed -n 1p f',
      "sed 's/a/b/' f",
      'find . -type f',
      'find . -name "*.tmp"',
      'grep -n cp docs/a.md',
      `node -e 'console.log(1)'`,
      `python3 -c 'print(1)'`,
      `jq . f.json`,
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
    // module2 landing: an explicit create→implement transition reacquires implementation
    // ownership, so a source Edit is no longer create-scope refused — classifier untouched.
    const t2 = writeTranscript([CREATE_ENTRY, IMPLEMENT_ENTRY], 'implement.jsonl');
    const r = runHook({ input: editPayload(path.join(tmpDir, 'src/x.js'), t2) });
    expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: '' });
  });

  // --- review round 1: false-negative regressions -------------------------------------
  // Command-position anchoring and quote-stripping narrowed detection too far: real writers
  // behind a shell/`eval` body, a quoted/escaped verb, option-carrying wrappers, `find -exec`,
  // or `git mv`/`git rm` slipped through. These negative controls prove each class stays blocked;
  // the paired controls keep the true fixes (argument/quoted-literal read-only forms) passing.

  it('r1-8 security (false-negative): shell/`eval` bodies behind bash -c/-lc, sh/zsh -c, eval', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of [
      'bash -c "cp src/a src/b"',
      "sh -c 'cp src/a src/b'",
      'zsh -c "mv f g"',
      'bash -lc "mv f g"',
      "bash -c 'mv f g'",
      'dash -c "cp a b"',
      'eval "cp a b"',
      "eval 'mv a b'",
      '(eval "cp a b")',
      'true && eval "rm -rf src"',
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('handoff-create is planning-only');
      expect(r.stderr).toContain('shell-write');
    }
  });

  it('r1-9 security (false-negative): quoted and escaped writer verbs still execute a real writer', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    // `"cp"` / `'cp'` / `\cp` all resolve to the cp binary; each must still be refused.
    for (const cmd of ['"cp" src/a src/b', "'cp' src/a src/b", '\\cp src/a src/b', '"mv" a b', '\\rm -rf src']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('shell-write');
    }
    // Controls: a quoted verb as a plain argument, or inside a literal string, is not a command.
    for (const cmd of ['echo "mv is a verb"', "echo 'cp a b'", 'grep cp docs/a.md']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('r1-10 security (false-negative): option-carrying wrappers and xargs/find -exec writer args', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of [
      'env -i cp a b',
      'env -u X cp a b',
      'sudo -u root cp a b',
      'sudo -n mv a',
      'nice cp a b',
      'nice -n 10 cp a b',
      'timeout 5 cp a b',
      'timeout 5 nice cp a b',
      'doas mv f g',
      'busybox mv f g',
      'busybox cp a b',
      'xargs -I{} cp {} b',
      'cat a | xargs -0 cp',
      'find . -exec mv {} x \\;',
      'find . -execdir cp {} /tmp \\;',
      'git mv a b',
      'git rm a',
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('shell-write');
    }
  });

  it('r1-11 regression: round-1 true fixes are preserved (argument/literal/quoted-substitution forms)', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    // Each of these is a read-only form that the round-1 narrowing must not have re-blocked.
    for (const cmd of [
      'grep cp docs/a.md',
      'grep -rn "cp " docs',
      'grep -rn "merge" docs',
      'grep -rn "reset" docs',
      'git log --grep mv',
      'git grep rm',
      'cat docs/rm.md',
      'echo "mv is a verb"',
      'echo "x || cp a b"',
      "echo 'so; cp a b; fi'",
      "echo 'cp a b'",
      'echo "cp a b"',
      "echo '$(cp a b)'",
      "echo '`cp a b`'",
      'echo hi # cp a b',
      'ls 2>/dev/null||true',
      'ls 2>/dev/null || true',
      'cat a >/dev/null&echo',
      'cp-r a b',
      'echo done; ls docs',
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
    // Still executing (must stay refused): substitution inside double quotes, single-quoted eval body.
    for (const cmd of ['echo "$(cp a b)"', 'echo "`cp a b`"', "(eval 'cp a b')"]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
    }
  });

  // Review round 2 — the round-1 quote projection over-masked EXECUTING text and the round-1
  // wrapper-prefix allowed a greedy skip of the real executable. Every fixture below is a
  // command STRING handed to the hook as JSON stdin and is NEVER executed by a shell.

  it('r2-12 critical (false-negative): executing separators/substitutions inside shell/eval bodies and "…" stay writers', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    // Inside `$(…)`/backticks (even within double quotes) and inside a shell/`eval` body
    // (`-c`/`-lc`, incl. a single-quoted body) the `;`/`&&` are executable separators and the
    // `$(…)`/backtick is an executing substitution — all resolve to a real `cp`.
    for (const cmd of [
      'echo "$(echo hello; cp a b)"',
      'echo "`echo hello; cp a b`"',
      'bash -c "echo hello; cp a b"',
      "sh -c 'echo hello; cp a b'",
      'bash -c "ls && cp a b"',
      "bash -c '$(cp a b)'",
      "sh -c '`cp a b`'",
      'eval "echo hi; mv f g"',
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('shell-write');
    }
    // Paired literal controls: a plain `;`/`cp` inside a quoted argument is text, never a writer.
    for (const cmd of ['echo "hello; cp a b"', "echo 'hello; cp a b'", "echo 'cp a b'", 'echo "cp a b"', "echo 'x; mv a b'"]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('r2-13 critical (false-negative): a quoted assignment value does not hide the writer that follows', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of ['FOO="a b" mv f g', "FOO='a b' mv f g", 'FOO="a b" cp x y', "PATH='/a b' rm -rf src"]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('shell-write');
    }
    // Paired control: a quoted assignment in front of a read-only command stays allowed.
    for (const cmd of ['FOO="a b" grep cp docs/a.md', "FOO='a b' cat docs/a.md"]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('r2-14 critical (false-negative): a redirection glued to the writer verb keeps it a command', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    // `cp>/dev/null a b` / `cp<src/a src/b` — `>`/`<` is a redirection delimiter, not part of the
    // verb token; `cp` still writes its destination.
    for (const cmd of ['cp>/dev/null a b', 'cp<src/a src/b', 'mv>out f g', 'cp>>log a b']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('shell-write');
    }
    // Paired controls: redirect to /dev/null (or read redirection) with no writer stays allowed.
    for (const cmd of ['cat a >/dev/null', 'ls 2>/dev/null||true', 'grep cp docs/a.md < /dev/null', 'cat<docs/a.md']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('r2-15 important (over-block): a wrapper does not skip a read-only executable, and still wraps a real writer', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    // Round-1 made the wrapper-prefix consume arbitrary non-separator words, so the real
    // executable (`grep`/`echo`) was skipped and the argument `cp` matched as a writer.
    for (const cmd of ['sudo -n grep cp docs/a.md', 'env -i echo cp', 'xargs echo cp', 'nice -n 10 grep cp docs/a.md', 'timeout 5 echo cp']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
    // Paired writer controls: the wrapper's actual executable is the writer and stays refused.
    for (const cmd of ['sudo -n cp a b', 'env -i cp a b', 'xargs cp a b', 'nice -n 10 cp a b', 'timeout 5 rm -rf src']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('shell-write');
    }
  });

  it('r2-16 regression: round-0/round-1 true fixes stay intact under the round-2 projection', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of ['ls 2>/dev/null||true', 'grep cp docs/a.md', 'cat docs/rm.md', 'echo "cp a b"', "echo 'cp a b'", 'cp-r a b', 'echo hi # cp a b', 'git log --grep mv']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
    for (const cmd of ['bash -c "cp src/a src/b"', '"cp" src/a src/b', '\\cp a b', 'env -i cp a b', 'find . -exec mv {} x \\;', 'git mv a b', 'sed --in-place s/a/b/ f']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
    }
  });
});
