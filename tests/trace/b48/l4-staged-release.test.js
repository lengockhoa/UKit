// @test-size heavy
// The shipped staged-release CLI against a stateful registry, with the acknowledgment lost, refused, forged and raced.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, NAME, VERSION, cleanup, readJson, staged } from './l4-release-helpers.mjs';

const expected = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l4-release-expectations.json')).staged;
const steps = (s) => s.ledger().steps;
const publishes = (s) => s.calls('publish').length;
let lost; let lostRun; let refused; let refusedRun; let other; let otherRun; let race; let raceRuns;

beforeAll(async () => {
  lost = staged({ publish: 'lands-then-fails' }); lostRun = lost.run({ UKIT_RELEASE_CONTROLLER: 'run-A' });
  refused = staged({ publish: 'refused' }); refusedRun = refused.run({ UKIT_RELEASE_CONTROLLER: 'run-A' });
  refused.at = refused.ledger(); refused.publishesThen = publishes(refused);
  other = staged({ versions: [VERSION], tags: { next: VERSION }, served: 'sha512-SOMEONE-ELSE' }); otherRun = other.run();
  race = staged({ slow: 1500 });
  raceRuns = await Promise.all([race.start({ UKIT_RELEASE_CONTROLLER: 'run-A' }), race.start({ UKIT_RELEASE_CONTROLLER: 'run-B' })]);
  race.after = race.run({ UKIT_RELEASE_CONTROLLER: 'run-C' });
}, 180_000);
afterAll(cleanup);

describe('staged release: uncertain acknowledgment', () => {
  it('V5-11:391 every outcome equals the expectation committed before the first drive', () => {
    expect({ status: lostRun.status, publishes: publishes(lost), ledger: lost.ledger().status }).toEqual(expected.lostAcknowledgment);
    expect({ status: refusedRun.status, publishes: refused.publishesThen, ledger: refused.at.status }).toEqual(expected.refusedPublish);
    expect({ status: otherRun.status, publishes: publishes(other), ledger: other.ledger().status }).toEqual(expected.otherBytesOnRegistry);
    expect({ publishes: publishes(race), ledger: race.ledger().status }).toEqual(expected.concurrentRuns);
  });
  it('V5-11:181 a publish whose acknowledgment was lost is found on the registry and a replay never publishes again', () => {
    expect(steps(lost)['publish-next']).toMatchObject({ adopted: true, controller: 'run-A' });
    expect(steps(lost)['publish-next'].receipt).toBeTruthy();
    const again = lost.run();
    expect(again.status).toBe(0);
    expect(publishes(lost)).toBe(1);
  });
  it('V5-11:381 an attempt left without any receipt is resolved from the registry by the next run, without a second publication', () => {
    const s = staged(); s.run();
    const l = s.ledger(); // the process died right after npm accepted the upload: only the intent survived
    const { receipt, observation, ...intentOnly } = l.steps['publish-next'];
    fs.writeFileSync(s.ledgerFile, JSON.stringify({ ...l, steps: { 'publish-next': intentOnly } }));
    s.set({ tags: { next: VERSION } });
    const r = s.run({ UKIT_RELEASE_CONTROLLER: 'recovery' });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/already on registry \(unreceipted intent\) - adopting, not republishing/);
    expect(publishes(s)).toBe(1);
    expect(s.state().tags.latest).toBe(VERSION);
  });
  it('V5-11:182 V5-11:146 the intended registry, channel and exact artifact are on disk before npm publish runs', () => {
    const p = refused.at.steps['publish-next']; // npm refused, so only what was written before the call exists
    expect(p).toMatchObject({ channel: 'next', registry: 'http://127.0.0.1:4873/', integrity: 'sha512-LOCAL', sourceCommit: refused.head, artifact: { filename: `fixture-pkg-${VERSION}.tgz`, integrity: 'sha512-LOCAL', shasum: 'ab12', size: 1234, entryCount: 5 } });
    expect(p.intent).toBeTruthy(); expect(p.receipt).toBeUndefined();
    expect(refused.calls('publish')[0]).toEqual(['publish', '--tag', 'next']);
  });
  it('V5-11:146 a resumed release that would reach another registry stops before any effect; the original one continues', () => {
    const s = staged({ installFails: true }); expect(s.run().status).toBe(1);
    const n = s.calls('publish').length + s.calls('dist-tag').length;
    s.set({ installFails: false, registry: 'http://127.0.0.1:9999/' });
    const r = s.run(); expect(r.status).toBe(1);
    expect(r.out).toMatch(/registry changed: this release was started on http:\/\/127\.0\.0\.1:4873\/, npm now resolves http:\/\/127\.0\.0\.1:9999\//);
    expect(s.calls('publish').length + s.calls('dist-tag').length).toBe(n);
    s.set({ registry: 'http://127.0.0.1:4873/' }); expect(s.run().status).toBe(0);
    expect(s.state().tags).toEqual({ next: VERSION, latest: VERSION });
  });
  it('V5-11:184 version, tag, integrity and recorded source are each inspected against the intended artifact', () => {
    const okRelease = staged({ attestation: { provenance: { predicateType: 'https://slsa.dev/provenance/v1' } } }); expect(okRelease.run().status).toBe(0);
    expect(steps(okRelease)['verify-next']).toMatchObject({ integrity: 'sha512-LOCAL', provenance: { gitHead: okRelease.head, attestation: 'https://slsa.dev/provenance/v1', signed: true } });
    const bytes = staged({ served: 'sha512-REBUILT' }); const b = bytes.run();
    expect(b.out).toMatch(/registry integrity sha512-REBUILT is not the intended artifact sha512-LOCAL/);
    const src = staged({ gitHead: 'a'.repeat(40) }); const g = src.run();
    expect(g.out).toMatch(new RegExp(`registry provenance names commit a{40}, this release was built from ${src.head}`));
    const tag = staged({ publish: 'lands-then-fails' }); tag.run(); tag.set({ tags: { next: '9.0.0', latest: VERSION } });
    expect(tag.run().out).toMatch(/dist-tag next is 9\.0\.0, expected 9\.1\.0/);
    for (const s of [bytes, src]) expect(s.state().tags.latest).toBeUndefined();
  });
  it('V5-11:188 a completed release is answered from its receipts without another effect, and the reuse is refused once the registry moved', () => {
    const s = staged(); s.run(); const before = s.calls().length;
    const r = s.run(); expect(r.status).toBe(0);
    const added = s.calls().slice(before);
    expect(added.some((a) => ['publish', 'dist-tag', 'install'].includes(a[0]))).toBe(false);
    s.set({ tags: { next: '9.2.0', latest: '9.2.0' } });
    const moved = s.run(); expect(moved.status).toBe(1);
    expect(moved.out).toMatch(/STOPPED at publish-next: dist-tag next is 9\.2\.0/);
  });
  it('V5-11:190 V5-11:212 the starting run stays the owner of each operation; a run that only finds it landed is named separately', () => {
    const s = staged({ installFails: true }); s.run({ UKIT_RELEASE_CONTROLLER: 'run-A' });
    s.set({ installFails: false }); expect(s.run({ UKIT_RELEASE_CONTROLLER: 'run-B' }).status).toBe(0);
    const l = steps(s);
    expect(l['publish-next'].controller).toBe('run-A');
    expect(l['verify-next']).toMatchObject({ controller: 'run-B', attempts: [{ controller: 'run-A' }] });
  });
  it('V5-11:212 an adopted publication keeps its original controller and records who received it', () => {
    const s = staged({ publish: 'refused' }); s.run({ UKIT_RELEASE_CONTROLLER: 'run-A' });
    s.set({ versions: [VERSION], tags: { next: VERSION }, served: 'sha512-LOCAL' }); // the upload surfaced late
    expect(s.run({ UKIT_RELEASE_CONTROLLER: 'run-B' }).status).toBe(0);
    expect(steps(s)['publish-next']).toMatchObject({ controller: 'run-A', receiptedBy: 'run-B', adopted: true });
    expect(publishes(s)).toBe(1);
  });
  it('V5-11:197 two releases racing on one ledger give one publication; the second is told who is running, then resumes consistently', () => {
    expect(raceRuns.map((r) => r.status).sort()).toEqual([0, 1]);
    const loser = raceRuns.find((r) => r.status === 1);
    expect(loser.out).toMatch(/another release run \(run-[AB], pid \d+\) is working on this ledger; wait for it to finish/);
    expect(publishes(race)).toBe(1);
    expect(race.after.status).toBe(0);
    expect(fs.existsSync(`${race.ledgerFile}.lock`)).toBe(false);
    const dead = staged(); fs.mkdirSync(path.dirname(dead.ledgerFile), { recursive: true });
    fs.writeFileSync(`${dead.ledgerFile}.lock`, JSON.stringify({ pid: 2 ** 30, controller: 'crashed' })); // its process is gone
    expect(dead.run().status).toBe(0);
  });
});

describe('staged release: obligations, scope and recovery', () => {
  it('V5-11:166 V5-11:169 an unproven stage stays open and the next caller is told exactly what is outstanding', () => {
    expect(refusedRun.out).toMatch(/STOPPED at publish-next: npm publish failed \(exit 1\)/);
    expect(refusedRun.out).toMatch(/Điều kiện còn lại \/ bước tiếp: khắc phục lỗi tại publish-next, rồi chạy lại cùng lệnh/);
    expect(refusedRun.out).toMatch(/Kênh: chưa có/);
    refused.set({ publish: 'ok' }); const next = refused.run({ UKIT_RELEASE_CONTROLLER: 'run-B' });
    expect(next.status).toBe(0);
    expect(next.out).toMatch(/state=usable channel=latest integrity=sha512-LOCAL/); // the verified result for the caller after that
  });
  it('V5-11:166 no promotion is ever claimed while the consumer verification is missing', () => {
    const s = staged({ installFails: true }); const r = s.run();
    expect(r.out).toMatch(/đã phát hành lên kênh next, chưa xác minh/);
    expect(s.ledger().steps['verify-next'].receipt).toBeUndefined();
    expect(s.ledger().steps['promote-latest']).toBeUndefined();
    expect(s.calls('dist-tag')).toEqual([]);
  });
  it('V5-11:209 a failing registry consumer stops promotion with the exact failure, and the same command recovers from there', () => {
    const s = staged({ installFails: true }); const r = s.run();
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/STOPPED at verify-next: isolated install of @fixture\/pkg@next failed: npm error consumer install failed/);
    expect(s.state().tags.latest).toBeUndefined();
    s.set({ installFails: false }); const back = s.run();
    expect(back.status).toBe(0); expect(publishes(s)).toBe(1);
    expect(s.ledger().steps['verify-next'].attempts[0].priorFailure ?? s.ledger().steps['verify-next'].attempts[0].failed).toMatch(/consumer install failed/);
  });
  it('V5-11:341 only the tarball selected for publication is accepted; another tarball under the same version is refused', () => {
    expect(otherRun.out).toMatch(/already exists with different integrity \(registry sha512-SOMEONE-ELSE, local sha512-LOCAL\); refusing to publish over it/);
    const s = staged({ publish: 'refused' }); s.run();
    s.set({ versions: [VERSION], tags: { next: VERSION }, served: 'sha512-OTHER' });
    const r = s.run(); expect(r.status).toBe(1);
    expect(r.out).toMatch(/on the registry has integrity sha512-OTHER, this release intended sha512-LOCAL; not adopting it/);
    expect(steps(lost)['verify-next'].integrity).toBe(steps(lost)['publish-next'].integrity);
  });
  it('V5-11:376 V5-11:399 the receipt, the registry result and the requested scope must agree before the release is finalized', () => {
    const s = staged(); s.run(); const l = s.ledger();
    expect(l.status).toBe('usable');
    expect([l.pkg, l.version, l.steps['publish-next'].integrity]).toEqual([NAME, VERSION, s.state().served]);
    expect(s.state().tags).toEqual({ next: VERSION, latest: VERSION });
    const mismatch = staged({ served: 'sha512-DIFF' }); const r = mismatch.run();
    expect(r.status).toBe(1);
    expect(mismatch.ledger().steps['publish-next'].receipt).toBeTruthy(); // npm acknowledged, but the result is not the request
    expect(mismatch.ledger().status).toBe('failed');
    expect(mismatch.calls('dist-tag')).toEqual([]);
  });
  it('V5-11:393 the operation limits are the ledger package and version, the intended registry and the next channel', () => {
    const s = staged({ installFails: true }); s.run();
    fs.writeFileSync(path.join(s.root, 'package.json'), JSON.stringify({ name: NAME, version: '9.2.0' }));
    const v = s.run({}, ['--ledger', s.ledgerFile]); expect(v.status).not.toBe(0);
    expect(v.out).toMatch(/belongs to @fixture\/pkg@9\.1\.0, not @fixture\/pkg@9\.2\.0/);
    fs.writeFileSync(path.join(s.root, 'package.json'), JSON.stringify({ name: '@other/pkg', version: VERSION }));
    expect(s.run().out).toMatch(/belongs to @fixture\/pkg@9\.1\.0, not @other\/pkg@9\.1\.0/);
    expect(publishes(s)).toBe(1);
    expect(s.calls('publish')[0]).toEqual(['publish', '--tag', 'next']);
  });
  it('V5-11:396 the same replay answers differently for each registry input: absent, landed, foreign bytes, moved tag', () => {
    const outcome = (patch) => { const s = staged({ publish: 'refused' }); s.run(); s.set({ publish: 'ok', ...patch }); const r = s.run(); return [r.status, publishes(s), Boolean(s.ledger().steps['publish-next'].adopted)]; };
    expect(outcome({})).toEqual([0, 2, false]); // truly absent: published by the retry
    expect(outcome({ versions: [VERSION], tags: { next: VERSION }, served: 'sha512-LOCAL' })).toEqual([0, 1, true]);
    expect(outcome({ versions: [VERSION], tags: { next: VERSION }, served: 'sha512-X' })).toEqual([1, 1, false]);
    expect(outcome({ versions: [VERSION], tags: { next: '9.0.0' }, served: 'sha512-LOCAL' })).toEqual([1, 1, true]);
  });
  it('V5-11:395 a version already committed to the registry without this release is not published again and its ownership stays open', () => {
    const s = staged({ versions: [VERSION], tags: { next: VERSION, latest: VERSION }, served: 'sha512-LOCAL' }); const r = s.run();
    expect(r.status).toBe(1); expect(publishes(s)).toBe(0);
    expect(r.out).toMatch(/already exists without a ledger intent; refusing to publish over it/);
    expect(r.out).toMatch(/Điều kiện còn lại/);
  });
  it('V5-11:189 the retained change record of reconcile and replay names the requirements and scope it serves', () => {
    const rec = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l4-change-record.json')).changes.find((c) => c.slice === 'release-reconcile');
    const ledger = new Set(readJson(path.join(REPO, 'docs/release/v5-trace/V5-11.json')).requirements.map((r) => `V5-11:${r.id}`));
    expect(rec.requirements).toEqual(expect.arrayContaining(['V5-11:182', 'V5-11:184', 'V5-11:197', 'V5-11:388']));
    for (const id of rec.requirements) expect(ledger.has(id), id).toBe(true);
    expect(rec.scope).toMatch(/Reconcile and replay of one staged release ledger/);
    for (const [file, symbols] of Object.entries(rec.symbols)) { const src = fs.readFileSync(path.join(REPO, file), 'utf8'); for (const x of symbols) expect(src, x).toContain(x); }
  });
});
