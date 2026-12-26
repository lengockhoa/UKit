#!/usr/bin/env node
// The records that name the shipped native programs, made on GitHub machines and copied into the evidence files.
// Every new native program needs them again: the tests compare the recorded hashes with prebuilds/manifest.json.
//
//   gh workflow run registry-consumer.yml --ref <branch> -f mode=native-records     (runs `cells` and `measure` on the right machines)
//   node .github/ci/native-records.mjs merge <downloaded artifacts> <run id>        (writes the records; commit them)
//
//   cells <package.tgz> <out.json>     installs the package on this machine and in its containers, one mission task per machine
//   measure <package.tgz> <out dir>    macOS arm64 only: the pre-registered comparison and the replaced-code measurement
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO = path.resolve(import.meta.dirname, '../..'); const EVIDENCE = path.join(REPO, 'docs/release/evidence');
const [mode, ...args] = process.argv.slice(2);
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const save = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 1)}\n`);
const sh = (cmd, a, o = {}) => { const r = spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 1e9, ...o }); if (r.status !== 0) throw new Error(`${cmd} ${a.join(' ')}: ${r.status} ${String(r.stdout).slice(-1500)} ${String(r.stderr).slice(-1500)}`); return r.stdout; };
const head = () => sh('git', ['rev-parse', 'HEAD'], { cwd: REPO }).trim();
const [major, minor] = process.versions.node.split('.');

/** The package, installed by npm into an isolated prefix and home. */
function isolated(base, tgz) {
  const dir = Object.fromEntries(['home', 'prefix'].map((d) => { const p = path.join(base, d); fs.mkdirSync(p, { recursive: true }); return [d, p]; }));
  const env = { ...process.env, HOME: dir.home, CODEX_HOME: path.join(dir.home, '.codex'), npm_config_prefix: dir.prefix };
  sh('npm', ['install', '-g', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', tgz], { env });
  return { env, bin: path.join(dir.prefix, 'bin/ukit') };
}

function cells(tgz, out) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cells-')); const CELLS = path.join(base, 'cells'); fs.mkdirSync(CELLS);
  const file = path.basename(tgz); fs.copyFileSync(tgz, path.join(CELLS, file)); fs.copyFileSync(path.join(REPO, 'tests/trace/b48/l5-platform-cell.mjs'), path.join(CELLS, 'cell.mjs'));
  const { env, bin } = isolated(base, tgz); const arch = process.arch; let list;
  const local = (node) => `${node} "$CELLS/cell.mjs" "$CELLS/${file}" ${process.platform}-${arch} "$(mktemp -d)"`;
  if (process.platform === 'darwin') list = [['live', local('node')], ...['NODE20', 'NODE24'].filter((n) => process.env[n]).map((n) => ['live', local(`"$${n}"`)])];
  else {
    const c = (image, run) => ['live (container)', `docker run --rm --pull=never -v "$CELLS":/c:ro ${image} ${run}`]; const cell = (libc) => `node /c/cell.mjs /c/${file} linux-${arch}-${libc} /tmp/w`;
    for (const i of ['node:22-bookworm-slim', 'node:22-alpine']) sh('docker', ['pull', '-q', i]);
    list = [c('node:22-bookworm-slim', cell('gnu')), ...(arch === 'arm64' ? [c('node:22-alpine', cell('musl'))] : []), c('node:22-alpine', `sh -c 'apk add -q --no-cache bash && ${cell('musl')}'`)];
  }
  const ukit = (...a) => spawnSync(bin, ['mission', ...a], { cwd: REPO, env: { ...env, CELLS }, encoding: 'utf8', maxBuffer: 1e9 });
  const ask = ukit('capture', 'Check the packed UKit on this platform.'); if (ask.status !== 0) throw new Error(ask.stderr);
  for (const [, command] of list) { const r = ukit('verify', 'all', 'test', command, '--run'); process.stdout.write(`${command}\n${r.stdout}${r.stderr}\n`); }
  const store = path.join(REPO, '.ukit/storage/mission'); const id = fs.readdirSync(store).find((n) => n.startsWith('M-'));
  const runs = fs.readFileSync(path.join(store, id, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.kind === 'verify.run').map((e, i) => ({
    at: e.ts, command: e.data.command, producer: e.data.producer, candidate: e.data.candidate, status: e.data.status, exitCode: e.data.observed?.exitCode ?? null, how: list[i][0], output: String(e.data.observed?.output ?? '').split('\n').at(-1).split(' | ').at(-1) }));
  save(out, { commit: head(), package: { file, sha256: sha(tgz) }, machine: `${process.platform}-${arch} ${os.release()}`, runs });
  if (runs.length !== list.length || runs.some((r) => r.status !== 'passed')) { console.error('a cell did not pass'); process.exitCode = 1; }
}

function measure(tgz, out) {
  fs.mkdirSync(out, { recursive: true }); const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ab-')); const project = path.join(base, 'project'); fs.mkdirSync(project);
  const { env, bin } = isolated(base, tgz); sh('sh', ['-c', 'git archive HEAD | tar -x -C "$1"', 'sh', project], { cwd: REPO });
  sh('git', ['init', '-q'], { cwd: project }); sh('git', ['add', '-A'], { cwd: project }); sh(bin, ['install'], { cwd: project, env });
  const ab = path.join(REPO, 'tests/trace/b48/l5-native-ab.mjs');
  for (const [name, ...a] of [['cold', '10'], ['warm', '10', 'refresh-index.mjs', '--warm'], ['neighbour', '45', 'build-index.mjs', '--neighbour']]) {
    fs.writeFileSync(path.join(out, `${name}.json`), sh('node', [ab, project, ...a], { env })); console.log(name, JSON.stringify(json(path.join(out, `${name}.json`)).summary));
  }
  save(path.join(out, 'about.json'), { commit: head(), package: { version: json(path.join(REPO, 'package.json')).version, sha256: sha(tgz) }, native: sha(path.join(project, '.claude/ukit/native/ukit-native')) });
  sh('node', ['tests/trace/b48/l5-rust-replacement.mjs', '--out', path.join(out, 'rust-replacement.json')], { cwd: REPO });
}

async function merge(dir, run) {
  const { summarize, summarizeBeside } = await import('../../tests/trace/b48/l5-native-ab.mjs');
  const files = fs.readdirSync(dir, { recursive: true }).map(String); const at = (name) => path.join(dir, files.find((f) => path.basename(f) === name) ?? `${name} is missing`);
  const parts = files.filter((f) => /^cells-.*\.json$/.test(path.basename(f))).map((f) => json(path.join(dir, f))); const about = json(at('about.json')); const targets = json(path.join(REPO, 'prebuilds/manifest.json')).targets;
  if (new Set([...parts, about].map((p) => `${p.commit} ${p.package.sha256}`)).size !== 1) throw new Error('the parts are of different packages');
  const notPassed = parts.flatMap((p) => p.runs).filter((r) => r.status !== 'passed').map((r) => r.command); if (notPassed.length) throw new Error(`these runs did not pass:\n${notPassed.join('\n')}`);
  const seen = parts.flatMap((p) => p.runs).map((r) => /^\w+ (\S+)/.exec(r.output)?.[1]);
  for (const [t, least] of Object.entries({ 'darwin-arm64': 3, 'darwin-x64': 1, 'linux-arm64-gnu': 1, 'linux-arm64-musl': 2, 'linux-x64-gnu': 1, 'linux-x64-musl': 1 })) {
    const n = seen.filter((x) => x === t).length; if (n < least) throw new Error(`${t}: ${n} of ${least} runs are in the download`);
  }
  const day = new Date().toISOString().slice(0, 10); const { version } = about.package;
  const f1 = path.join(EVIDENCE, 'v5-b48-l5-platform-cells.json'); const cellsFile = json(f1); const rank = Object.keys(targets);
  const target = (r) => /^\w+ (\S+)/.exec(r.output)?.[1]; const runs = parts.flatMap((p) => p.runs).map((r) => ({ ...r, at: new Date(r.at).toISOString() })).sort((a, b) => rank.indexOf(target(a)) - rank.indexOf(target(b)));
  Object.assign(cellsFile, { recordedAt: day, candidateCommit: about.commit, version, package: { ...cellsFile.package, ...parts[0].package }, githubRun: Number(run), script: { ...cellsFile.script, sha256: sha(path.join(REPO, cellsFile.script.file)) },
    record: 'copied from the mission journals written by the packed `ukit mission verify all test "<command>" --run`, one task per GitHub machine; output is the last line of each run',
    images: { 'node:22-bookworm-slim': 'pulled on the machine', 'node:22-alpine': 'pulled on the machine; `apk add bash` where the command says so' },
    notCovered: ['a Claude Code, Codex or omp session on these platforms: only the commands and files those hosts read were driven', 'speed: nothing here is a timing result', 'Windows, see notRun', 'linux and darwin-x64 on Node 20 or 24'],
    notRun: ['win32-arm64', 'win32-x64'].map((t) => ({ target: t, binary: targets[t].sha256.slice(0, 12), why: 'this script drives the package through a POSIX shell. When this was recorded no Windows job had run on the commit that holds this program; the Windows jobs before it ran older programs' })), runs });
  save(f1, cellsFile);
  const f2 = path.join(EVIDENCE, 'v5-b48-l5-native-ab-current.json'); const now = json(f2); const fresh = Object.fromEntries(['cold', 'warm', 'neighbour'].map((n) => [n, json(at(`${n}.json`))]));
  const c = summarize(fresh.cold.samples); const w = summarize(fresh.warm.samples); const n = summarizeBeside(fresh.neighbour.samples); const wins = (s) => s.medians.native.wallMs < s.medians.js.wallMs && s.nativeLessCpuPairs > s.pairs / 2;
  const loads = Object.values(fresh).flatMap((x) => x.samples.map((s) => s.load));
  Object.assign(now, { date: day, why: 'the program changed after v5-b48-l5-native-ab.json; same driver, same expectations, one run', candidate: { commit: about.commit, package: { ...now.candidate.package, version, sha256: about.package.sha256 }, native: { source: 'installed', sha256: about.native } },
    project: `git archive of ${about.commit.slice(0, 8)} with that package installed, ${fresh.cold.files} indexed files`, host: `${fresh.cold.host}, ${fresh.cold.cpus} CPUs, Node ${fresh.cold.node}; a GitHub machine (run ${run}), 1-minute load ${Math.min(...loads)} to ${Math.max(...loads)}`,
    fresh: { kind: 'live', commands: ['node l5-native-ab.mjs <project> 10', 'node l5-native-ab.mjs <project> 10 refresh-index.mjs --warm', 'node l5-native-ab.mjs <project> 45 build-index.mjs --neighbour'], ...fresh,
      verdicts: { cold: wins(c), warm: wins(w), outcome: c.sameIndex && w.sameIndex && n.sameIndex, neighbour: n.sameJobResult && n.jobMs.native <= n.jobMs.js * 1.1 } }, limits: ['one host and one platform', 'one large project', 'a virtual machine'] });
  save(f2, now); fs.copyFileSync(at('rust-replacement.json'), path.join(EVIDENCE, 'v5-b48-l5-rust-replacement.json'));
  const f3 = path.join(EVIDENCE, 'v5-batch33-closures.json'); const measured = json(at('b33-measured.json')); const text = fs.readFileSync(f3, 'utf8'); const closures = JSON.parse(text); for (const e of closures.entries) if (e.measured?.kind === measured.kind) e.measured = measured;
  fs.writeFileSync(f3, JSON.stringify(closures, null, /^\{\n( +)/.exec(text)[1].length) + (text.endsWith('\n') ? '\n' : ''));
  for (const r of runs) console.log(r.status, r.output); console.log(now.fresh.verdicts, JSON.stringify({ cold: c.medians, warm: w.medians, job: n.jobMs }));
}

if (Number(major) < 20 || (Number(major) === 20 && Number(minor) < 11)) throw new Error('Node 20.11 or later');
if (mode === 'cells') cells(path.resolve(args[0]), path.resolve(args[1]));
else if (mode === 'measure') measure(path.resolve(args[0]), path.resolve(args[1]));
else if (mode === 'merge' && args.length === 2) await merge(path.resolve(args[0]), args[1]);
else { console.error('usage: native-records.mjs cells <package.tgz> <out.json> | measure <package.tgz> <out dir> | merge <dir> <run id>'); process.exit(2); }
