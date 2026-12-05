import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// TASK-C94-002 — create-session write-scope guard in handoff-model-guard.sh.
// When the session's latest recognized handoff intent is `create`, writes to
// deny-class paths and conservative shell write patterns are blocked (SPEC
// §7.1/§7.2); the tier-override marker never bypasses scope.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-model-guard.sh');
const SPAWN_TIMEOUT_MS = 15_000;
const WINDOW = 32 * 1024 * 1024;

const CREATE_ENTRY = {
  type: 'user',
  message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>\n<command-args>plan x</command-args>' },
};
const FULLSTACK_ENTRY = {
  type: 'user',
  message: { role: 'user', content: '<command-name>/ukit:handoff-fullstack</command-name>' },
};
const BENIGN_ENTRY = { type: 'user', message: { role: 'user', content: 'hello there' } };

let tmpDir;

function runHook({ input, env = {} } = {}) {
  const cleanEnv = { ...process.env, CLAUDE_PROJECT_DIR: tmpDir };
  delete cleanEnv.UKIT_TIER_OVERRIDE; // never let an ambient env var fake the anchor
  // Isolate classification from the hook's separate fail-open deadline. An ambient 1ms
  // deadline deterministically releases expected denies; the historical broad-run failure
  // lacks assertion output, so its exact cause is unproven. Use the existing spawn budget
  // (unchanged) for these verdict checks; production deadline behavior is tested separately.
  cleanEnv.UKIT_HOOK_DEADLINE_MS = String(SPAWN_TIMEOUT_MS);
  const started = Date.now();
  const result = spawnSync('bash', [HOOK], {
    cwd: tmpDir,
    env: { ...cleanEnv, ...env },
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error,
    elapsedMs: Date.now() - started,
  };
}

function jsonl(entries) {
  return entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

function writeTranscript(entries, name = 'transcript.jsonl') {
  const file = path.join(tmpDir, name);
  fs.writeFileSync(file, jsonl(entries));
  return file;
}

function editPayload(filePath, transcriptPath, toolName = 'Edit') {
  const payload = {
    session_id: 's1',
    ...(transcriptPath ? { transcript_path: transcriptPath } : {}),
    tool_name: toolName,
    tool_input: { file_path: filePath, old_string: 'a', new_string: 'b', content: 'x' },
  };
  return payload;
}

function bashPayload(command, transcriptPath) {
  return {
    session_id: 's1',
    ...(transcriptPath ? { transcript_path: transcriptPath } : {}),
    tool_name: 'Bash',
    tool_input: { command },
  };
}

beforeEach(() => {
  // realpath: macOS os.tmpdir() is a /var -> /private/var symlink
  tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c94-scope-')));
  for (const d of ['docs/notes', 'tests/foo', 'src']) fs.mkdirSync(path.join(tmpDir, d), { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('handoff-model-guard — create write-scope (C94)', () => {
  it('announces deadline degradation separately from classification', () => {
    const transcript = writeTranscript([CREATE_ENTRY]);
    const result = runHook({
      input: editPayload(path.join(tmpDir, 'src/x.js'), transcript),
      env: { UKIT_HOOK_DEADLINE_MS: '1' },
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('evaluation exceeded its 1ms deadline');
    expect(result.stdout).toContain('proceeded without the model check');
  });

  it('1 happy: create intent allows docs and tests writes', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const rel of ['docs/notes/a.md', 'tests/foo/a.test.js']) {
      const r = runHook({ input: editPayload(path.join(tmpDir, rel), t, 'Write') });
      expect({ rel, status: r.status, stderr: r.stderr }).toEqual({ rel, status: 0, stderr: '' });
    }
  });

  it('2 edge: create intent blocks exec-surface, template, config and runtime-extension paths', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const cases = [
      ['src/x.js', 'deny-exec-surface'],
      ['template_project/.claude/hooks/a.sh', 'deny-exec-surface'],
      ['template_project/docs/x.md', 'deny-template-payload'],
      ['AGENTS.md', 'deny-exec-surface'],
      ['.claude/skills/x/SKILL.md', 'deny-exec-surface'],
      ['package.json', 'deny-exec-surface'],
      ['tests/x.sh', 'deny-test-runtime'],
      ['docs/x.js', 'deny-doc-script'],
    ];
    for (const [rel, cls] of cases) {
      const r = runHook({ input: editPayload(path.join(tmpDir, rel), t) });
      expect({ rel, status: r.status }).toEqual({ rel, status: 2 });
      expect(r.stderr).toContain(cls);
      expect(r.stderr).toContain('handoff-create is planning-only');
      expect(r.stderr).toContain('/ukit:handoff-fullstack');
      expect(r.stderr).not.toContain('handoff-implement');
    }
  });

  it('3 edge: dot-dot collapse and symlink escape are denied', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    fs.symlinkSync('../src', path.join(tmpDir, 'docs', 'link'));
    for (const target of [
      path.join(tmpDir, 'docs/../src/a.js'),
      path.join(tmpDir, 'docs/link/a.js'),
      path.join(os.tmpdir(), 'outside-the-project.md'),
    ]) {
      const r = runHook({ input: editPayload(target, t) });
      expect({ target, status: r.status }).toEqual({ target, status: 2 });
    }
  });

  it('4 edge: transcript larger than the 32 MiB window — inconclusive degrades, tail hit enforces', () => {
    // (a) the create tag is before the window: sparse file, no real 33 MiB write
    const a = path.join(tmpDir, 'big-a.jsonl');
    fs.writeFileSync(a, jsonl([CREATE_ENTRY]));
    fs.truncateSync(a, WINDOW + 1024 * 1024);
    fs.appendFileSync(a, '\n' + jsonl([BENIGN_ENTRY]));
    const ra = runHook({ input: editPayload(path.join(tmpDir, 'src/x.js'), a) });
    expect(ra.error).toBeUndefined();
    expect(ra.status).toBe(0);
    const lines = ra.stdout.split('\n').filter(Boolean);
    expect(lines).toHaveLength(1);
    const msg = JSON.parse(lines[0]);
    expect(Object.keys(msg)).toEqual(['systemMessage']);
    expect(msg.systemMessage).toMatch(/scan|inconclusive/i);
    expect(ra.elapsedMs).toBeLessThan(8000);

    // (b) same size, create entry inside the last 1 MiB: enforced
    const b = path.join(tmpDir, 'big-b.jsonl');
    fs.writeFileSync(b, '');
    fs.truncateSync(b, WINDOW + 1024 * 1024);
    fs.appendFileSync(b, '\n' + jsonl([CREATE_ENTRY])); // newline: the window's first fragment is dropped
    const rb = runHook({ input: editPayload(path.join(tmpDir, 'src/x.js'), b) });
    expect(rb.error).toBeUndefined();
    expect(rb.status).toBe(2);
    expect(rb.stderr).toContain('deny-exec-surface');
  });

  it('5 edge: latest recognized intent wins (create then fullstack allows source)', () => {
    const t = writeTranscript([CREATE_ENTRY, BENIGN_ENTRY, FULLSTACK_ENTRY]);
    const r = runHook({ input: editPayload(path.join(tmpDir, 'src/x.js'), t) });
    expect(r.status).toBe(0);
    expect(r.stderr).toBe('');
  });

  it('6 edge: missing transcript_path or nonexistent transcript is silent exit 0', () => {
    const target = path.join(tmpDir, 'src/x.js');
    const noPath = runHook({ input: editPayload(target, undefined) });
    expect(noPath).toMatchObject({ status: 0, stdout: '', stderr: '' });
    const missing = runHook({ input: editPayload(target, path.join(tmpDir, 'nope.jsonl')) });
    expect(missing).toMatchObject({ status: 0, stdout: '', stderr: '' });
  });

  it('7 edge: shell write patterns blocked in create intent, read-only commands pass', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of ['echo x > src/a.js', 'sed -i s/a/b/ f', 'git commit -m x', 'cp a b && tee out < in']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
      expect(r.stderr).toContain('handoff-create is planning-only');
    }
    for (const cmd of ['ls docs', 'git status', 'grep -n x docs/a.md', 'ls 2>/dev/null', 'node -v 2>&1']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('9 defect: patch-body-only tool inputs are checked in create intent', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const mk = (body) => `*** Begin Patch\n${body}\n*** End Patch`;
    const blocked = [
      { input: mk('*** Update File: src/a.js\n@@\n-a\n+b') },
      { patch: mk('*** Update File: src/a.js\n@@\n-a\n+b') },
      { input: mk('*** Add File: docs/ok.md\n+x\n*** Add File: src/new.js\n+y') },
      { input: mk('*** Update File: docs/ok.md\n*** Move to: src/moved.js\n@@\n-a\n+b') },
      { input: mk('*** Delete File: package.json') },
      { patch: 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1 +1 @@\n-a\n+b\n' },
      { patch: '--- a/docs/ok.md\n+++ b/src/a.js\n@@ -1 +1 @@\n-a\n+b\n' },
      { input: '*** Begin Patch\n*** End Patch' }, // patch-like, no parseable path
      { path: 'docs/ok.md', patch: mk('*** Update File: src/a.js\n@@\n-a\n+b') },
    ];
    for (const ti of blocked) {
      const r = runHook({ input: { session_id: 's1', transcript_path: t, tool_name: 'Edit', tool_input: ti } });
      expect({ ti, status: r.status }).toEqual({ ti, status: 2 });
      expect(r.stderr).toContain('handoff-create is planning-only');
    }
    const allowed = [
      { input: mk('*** Update File: docs/notes/a.md\n@@\n-a\n+b') },
      { patch: mk('*** Add File: tests/foo/a.test.js\n+x') },
      { patch: '--- a/docs/ok.md\n+++ b/docs/ok.md\n@@ -1 +1 @@\n-a\n+b\n' },
      { patch: '--- /dev/null\n+++ b/docs/new.md\n@@ -0,0 +1 @@\n+b\n' },
      { input: 'just some text, not a patch' },
    ];
    for (const ti of allowed) {
      const r = runHook({ input: { session_id: 's1', transcript_path: t, tool_name: 'Edit', tool_input: ti } });
      expect({ ti, status: r.status, stderr: r.stderr }).toEqual({ ti, status: 0, stderr: '' });
    }
  });

  it('10 defect: fd-numbered redirects are writes; fd duplication and /dev/null stay benign', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of ['echo x 1>src/a.js', 'echo x 2>src/a.js', 'exec 3>src/a.js', 'echo x 1>>src/a.js', 'echo x &>src/a.js', 'echo x >&src/a.js', 'echo x 2>&1 >src/a.js']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
    }
    for (const cmd of ['ls 1>/dev/null', 'ls 2>/dev/null', 'ls >/dev/null 2>&1', 'node -v 2>&1', 'echo hi >&2', 'echo hi 1>&2', 'ls &>/dev/null', 'ls >&/dev/null', 'cmd 3>&-']) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('11 defect: touch / patch / curl -o / awk -i inplace / git global options are writes', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    for (const cmd of [
      'touch src/a.js', 'ls && touch src/a.js', 'patch -p1 < docs/x.diff', 'curl -o src/a.js http://x', 'curl -sLO http://x/a.js',
      'curl --output src/a.js http://x', 'awk -i inplace 1 src/a.js', 'gawk -i inplace 1 src/a.js',
      'git -c k=v commit -m x', 'git --no-pager commit -m x', 'git -C sub commit -m x', 'git --git-dir=x/.git push',
      'cat x.diff | patch', 'patch<x.diff', 'echo f | xargs touch', 'if true; then patch -p1 < x.diff; fi', '/usr/bin/patch -p1 < x.diff',
      'LC_ALL=C patch -p1 < x.diff', '! touch f', 'command touch f',
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
    }
    for (const cmd of [
      'curl -s http://x', 'curl -sS -X POST http://x', 'git -c core.pager=cat log', 'git --no-pager log', 'git --no-pager diff',
      'git -C sub status', "awk '{print $1}' docs/a.md", 'cat docs/touch.md', 'ls docs/patch-notes', 'grep -rn touch docs',
      'git log --grep patch', 'echo touch patch',
    ]) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('12 defect (4vn 3.4.16): read-only inline node/python/jq scripts are not shell writes; write APIs still are', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const readOnly = [
      `node -e 'const rl=require("node:readline");r.on("line",l=>{if(!l.includes("x"))return;console.log(l)})' f.jsonl`,
      `python3 -c 'import json\nfor ln,line in enumerate(open("f.jsonl"),1):\n if ln>1750: print(ln)'`,
      `python3 - <<'PY'\nimport json, pathlib\nfor ln in range(3):\n  if ln>1: print(ln, 1>0)\nPY`,
      `jq -r 'select(.a > 1) | .b' f.jsonl | sort | uniq -c`,
      `jq -n --rawfile c docs/a.md '{n:($c|length>0)}'`,
      `node -e 'const m=/a/.exec("a");process.stdout.write(String(m))'`,
    ];
    for (const cmd of readOnly) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
    const writes = [
      `node -e 'require("fs").writeFileSync("src/a.js","x")'`,
      `node -e 'fs.appendFileSync("a","b")'`,
      `python3 -c 'open("src/a.py","w").write("x")'`,
      `python3 - <<'PY'\nimport pathlib\npathlib.Path("src/a").write_text("x")\nPY`,
      `python3 -c 'import os; os.system("rm -rf src")'`,
      `node -e 'console.log(1)' > src/out.txt`,
      `jq . f.json > src/out.json`,
      `echo x >src/a.js; ls`,
      `ls 2>/dev/null; echo x > src/b.js`,
      `node -e 'console.log(1)' && rm -rf src`,
    ];
    for (const cmd of writes) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
    }
  });

  it('14 defect (4vn log replay): jq-in-for-loop, find/grep with /dev/null redirects, node --input-type are read-only', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const readOnly = [
      `for task in docs/AI_HANDOFF/tasks/TASK-{001..010}.md; do jq -Rs --arg path "$task" '. as $text | {id:($path|capture("(?<id>TASK-[0-9]+)\\\\.md$").id), ok:($text|length>0)}' "$task"; done`,
      `find /p -maxdepth 4 -name "handoff-model-guard*" 2>/dev/null; echo "---TASKS---"; ls /p/docs 2>&1`,
      `grep -n "planning-only\\|planning\\|shell-write" /p/.claude/hooks/x.sh`,
      `node --input-type=module -e 'import fs from "node:fs"; const s=fs.readFileSync("a","utf8"); for (const l of s.split(/\\r?\\n/)) if (l.length>3) console.log(l)'`,
      `grep -n "PLANNER_MODEL" /p/PLAN.md 2>/dev/null | head; echo "===tests==="; find /p -maxdepth 2 -path '*/node_modules' -prune -o -type f -name 'vitest.config.*' -print`,
    ];
    for (const cmd of readOnly) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
  });

  it('13 defect: subagent writing in a git worktree is scoped to the worktree root, not blocked as .claude/outside-root', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const git = (cwd, ...a) => spawnSync('git', ['-C', cwd, ...a], { encoding: 'utf8' });
    git(tmpDir, 'init', '-q');
    git(tmpDir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
    const inner = path.join(tmpDir, '.claude', 'worktrees', 'planner');
    const sibling = `${tmpDir}-sibling-wt`;
    try {
      expect(git(tmpDir, 'worktree', 'add', '-q', '-b', 'w1', inner).status).toBe(0);
      expect(git(tmpDir, 'worktree', 'add', '-q', '-b', 'w2', sibling).status).toBe(0);
      for (const wt of [inner, sibling]) {
        fs.mkdirSync(path.join(wt, 'docs/AI_HANDOFF'), { recursive: true });
        const ok = runHook({ input: editPayload(path.join(wt, 'docs/AI_HANDOFF/PLAN.md'), t, 'Write') });
        expect({ wt, status: ok.status, stderr: ok.stderr }).toEqual({ wt, status: 0, stderr: '' });
        // scope still applies inside the worktree: source stays denied
        const bad = runHook({ input: editPayload(path.join(wt, 'src/x.js'), t, 'Write') });
        expect({ wt, status: bad.status }).toEqual({ wt, status: 2 });
      }
      // an unrelated outside path is still denied
      const out = path.join(os.tmpdir(), 'ukit-unrelated-outside.md');
      expect(runHook({ input: editPayload(out, t, 'Write') }).status).toBe(2);
    } finally {
      fs.rmSync(sibling, { recursive: true, force: true });
    }
  });

  it('12 defect: project dir symlink alias vs real path does not block an allowed docs write', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const alias = path.join(os.tmpdir(), `ukit-c94-alias-${process.pid}-${Date.now()}`);
    fs.symlinkSync(tmpDir, alias);
    try {
      const cases = [
        { project: alias, file: path.join(tmpDir, 'docs/notes/a.md'), status: 0 },
        { project: tmpDir, file: path.join(alias, 'docs/notes/a.md'), status: 0 },
        { project: alias, file: path.join(alias, 'docs/notes/a.md'), status: 0 },
        { project: alias, file: path.join(tmpDir, 'src/x.js'), status: 2 },
        { project: tmpDir, file: path.join(alias, 'src/x.js'), status: 2 },
      ];
      for (const c of cases) {
        const r = runHook({ input: editPayload(c.file, t), env: { CLAUDE_PROJECT_DIR: c.project } });
        expect({ ...c, got: r.status, stderr: r.stderr }).toMatchObject({ ...c, got: c.status });
      }
    } finally {
      fs.rmSync(alias, { force: true });
    }
  });

  it('8 regression: kill switch, marker cannot bypass, non-create skips node, bad planner still blocked', () => {
    const target = path.join(tmpDir, 'src/x.js');
    const create = writeTranscript([CREATE_ENTRY]);

    // tier-override marker must NOT bypass scope
    fs.mkdirSync(path.join(tmpDir, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.ukit/storage/tier-override'), 'all\n');
    expect(runHook({ input: editPayload(target, create) }).status).toBe(2);

    // config kill switch (only strict false disables); malformed config = enabled
    const cfg = path.join(tmpDir, '.ukit/storage/config.json');
    fs.writeFileSync(cfg, JSON.stringify({ handoff: { createScopeGuard: false } }));
    expect(runHook({ input: editPayload(target, create) }).status).toBe(0);
    fs.writeFileSync(cfg, JSON.stringify({ handoff: { createScopeGuard: 'false' } }));
    expect(runHook({ input: editPayload(target, create) }).status).toBe(2);
    fs.writeFileSync(cfg, '{not json');
    expect(runHook({ input: editPayload(target, create) }).status).toBe(2);
    fs.rmSync(cfg);

    // non-create session: exit 0 and the node scope path is never spawned
    const plain = writeTranscript([BENIGN_ENTRY, FULLSTACK_ENTRY], 'plain.jsonl');
    const shimDir = path.join(tmpDir, 'shim');
    const log = path.join(tmpDir, 'node-calls.log');
    fs.mkdirSync(shimDir);
    fs.writeFileSync(
      path.join(shimDir, 'node'),
      // The armed (direct-invocation) hook also spawns the advisory `node hook-telemetry.mjs --finish`
      // child, bounded by a 250 ms SIGKILL watchdog; whether its shim line lands is a timing race and
      // says nothing about the scope path. Only a non-telemetry node spawn is the invariant under test.
      `#!/bin/sh\ncase "$*" in *hook-telemetry.mjs*) ;; *) echo call >> "${log}" ;; esac\nexec "${process.execPath}" "$@"\n`,
      { mode: 0o755 },
    );
    const env = { PATH: `${shimDir}${path.delimiter}${process.env.PATH}` };
    const r = runHook({ input: editPayload(target, plain), env });
    expect(r).toMatchObject({ status: 0, stdout: '', stderr: '' });
    expect(fs.existsSync(log)).toBe(false);

    // existing planner-tier guard is untouched
    fs.mkdirSync(path.join(tmpDir, 'docs/AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'docs/AI_HANDOFF/PLAN.md'), '## Planner Report\nPLANNER_MODEL: devin/swe-2\n');
    const planPayload = {
      tool_name: 'Write',
      tool_input: {
        file_path: path.join(tmpDir, 'docs/AI_HANDOFF/tasks/TASK-C94-001.md'),
        content: '# TASK-C94-001\n',
      },
    };
    const planned = runHook({ input: planPayload });
    expect(planned.status).toBe(0); // v4: tier check advisory
    expect(planned.stderr).toMatch(/PLAN\.md has no valid smart-tier PLANNER_MODEL/);
  });
  it('15 defect (A2): /dev/null redirect glued to ||, && or a trailing command stays read-only; real writes still block', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const readOnly = ['ls 2>/dev/null||true', 'ls 2>/dev/null&&echo ok', 'ls >/dev/null||echo none', 'x=$(ls 2>/dev/null||true)'];
    for (const cmd of readOnly) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status, stderr: r.stderr }).toEqual({ cmd, status: 0, stderr: '' });
    }
    const writes = ['ls 2>/dev/null||echo x > src/a.js', 'ls >/dev/null&&echo x >src/a.js', 'echo x >src/a.js||true', 'ls >src/a.js&&echo ok'];
    for (const cmd of writes) {
      const r = runHook({ input: bashPayload(cmd, t) });
      expect({ cmd, status: r.status }).toEqual({ cmd, status: 2 });
    }
  });

  it('16 defect (A2): a hunk body line "--- x" is content, not a target path; real header pairs still resolve', () => {
    const t = writeTranscript([CREATE_ENTRY]);
    const hunkBody = '--- a/docs/x.md\n+++ b/docs/x.md\n@@ -1,2 +1,1 @@\n keep\n--- x\n';
    const ok = runHook({ input: { session_id: 's1', transcript_path: t, tool_name: 'Edit', tool_input: { patch: hunkBody } } });
    expect({ status: ok.status, stderr: ok.stderr }).toEqual({ status: 0, stderr: '' });
    const hidden = '--- a/docs/x.md\n+++ b/docs/x.md\n@@ -1,100 +1,100 @@\n keep\n--- a/src/evil.js\n+++ b/src/evil.js\n@@ -1 +1 @@\n-a\n+b\n';
    const bad = runHook({ input: { session_id: 's1', transcript_path: t, tool_name: 'Edit', tool_input: { patch: hidden } } });
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('handoff-create is planning-only');
  });
});
