// @test-size large
// The shipped staged release against a real npm registry in this process: real npm publishes the real packed UKit to it,
// installs it from there into an isolated prefix and moves the tags. Only the registry and GitHub's `gh` are local.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO } from './l2-project.mjs';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';

const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const pkg = read(path.join(REPO, 'package.json'));

describe.skipIf(process.platform === 'win32')('UVE part 2: release rehearsal of the real package', () => {
  let dir; let env; let server; let base; let store; let log; let tarball;
  const run = (cmd, args, cwd, extra = {}) => new Promise((ok) => {
    const c = spawn(cmd, args, { cwd, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '';
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (status) => ok({ status, out }));
  });
  // third-party dependencies come from the installed node_modules, packed on request
  const dependency = (name) => {
    const at = path.join(REPO, 'node_modules', name); if (!fs.existsSync(path.join(at, 'package.json'))) return null;
    const file = path.join(dir, `${name.replace('/', '-')}.tgz`); const p = read(path.join(at, 'package.json'));
    if (!fs.existsSync(file)) { const box = fs.mkdtempSync(path.join(dir, 'dep-')); fs.cpSync(at, path.join(box, 'package'), { recursive: true, dereference: true }); execFileSync('tar', ['-czf', file, '-C', box, 'package'], { stdio: 'pipe' }); }
    return { p, bytes: fs.readFileSync(file) };
  };
  const PREVIOUS = '5.0.0'; // the registry already has a predecessor, as the real one does
  const reset = () => { store = { name: pkg.name, versions: { [PREVIOUS]: { name: pkg.name, version: PREVIOUS, dist: { tarball: `${base}/-/tarball/none.tgz` } } }, tags: { latest: PREVIOUS }, files: {} }; log = []; };

  beforeAll(async () => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l2-rehearsal-')));
    server = http.createServer((q, s) => {
      const chunks = []; q.on('data', (d) => chunks.push(d)); q.on('end', () => {
        const url = decodeURIComponent(q.url.split('?')[0]); const body = Buffer.concat(chunks).toString();
        const json = (o, code = 200) => { s.statusCode = code; s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(o)); };
        if (q.method !== 'GET') log.push(`${q.method} ${url}`);
        if (url.startsWith('/-/tarball/')) { const f = url.slice(11); s.end(store.files[f] ?? dependency(f.replace(/\.tgz$/, ''))?.bytes); return; }
        const tag = /^\/-\/package\/(.+)\/dist-tags(?:\/(.+))?$/.exec(url);
        if (tag) { if (q.method === 'PUT') store.tags[tag[2]] = JSON.parse(body); json(q.method === 'GET' ? store.tags : { ok: true }); return; }
        const name = url.slice(1);
        if (q.method === 'PUT') {
          const doc = JSON.parse(body); const [v] = Object.keys(doc.versions); const bytes = Buffer.from(Object.values(doc._attachments)[0].data, 'base64');
          store.files['ukit.tgz'] = bytes; store.versions[v] = { ...doc.versions[v], dist: { ...doc.versions[v].dist, tarball: `${base}/-/tarball/ukit.tgz` } }; store.name = doc.name;
          Object.assign(store.tags, doc['dist-tags']); json({ ok: true }, 201); return;
        }
        if (name === store.name) { json({ name, 'dist-tags': store.tags, versions: store.versions }); return; }
        const d = name === pkg.name ? null : dependency(name);
        if (!d) { json({ error: 'not found' }, 404); return; }
        json({ name, 'dist-tags': { latest: d.p.version }, versions: { [d.p.version]: { ...d.p, dist: { tarball: `${base}/-/tarball/${name}.tgz`, integrity: `sha512-${crypto.createHash('sha512').update(d.bytes).digest('base64')}` } } } });
      });
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${server.address().port}`;
    fs.writeFileSync(path.join(dir, 'npmrc'), `//127.0.0.1:${server.address().port}/:_authToken=${['rehearsal', 'only'].join('-')}\n`);
    const bin = path.join(dir, 'bin'); fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\n[ "$1 $2 $3" = "release view v${pkg.version}" ] && { echo '{"name":"v${pkg.version}","tagName":"v${pkg.version}","isDraft":false}'; exit 0; }\necho '[{"tagName":"v${pkg.version}","isLatest":true,"isDraft":false,"isPrerelease":false}]'\n`, { mode: 0o755 });
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_config_/i.test(k)));
    env = { ...clean, TMPDIR: dir, HOME: path.join(dir, 'home'), CODEX_HOME: path.join(dir, 'home', '.codex'), PATH: `${bin}${path.delimiter}${process.env.PATH}`, npm_config_registry: base, npm_config_userconfig: path.join(dir, 'npmrc'), npm_config_cache: path.join(dir, 'cache'), npm_config_update_notifier: 'false', npm_config_audit: 'false', npm_config_fetch_retries: '0' };
    fs.mkdirSync(env.HOME);
    const p = await run('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', dir], REPO); if (p.status !== 0) throw new Error(p.out);
    tarball = path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('ngockhoale-ukit-')));
  }, 180_000);
  afterAll(async () => { await new Promise((ok) => (server ? server.close(ok) : ok())); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

  // the packed UKit as a git checkout with its tag on an origin; `change` edits it before the commit
  const candidate = (name, change = () => {}, gated = false) => {
    const at = path.join(dir, name); fs.mkdirSync(at); execFileSync('tar', ['-xzf', tarball, '-C', at, '--strip-components', '1']);
    for (const f of ['.npmignore', 'template_project/.npmignore']) fs.copyFileSync(path.join(REPO, f), path.join(at, f)); // decide what is packed, are not packed themselves
    const file = path.join(at, 'package.json'); const p = read(file); if (gated) p.scripts = { prepublishOnly: p.scripts.prepublishOnly }; else delete p.scripts; // the publish guard has its own tests; no owner evidence exists here
    fs.writeFileSync(file, JSON.stringify(p, null, 2)); change(at);
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: at, stdio: 'pipe' });
    git('init', '-q', '--bare', path.join(dir, `${name}.git`)); git('init', '-q'); git('add', '-A', '-f'); git('commit', '-qm', 'c'); git('tag', `v${pkg.version}`);
    git('remote', 'add', 'origin', path.join(dir, `${name}.git`)); git('push', '-q', 'origin', `v${pkg.version}`);
    return at;
  };
  const release = (at, n, extra) => run(process.execPath, [path.join(REPO, 'scripts/release/staged-release.mjs'), '--ledger', path.join(dir, `${n}.json`)], at, extra);

  it('UVE-P2:L590 UVE-P2:L598 UVE-P2:L599 UVE-P2:L600 UVE-P2:L601 UVE-P2:L602 UVE-P2:L603 the real package is published, installed, run and only then promoted', async () => {
    reset(); const at = candidate('good'); const r = await release(at, 'good');
    expect(r.out).toContain('published to next, verified, promoted to latest, verified'); expect(r.status).toBe(0);
    expect(store.name).toBe('@ngockhoale/ukit'); expect(Object.keys(store.versions)).toEqual([PREVIOUS, pkg.version]);
    expect(store.tags).toEqual({ next: pkg.version, latest: pkg.version });
    expect(store.versions[pkg.version]).toMatchObject({ name: '@ngockhoale/ukit', bin: { ukit: 'bin/ukit' }, engines: pkg.engines });
    expect(log.filter((l) => l.startsWith('PUT'))).toEqual(['PUT /@ngockhoale/ukit', 'PUT /-/package/@ngockhoale/ukit/dist-tags/latest']); // one publication
    const names = (file) => execFileSync('tar', ['-tzf', file], { encoding: 'utf8' }).split('\n').sort(); fs.writeFileSync(path.join(dir, 'published.tgz'), store.files['ukit.tgz']);
    expect(names(path.join(dir, 'published.tgz'))).toEqual(names(tarball)); // what was published is the real package
    expect(r.out).toMatch(/integrity\s+= match/);
    const again = await release(at, 'good'); expect(again.status).toBe(0);
    expect(log).toHaveLength(2); // nothing is written twice
  }, 400_000);

  it('UVE-P2:L588 UVE-P2:L589 UVE-P2:L678 with the tag on the origin and a GitHub Release, users still get the old version and the release still fails its own check, until npm serves the new one', async () => {
    reset(); const at = candidate('tag-only');
    const user = async () => { const r = await run('npm', ['view', pkg.name, 'version'], dir); return r.out.trim(); }; // what `ukit update` and `npm install` resolve
    const check = () => run(process.execPath, [path.join(REPO, 'scripts/release/verify-release.mjs'), '--post-publish', '--source-parity'], at);
    expect(execFileSync('git', ['ls-remote', '--tags', 'origin'], { cwd: at, encoding: 'utf8' })).toContain(`refs/tags/v${pkg.version}`);
    expect((await run('gh', ['release', 'view', `v${pkg.version}`], at)).out).toContain(`"tagName":"v${pkg.version}"`);
    const before = await check(); expect(before.status).toBe(1); expect(before.out).toContain(`FAILED: registry version ${PREVIOUS} !== package.json ${pkg.version}`); expect(await user()).toBe(PREVIOUS);
    const r = await release(at, 'tag-only'); expect(r.status, r.out).toBe(0);
    const after = await check(); expect(after.status, after.out).toBe(0); expect(after.out).toContain('All release checks passed'); expect(await user()).toBe(pkg.version);
    const box = path.join(dir, 'user'); fs.mkdirSync(box); const i = await run('npm', ['install', '--prefix', box, '--no-audit', '--no-fund', pkg.name], box); expect(i.status, i.out).toBe(0); // a user, without a source checkout
    const v = await run(process.execPath, [path.join(box, 'node_modules', pkg.name, 'bin/ukit'), '--version'], box); expect(v.status).toBe(0); expect(v.out).toContain(pkg.version);
  }, 400_000);

  const refused = async (name, change, why) => {
    reset(); const r = await release(candidate(name, change), name);
    expect(r.status).toBe(1); expect(r.out).toMatch(why); expect(r.out).toContain('STOPPED at verify-next'); expect(r.out).not.toContain('promoted to latest');
    expect(store.tags).toEqual({ next: pkg.version, latest: PREVIOUS });
  };
  it('UVE-P2:L602 UVE-P2:L608 a package whose command does not start is never promoted, and trying again does not publish again', async () => {
    await refused('broken-src', (at) => fs.appendFileSync(path.join(at, 'bin/ukit'), '\nthrow new Error("broken build");\n'), /ukit command does not report/);
    const again = await release(path.join(dir, 'broken-src'), 'broken-src');
    expect(again.status).toBe(1); expect(log).toEqual(['PUT /@ngockhoale/ukit']);
  }, 200_000);
  it('UVE-P2:L598 a package that does not install is never promoted', () => refused('no-install', (at) => { const f = path.join(at, 'package.json'); fs.writeFileSync(f, JSON.stringify({ ...read(f), dependencies: { 'l2-no-such-package': '1.0.0' } })); }, /isolated install of @ngockhoale\/ukit@next failed/), 200_000);
  it('UVE-P2:L604 UVE-P2:L607 a closed gate or a missing login publishes nothing and is named as the blocker', async () => {
    reset(); const shut = await release(candidate('gated', undefined, true), 'gated');
    expect(shut.status).toBe(1); expect(shut.out).toMatch(/STOPPED at publish-next: npm publish failed \(exit \d+: .*release:publish-guard\] REFUSED/);
    const anon = path.join(dir, 'anon-npmrc'); fs.writeFileSync(anon, '');
    const out = await release(candidate('no-login'), 'no-login', { npm_config_userconfig: anon });
    expect(out.status).toBe(1); expect(out.out).toMatch(/STOPPED at publish-next: npm publish failed \(exit \d+: .*ENEEDAUTH/);
    for (const r of [shut, out]) { expect(r.out).toContain('chưa xác minh'); expect(r.out).not.toMatch(/đã phát hành|published to next/); }
    expect(log).toEqual([]); expect(store.tags).toEqual({ latest: PREVIOUS });
  }, 200_000);
  // What a maintainer has at that point: a verification run and an independent review, both of this very candidate.
  const evidence = (at, { verdict = 'APPROVED', drop = 0, without = '' } = {}) => {
    const fp = candidateFingerprint(at); const sha = (x) => crypto.createHash('sha256').update(x).digest('hex'); const past = (s) => new Date(Date.now() - s * 1000).toISOString();
    const out = path.join(at, '.ukit/storage/release-guard'); fs.mkdirSync(out, { recursive: true });
    const words = `Independent final delta review — ${pkg.name} ${pkg.version}\ncandidate fingerprint: ${fp}\nfinal delta verdict: ${verdict}\n`;
    const sessionId = crypto.randomUUID(); const agentId = 'l2rehearsal01'; const uuid = crypto.randomUUID(); const said = path.join(env.HOME, '.claude/projects/rehearsal', sessionId, 'subagents', `agent-${agentId}.jsonl`); fs.mkdirSync(path.dirname(said), { recursive: true });
    fs.writeFileSync(said, `${JSON.stringify({ type: 'assistant', uuid, sessionId, cwd: at, timestamp: past(30), agentId, message: { role: 'assistant', model: 'unic-opus-review', content: words } })}\n`);
    const phases = releaseSteps.slice(drop).filter((s) => s.label !== without).map((s, i) => ({ label: s.label, pid: 5000 + i, nativeExitCode: 0, signal: null, terminationReason: 'native-exit', elapsedMs: 100, candidateBefore: fp, candidateAfter: fp }));
    const files = { 'result.json': JSON.stringify({ pid: 1, candidate: fp, startedAt: past(120), phases, expectedPhases: phases.length, result: 'passed', exitCode: 0, finishedAt: past(60) }), 'transcript.md': words,
      'receipt.json': JSON.stringify({ schema: 'ukit-release-review-receipt/1', candidate: fp, version: pkg.version, verdict, reviewedAt: past(20), reviewer: { model: 'unic-opus-review', executorModel: 'unic-sonnet-executor' }, findings: { required: [] }, evidence: { transcript: 'transcript.md', transcriptSha256: sha(words), reviewSession: { transcript: said, messageUuid: uuid, host: 'claude-code', contentSha256: sha(words) } } }) };
    for (const [f, x] of Object.entries(files)) fs.writeFileSync(path.join(out, f), x);
    return { UKIT_RELEASE_VERIFY_RESULT: path.join(out, 'result.json'), UKIT_RELEASE_REVIEW_RECEIPT: path.join(out, 'receipt.json') };
  };
  const guarded = (at) => { for (const f of ['publish-guard-core.mjs', 'staged-release-core.mjs', 'candidate-state.mjs', 'release-steps.mjs']) { const to = path.join(at, 'scripts/release', f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(REPO, 'scripts/release', f), to); } };
  it('UVE-P2:L591 the pipeline itself verifies: with its real gate on, the package is published only with a complete verification run and an approving review of that very candidate, then installed, run and promoted', async () => {
    reset(); const at = candidate('verified', guarded, true);
    // The release stops because the package's own gate said no; asked directly, the gate gives the reason npm leaves out.
    const refused = async (name, extra, why) => {
      const r = await release(at, `verified-${name}`, extra); expect(r.status, name).toBe(1); expect(r.out, name).toMatch(/STOPPED at publish-next: npm publish failed .*publish-guard/);
      const g = await run(process.execPath, ['scripts/release/publish-guard.mjs'], at, extra); expect(g.status, name).not.toBe(0); expect(g.out, name).toMatch(why);
    };
    await refused('none', {}, /npm publish stays blocked until a PASSING verify-release run/);
    await refused('short', evidence(at, { drop: 1 }), /REFUSED.*phase/is); await refused('unapproved', evidence(at, { verdict: 'CHANGES-REQUESTED' }), /REFUSED.*CHANGES-REQUESTED/is);
    const proof = evidence(at); const readme = path.join(at, 'README.md'); const was = fs.readFileSync(readme); fs.appendFileSync(readme, '\nedited after the review\n');
    await refused('moved', proof, /REFUSED.*candidate/is); fs.writeFileSync(readme, was);
    expect(log).toEqual([]); expect(store.tags).toEqual({ latest: PREVIOUS });
    const r = await release(at, 'verified', proof); expect(r.out).toContain('published to next, verified, promoted to latest, verified'); expect(r.status).toBe(0);
    expect(store.tags).toEqual({ next: pkg.version, latest: pkg.version });
    const decision = read(path.join(at, '.ukit/storage/release-guard', `publish-${pkg.version}.json`)); expect(decision).toMatchObject({ version: pkg.version, candidate: candidateFingerprint(at), verified: { result: 'passed', phases: releaseSteps.length }, review: { verdict: 'APPROVED' } });
  }, 400_000);
  it('UVE-P2:L447 lean code is part of done: the gate refuses a release whose verification left out the dead-code check, and that check fails on one unused module', async () => {
    const step = releaseSteps.find((s) => /dead-code/i.test(s.label)); expect(step.args.join(' ')).toContain('dead-code:strict');
    const at = candidate('lean', guarded, true); const guard = (extra) => run(process.execPath, ['scripts/release/publish-guard.mjs'], at, extra);
    const without = await guard(evidence(at, { without: step.label })); expect(without.status).not.toBe(0); expect(without.out).toMatch(/REFUSED/); expect(without.out).toContain(step.label);
    const whole = await guard(evidence(at)); expect(whole.status, whole.out).toBe(0);
    const [, script] = /^node (\S+) --strict$/.exec(pkg.scripts['dead-code:strict']); fs.mkdirSync(path.join(at, path.dirname(script)), { recursive: true }); fs.copyFileSync(path.join(REPO, script), path.join(at, script));
    const check = () => run(process.execPath, [script, '--strict'], at); const before = await check();
    fs.writeFileSync(path.join(at, 'src/nobodyNeedsThis.js'), 'export const x = 1;\n'); const after = await check();
    expect(before.out).not.toContain('nobodyNeedsThis'); expect(after.status).toBe(1); expect(after.out).toContain('src/nobodyNeedsThis.js');
  }, 200_000);
  it('UVE-P2:L606 the report calls a native platform verified only when a passing record names it', async () => {
    const targets = Object.keys(read(path.join(REPO, 'prebuilds/manifest.json')).targets); const [proven, failed, ...rest] = targets;
    reset(); const r = await release(candidate('platforms', (at) => {
      const ev = path.join(at, 'docs/release/uve-evidence'); fs.mkdirSync(ev, { recursive: true });
      fs.writeFileSync(path.join(ev, 'a.json'), JSON.stringify({ platform: proven, verdict: 'PASS' })); fs.writeFileSync(path.join(ev, 'b.json'), JSON.stringify({ platform: failed, verdict: 'FAIL' }));
    }, true), 'platforms');
    expect(rest.length).toBeGreaterThan(3); expect(r.out).toContain(`Nền tảng native đã kiểm chứng: ${proven}\n`);
    expect([...r.out.matchAll(/CHƯA kiểm chứng: (\S+)/g)].map((m) => m[1])).toEqual([failed, ...rest]);
  }, 200_000);
  it('UVE-P2:L603 a package with a missing or altered native binary is never promoted', async () => {
    await refused('no-native', (at) => fs.rmSync(path.join(at, 'prebuilds'), { recursive: true }), /prebuilds\/manifest\.json missing/);
    const key = fs.readdirSync(path.join(REPO, 'prebuilds')).find((k) => k.startsWith(`${process.platform}-${process.arch}`));
    await refused('bad-native', (at) => fs.appendFileSync(path.join(at, 'prebuilds', key, 'ukit-native'), 'x'), /no usable native binary/);
  }, 300_000);
});
