#!/usr/bin/env node
// V5-10 record of one published version: source, package, registry and consumer, each read from its own place, plus what the
// publish gate answers for a missing, rejected, foreign and approved review. Repository tool; publishes nothing.
//   node scripts/e2e/v5-release-provenance.mjs --version 5.2.84 --checkout <tag worktree> --tgz <packed file> --evidence <dir with result.json, receipt-<v>.json, post.log> --consumers <dir> --work <empty dir> --out <file>
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const arg = Object.fromEntries(process.argv.slice(2).map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]] : null)).filter(Boolean));
for (const k of ['version', 'checkout', 'tgz', 'evidence', 'consumers', 'work', 'out']) if (!arg[k]) { console.error(`missing --${k}`); process.exit(2); }
const V = arg.version; const PKG = '@ngockhoale/ukit';
const run = (cmd, args, cwd = arg.work, env = process.env) => execFileSync(cmd, args, { timeout: 180_000, cwd, env, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (...a) => run('git', a, arg.checkout);
const sri = (f) => `sha512-${createHash('sha512').update(fs.readFileSync(f)).digest('base64')}`;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const files = (d, base = d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name), base) : [path.relative(base, path.join(d, e.name)).split(path.sep).join('/')]));
fs.mkdirSync(arg.work, { recursive: true });

// written before anything is looked up
const expected = { tagIsCandidateCommit: true, registryIntegrityEqualsPacked: true, downloadedEqualsPacked: true, packageFilesDifferentFromTag: 0, publishedTimes: 1, guard: { approved: 0, noReview: 'refused', rejected: 'refused', otherCandidate: 'refused' }, installedVersion: V };
fs.writeFileSync(path.join(arg.work, 'expected.json'), JSON.stringify(expected)); const expectedAt = new Date().toISOString();

const result = json(path.join(arg.evidence, 'result.json')); const receiptFile = path.join(arg.evidence, `receipt-${V}.json`); const receipt = json(receiptFile);
const source = { tag: `v${V}`, commit: git('rev-parse', `v${V}^{commit}`), onOrigin: git('ls-remote', 'origin', `refs/tags/v${V}`).split('\t')[0], verified: { gitHead: result.invocation.gitHead, candidate: result.candidate, result: result.result, exitCode: result.exitCode, phases: result.phases.length, minutes: +((Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 60000).toFixed(1) }, review: { verdict: receipt.verdict, candidate: receipt.candidate, model: receipt.reviewer.model, executorModel: receipt.reviewer.executorModel } };

const view = JSON.parse(run('npm', ['view', `${PKG}@${V}`, '--json', 'version', 'dist.integrity', 'dist.shasum', 'dist.fileCount'])); const times = JSON.parse(run('npm', ['view', PKG, 'time', '--json']));
const registry = { version: view.version, integrity: view['dist.integrity'], shasum: view['dist.shasum'], fileCount: view['dist.fileCount'], publishedAt: times[V], publishedTimes: Object.keys(times).filter((v) => v === V).length, latest: run('npm', ['view', PKG, 'version']) };
const dl = path.join(arg.work, 'download'); fs.mkdirSync(dl); run('npm', ['pack', `${PKG}@${V}`, '--silent'], dl); const got = path.join(dl, fs.readdirSync(dl)[0]);
const ex = path.join(arg.work, 'extracted'); fs.mkdirSync(ex); run('tar', ['-xzf', got, '-C', ex]);
const list = files(path.join(ex, 'package')); const inTree = new Set(git('ls-tree', '-r', '--name-only', `v${V}`).split('\n'));
const packed = { integrity: sri(arg.tgz), downloaded: sri(got), files: list.length, notInTag: list.filter((f) => !inTree.has(f)), different: list.filter((f) => inTree.has(f) && sha(fs.readFileSync(path.join(ex, 'package', f))) !== sha(execFileSync('git', ['show', `v${V}:${f}`], { timeout: 180_000, cwd: arg.checkout, maxBuffer: 1 << 28 }))) };

// the gate, on the tagged source, with the real evidence and with three altered copies of the receipt
const guard = (name, change) => {
  const f = path.join(arg.work, `receipt-${name}.json`); const file = change ? (fs.writeFileSync(f, JSON.stringify(change(structuredClone(receipt)))), f) : receiptFile;
  const r = spawnSync(process.execPath, ['scripts/release/publish-guard.mjs', '--verify-result', path.join(arg.evidence, 'result.json'), '--review-receipt', name === 'noReview' ? path.join(arg.work, 'none.json') : file, '--dry-run'], { timeout: 180_000, cwd: arg.checkout, encoding: 'utf8' });
  return { exit: r.status, says: `${r.stdout}${r.stderr}`.split('\n').find((l) => /PASS|not found|verdict|drift/.test(l))?.replaceAll(arg.work, '<work>').slice(0, 220) ?? '' };
};
const gate = { approved: guard('approved'), noReview: guard('noReview'), rejected: guard('rejected', (r) => ({ ...r, verdict: 'CHANGES-REQUESTED' })), otherCandidate: guard('otherCandidate', (r) => ({ ...r, candidate: 'f'.repeat(64) })) };
const decision = json(path.join(arg.checkout, '.ukit/storage/release-guard', `publish-${V}.json`));

const { candidateFingerprint } = await import(path.resolve(arg.checkout, 'scripts/release/candidate-state.mjs'));
const ms = []; for (let i = 0; i < 7; i += 1) { const t = process.hrtime.bigint(); candidateFingerprint(path.resolve(arg.checkout)); ms.push(+(Number(process.hrtime.bigint() - t) / 1e6).toFixed(1)); }

const consumers = Object.fromEntries(['simple', 'spaced', 'fresh'].map((n) => { const c = json(path.join(arg.consumers, `v${V.replaceAll('.', '')}-registry-${n}.json`)); return [n, { ok: c.ok, from: c.from ?? null, latest: c.latest ?? null, platform: c.platform, checks: c.checks.length, failed: c.checks.filter((x) => !x.ok).map((x) => x.name) }]; }));
// the ordinary command of the downloaded package, not of the checkout
const prefix = path.join(arg.work, 'prefix'); const home = path.join(arg.work, 'home'); const proj = path.join(arg.work, 'project'); for (const d of [prefix, home, proj]) fs.mkdirSync(d);
const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), npm_config_prefix: prefix }; run('npm', ['install', '-g', got, '--silent', '--no-audit', '--no-fund'], arg.work, env);
const bin = path.join(prefix, 'bin', 'ukit'); run('git', ['init', '-q'], proj, env); run(bin, ['install', '--tools=all'], proj, env);
const inst = path.join(prefix, 'lib', 'node_modules', '@ngockhoale', 'ukit'); const runner = '.claude/ukit/runtime/mission/closure.mjs'; const h = (f) => (fs.existsSync(f) ? sha(fs.readFileSync(f)) : null);
const installed = { version: run(bin, ['--version'], proj, env).replace(/^ukit /, ''), doctor: spawnSync(bin, ['doctor'], { timeout: 180_000, cwd: proj, env }).status, closureModule: { package: h(path.join(inst, 'template_project', runner)), project: h(path.join(proj, runner)), tag: sha(`${git('show', `v${V}:template_project/${runner}`)}\n`) } };

const out = { kind: 'ukit-v5-10-release-provenance', version: V, origin: 'live registry', platform: `${process.platform}-${process.arch}`, node: process.version, expectedAt, expected, recordedAt: new Date().toISOString(), source, packed, registry, gate, decision: { package: decision.package, version: decision.version, channel: decision.channel, effect: decision.effect, candidate: decision.candidate, gitHead: decision.source.gitHead, verdict: decision.review.verdict }, consumers, installed, postPublish: fs.readFileSync(path.join(arg.evidence, 'post.log'), 'utf8').split('\n').filter((l) => /=|passed/.test(l)).map((l) => l.replace('[release:verify] ', '').trim()), fingerprintMs: ms };
fs.writeFileSync(arg.out, `${JSON.stringify(out, null, 1)}\n`); console.log(JSON.stringify({ gate, packed: { ...packed, notInTag: packed.notInTag.length }, installed, ms }).slice(0, 1800));
