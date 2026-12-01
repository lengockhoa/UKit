import fs from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';

import { buildEnvelope } from '../../src/core/techIntel/evidence.js';
import { writeEnvelope } from '../../src/core/techIntel/store.js';
import { findKnowledge, markStale, promoteClaim, writeBrief } from '../../src/core/techIntel/knowledge.js';
import { tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

const env = (digest = 'd1') => buildEnvelope({
  runId: 'r1', op: 'js-app', target: { relPath: 'dist', digest, kind: 'directory' }, result: { normalized_result: { x: 1 } },
  provider: { reaVersion: '6.7.0', profileId: 'p1' }, cacheHit: false,
});

describe('tech-intel knowledge', () => {
  it('promote then find by relPath+digest+profile', async () => {
    const proj = await mk(), home = await mk(); const e = env(); await writeEnvelope(proj, e);
    const r = await promoteClaim(proj, e, 'bundle uses express', { homeDir: home });
    expect(r.ok).toBe(true);
    const k = await findKnowledge(proj, { relPath: 'dist', digest: 'd1', profileId: e.provider.profileId });
    expect(k.hit).toBe(true);
  });
  it('different digest is not a hit and is reported stale; markStale retires it', async () => {
    const proj = await mk(), home = await mk(); const e = env(); await writeEnvelope(proj, e);
    await promoteClaim(proj, e, 'claim', { homeDir: home });
    const k = await findKnowledge(proj, { relPath: 'dist', digest: 'd2', profileId: e.provider.profileId });
    expect(k.hit).toBe(false); expect(k.stale.length).toBe(1);
    await markStale(proj, k.stale, { homeDir: home });
    expect((await findKnowledge(proj, { relPath: 'dist', digest: 'd2', profileId: e.provider.profileId })).stale.length).toBe(0);
  });
  it('empty claim is refused without throwing', async () => {
    const r = await promoteClaim(await mk(), env(), '   ');
    expect(r.ok).toBe(false); expect(r.code).toBe('knowledge-unavailable');
  });
  it('secret in a claim is redacted before storage', async () => {
    const proj = await mk(), home = await mk(); const e = env(); await writeEnvelope(proj, e);
    await promoteClaim(proj, e, 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD here', { homeDir: home });
    const files = await fs.readdir(proj, { recursive: true });
    for (const f of files) {
      const s = await fs.stat(`${proj}/${f}`).catch(() => null);
      if (s?.isFile()) expect(await fs.readFile(`${proj}/${f}`, 'utf8')).not.toContain('ghp_abcdefgh');
    }
  });
  it('promote without a persisted envelope is refused by the evidence gate (no throw)', async () => {
    const r = await promoteClaim(await mk(), env(), 'claim', { homeDir: await mk() });
    expect(r.ok).toBe(false); expect(r.code).toBe('knowledge-unavailable');
  });
  it('memory failure degrades instead of throwing', async () => {
    const f = `${await mk()}/file`; await fs.writeFile(f, 'x');
    const r = await promoteClaim(f, env(), 'claim');
    expect(r.ok === true || r.code === 'knowledge-unavailable').toBe(true);
  });
  it('findKnowledge on an empty project is a clean miss', async () => {
    expect((await findKnowledge(await mk(), { relPath: 'a', digest: 'x', profileId: 'p' })).hit).toBe(false);
  });
  it('writeBrief writes an untrusted-bannered file', async () => {
    const proj = await mk(); const file = await writeBrief(proj, env(), { claim: 'c' });
    expect((await fs.readFile(file, 'utf8')).toLowerCase()).toContain('untrusted');
  });
});
