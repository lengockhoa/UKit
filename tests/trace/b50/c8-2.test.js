// @test-size medium
// b50 c8: every `unsafe` in the native Rust source is a declared platform call with its reason written next to it (V5-16:126).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';

const NATIVE = path.resolve(import.meta.dirname, '../../../native');
const P = 'crates/ukit-core/src/process.rs'; const C = 'crates/ukit-core/src/protocol.rs'; const I = 'crates/ukit-core/src/impact.rs';
/** [file, function it stands in, system functions it calls, target, why std cannot do it]. One entry per `unsafe`. */
const DECLARED = [
  [I, 'host_name', ['gethostname'], 'unix', 'std has no host name'],
  [I, 'pid_alive', ['kill'], 'unix', 'std cannot ask whether a foreign process exists'],
  [C, 'processor_supported', ['IsProcessorFeaturePresent'], 'windows-arm64', 'std detects no processor feature when the build already assumes it'],
  [P, 'send', ['kill'], 'unix', 'std signals one child, never its process group'],
  [P, 'gone', ['kill'], 'unix', 'std cannot ask whether a process group is empty'],
  [P, 'watch_signals', ['signal'], 'unix', 'std installs no signal handler'],
  [P, 'query', ['QueryInformationJobObject'], 'windows', 'std has no job objects'],
  [P, 'new_job', ['CloseHandle', 'CreateJobObjectW', 'SetInformationJobObject'], 'windows', 'std has no job objects'],
  [P, 'kill', ['TerminateJobObject'], 'windows', 'std ends one process, never the whole job'],
  [P, 'drop', ['CloseHandle'], 'windows', 'the job handle is not a std handle'],
  [P, 'resume', ['CloseHandle', 'CreateToolhelp32Snapshot', 'OpenThread', 'ResumeThread', 'Thread32First', 'Thread32Next'], 'windows', 'std starts a process suspended but cannot resume it'],
  [P, 'start', ['AssignProcessToJobObject'], 'windows', 'std has no job objects'],
  [P, 'start', ['CloseHandle'], 'windows', 'the job handle is not a std handle'],
  [P, 'enclosing_limits', ['GetCurrentProcess', 'IsProcessInJob'], 'windows', 'std has no job objects'],
  [P, 'available_memory_mb', ['GlobalMemoryStatusEx'], 'windows', 'std does not read free memory'],
  [P, 'a_job_has_the_limit_it_was_given_and_ends_what_is_in_it', ['CloseHandle'], 'windows', 'unit test closing the job it made'],
  [P, 'the_limits_of_an_enclosing_job_are_read', ['AssignProcessToJobObject', 'CreateJobObjectW', 'GetCurrentProcess', 'SetInformationJobObject'], 'windows', 'unit test that joins a job with limits'],
];

/** Same length and line breaks, with comments, strings and character literals blanked. */
function code(text) {
  const token = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\b(?:br|r)(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\(?:u\{[^}]*\}|x..|.)|[^'\\\n])'/g;
  return text.replace(token, (m) => m.replace(/[^\n]/g, ' '));
}
function sources(root) {
  return Object.fromEntries(fs.readdirSync(root, { recursive: true }).map((f) => String(f).split(path.sep).join('/'))
    .filter((f) => f.endsWith('.rs') && !/(^|\/)target\//.test(f)).sort().map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]));
}
/** Every `unsafe` keyword with its place, the calls of its block and whether the reason stands on this line or the one above. */
function inventory(files) {
  return Object.entries(files).flatMap(([file, text]) => {
    const bare = code(text); const lines = text.split('\n');
    const named = bare.replace(/extern\s+\{[^}]*\}/g, (m) => m.replace(/[^\n]/g, ' ')); // a function that only declares a system one keeps its own name
    const foreign = new Set([...bare.matchAll(/extern\s+\{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/\bfn\s+(\w+)/g)].map((x) => x[1])));
    return [...bare.matchAll(/\bunsafe\b/g)].map(({ index }) => {
      const line = bare.slice(0, index).split('\n').length;
      const open = /^unsafe\s*\{/.test(bare.slice(index)); let end = bare.indexOf('{', index); let depth = 0;
      do { depth += { '{': 1, '}': -1 }[bare[end]] ?? 0; end += 1; } while (depth > 0 && end < bare.length);
      const called = new Set([...bare.slice(index, end).matchAll(/\b(\w+)\s*\(/g)].map((m) => m[1]).filter((f) => foreign.has(f)));
      const reason = [lines[line - 1], lines[line - 2] ?? ''].map((l) => /\/\/ SAFETY: (.{20,})/.exec(l)?.[1]).find(Boolean) ?? null;
      return { file, line, fn: [...named.slice(0, index).matchAll(/\bfn\s+(\w+)/g)].at(-1)?.[1] ?? null, calls: [...called].sort(), block: open, reason };
    });
  });
}
const key = (file, fn, calls) => `${file} ${fn}: ${calls.join(', ')}`;
/** What is wrong with these sources, in words; empty when each `unsafe` is declared, a platform call and explained. */
function problems(files) {
  const open = DECLARED.map(([file, fn, calls]) => key(file, fn, calls)); const out = [];
  for (const s of inventory(files)) {
    const at = open.indexOf(key(s.file, s.fn, s.calls));
    if (at < 0 || !s.block || !s.calls.length) out.push(`undeclared: ${s.file} ${s.fn}`); else open.splice(at, 1);
    if (!s.reason) out.push(`no SAFETY reason: ${s.file} ${s.fn}`);
  }
  return [...out, ...open.map((k) => `declared but gone: ${k}`)];
}

const home = os.userInfo().homedir;
const env = { ...process.env, CARGO_HOME: process.env.CARGO_HOME ?? path.join(home, '.cargo'), RUSTUP_HOME: process.env.RUSTUP_HOME ?? path.join(home, '.rustup'), RUSTFLAGS: '-W unsafe_code' };
/** RUSTFLAGS replaces the flags of native/.cargo/config.toml, so a build for ARM Windows gets its SHA-256 setting here again. */
const cargo = (...args) => spawnSync('cargo', args, { cwd: NATIVE, env: args.includes('aarch64-pc-windows-msvc') ? { ...env, RUSTFLAGS: `${env.RUSTFLAGS} -C target-feature=+sha2` } : env, encoding: 'utf8', timeout: 240_000, maxBuffer: 1 << 28 });
const cached = cargo('metadata', '--offline', '--locked', '--format-version', '1').status === 0;
const targets = cached ? String(spawnSync('rustup', ['target', 'list', '--installed'], { cwd: NATIVE, env, encoding: 'utf8' }).stdout ?? '').split(/\s+/) : [];
const temp = []; afterAll(() => { for (const d of temp) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
/** The compiler's own list of unsafe blocks for one target, unit tests included. */
function compiled(target) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c8-rust-')); temp.push(dir);
  const r = cargo('check', '--workspace', '--all-targets', '--offline', '--locked', '--message-format', 'json', '--target-dir', dir, ...(target ? ['--target', target] : []));
  expect(r.status, r.stderr).toBe(0);
  const hits = r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l).message).filter((m) => m?.code?.code === 'unsafe_code');
  return [...new Set(hits.map((m) => m.spans.find((s) => s.is_primary)).map((s) => `${s.file_name.replaceAll('\\', '/')}:${s.line_start}`))].sort();
}

describe('b50 c8: unsafe code in the native source', () => {
  const files = sources(NATIVE);
  const lines = (os_) => { const left = DECLARED.map(([f, fn, c, t]) => [key(f, fn, c), t]); return inventory(files).filter((s) => { const i = left.findIndex(([k]) => k === key(s.file, s.fn, s.calls)); return left.splice(i, 1)[0][1] === os_; }).map((s) => `${s.file}:${s.line}`).sort(); };

  it('V5-16:126 every unsafe block is a declared call into the system with its reason beside it; a new or unexplained one is refused', () => {
    expect(Object.keys(files).length).toBeGreaterThan(10);
    expect(problems(files)).toEqual([]);
    expect(inventory(files)).toHaveLength(DECLARED.length);
    // the check sees what it is meant to refuse
    const lib = 'crates/ukit-core/src/select.rs'; expect(files[lib]).toBeTruthy();
    expect(problems({ ...files, [lib]: `${files[lib]}\nfn first(p: *const u8) -> u8 {\n    // SAFETY: the caller promises that p is valid here.\n    unsafe { *p }\n}\n` })).toEqual([`undeclared: ${lib} first`]);
    expect(problems({ ...files, [P]: `${files[P]}\nfn again() {\n    // SAFETY: a second use of a declared function in a new place.\n    unsafe { kill(1, 9) };\n}\n` })).toEqual([`undeclared: ${P} again`]);
    expect(problems({ ...files, [I]: files[I].replace('// SAFETY: signal 0', '// signal 0') })).toEqual([`no SAFETY reason: ${I} pid_alive`]);
    // words in comments and strings are not code
    expect(problems({ ...files, [lib]: `${files[lib]}\n// unsafe { x }\nconst W: &str = "unsafe { x }"; const R: &str = r#"unsafe "x" "#;\n` })).toEqual([]);
  });

  it.skipIf(!cached || process.platform === 'win32')('V5-16:126 the compiler finds exactly the unsafe blocks the list declares for this system', () => {
    expect(compiled()).toEqual(lines('unix'));
  }, 300_000);

  it.skipIf(!targets.includes('x86_64-pc-windows-msvc'))('V5-16:126 the compiler finds exactly the unsafe blocks the list declares for Windows', () => {
    expect(compiled('x86_64-pc-windows-msvc')).toEqual(lines('windows'));
  }, 300_000);

  it.skipIf(!targets.includes('aarch64-pc-windows-msvc'))('V5-16:126 the same for Windows on ARM, which has one more', () => {
    expect(compiled('aarch64-pc-windows-msvc')).toEqual([...lines('windows'), ...lines('windows-arm64')].sort());
  }, 300_000);
});
