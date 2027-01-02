// Unverified session (no host session env var): the owner STOP must still govern it, and it must never write.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { decide } from '../../template_project/.claude/ukit/codemode/policy.mjs';
import { projectSessionIds, stopScopeIds } from '../../template_project/.claude/ukit/codemode/stop-scope.mjs';
import { cleanTemp, call, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const stopFor = (p, id) => {
  const dir = path.join(p.root, '.ukit', 'storage', 'cache', 'route-state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ sessionId: id, ownerControl: { kind: 'stop', ts: new Date().toISOString(), sessionId: id } }));
};
const mk = (p, session, extra = {}) => createBroker({ projectRoot: p.root, session, env: p.env, config: { writes: true }, ...extra });
const one = async (b, tool, args) => (await b.dispatch([call(tool, args)]))[0];
const unverified = { sessionId: 'srv-1-2', verified: false };

describe('unverified session and owner STOP', () => {
  it('an active project STOP addressed to another session stops an unverified one', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    stopFor(p, 'real-session');
    const b = mk(p, unverified);
    expect((await one(b, 'read', { path: 'a.txt' })).error.category).toBe('owner-stop');
    expect(b.stopped()).toBe(true);
  });
  it('a verified session is not stopped by a STOP addressed to someone else', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    stopFor(p, 'real-session');
    expect((await one(mk(p, { sessionId: 's1', verified: true }), 'read', { path: 'a.txt' })).ok).toBe(true);
  });
  it('an unverified session with no STOP still reads', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    expect((await one(mk(p, unverified), 'read', { path: 'a.txt' })).ok).toBe(true);
  });
  it('the injected ownerStop receives every project session id', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    stopFor(p, 'sess-a'); stopFor(p, 'sess-b');
    let seen = [];
    await one(mk(p, unverified, { authorization: { ownerStop: async (_r, ids) => { seen = ids; return false; } } }), 'read', { path: 'a.txt' });
    expect(seen).toEqual(expect.arrayContaining(['srv-1-2', 'sess-a', 'sess-b']));
  });
  it('policy.decide denies an unverified session on a project STOP', async () => {
    const p = mkProject();
    fs.mkdirSync(path.join(p.root, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(p.root, '.ukit/storage/config.json'), JSON.stringify({ codeMode: { enabled: true } }));
    stopFor(p, 'real-session');
    const d = await decide({ projectRoot: p.root, sessionId: 'srv-1-2', sessionVerified: false, tools: [], env: p.env });
    expect(d).toMatchObject({ allow: false, reasons: ['owner-stop'] });
    const v = await decide({ projectRoot: p.root, sessionId: 'srv-1-2', tools: [], env: p.env }); // verified (default): STOP is for another session
    expect(v.allow).toBe(true);
  });
  it('stop-scope helpers: unverified widens, verified does not, unreadable state is ignored', () => {
    const p = mkProject();
    stopFor(p, 'x1');
    fs.writeFileSync(path.join(p.root, '.ukit/storage/cache/route-state/bad.json'), '{oops');
    expect(projectSessionIds(p.root)).toEqual(['x1']);
    expect(stopScopeIds(p.root, ['me', undefined], false).sort()).toEqual(['me', 'x1']);
    expect(stopScopeIds(p.root, ['me'], true)).toEqual(['me']);
    expect(projectSessionIds(path.join(p.root, 'nope'))).toEqual([]);
  });
});

describe('unverified session and writes', () => {
  it('refuses writeFile with guidance to use the ordinary tools', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const r = await one(mk(p, unverified), 'writeFile', { path: 'new.txt', content: 'hi' });
    expect(r.ok).toBe(false);
    expect(r.error.category).toBe('permission-denied');
    expect(r.error.guidance).toMatch(/ordinary tool/);
    expect(fs.existsSync(path.join(p.root, 'new.txt'))).toBe(false);
  });
  it('a verified session still writes', async () => {
    const p = mkProject();
    const r = await one(mk(p, { sessionId: 's1', verified: true }), 'writeFile', { path: 'new.txt', content: 'hi' });
    expect(r.ok).toBe(true);
    expect(fs.readFileSync(path.join(p.root, 'new.txt'), 'utf8')).toBe('hi');
  });
});
