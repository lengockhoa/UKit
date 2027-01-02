// Broker authorization: confinement, guards, settings deny/ask rules, owner STOP, denial finality, and read parity.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBroker, loadPermissionRules, resolveConfined, ruleMatches } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { cleanTemp, call, mkProject, writeSettings } from './_helpers.js';

afterEach(cleanTemp);

const mk = (p, extra = {}) => createBroker({ projectRoot: p.root, session: { sessionId: 's1' }, env: p.env, ...extra });
const one = async (b, tool, args) => (await b.dispatch([call(tool, args)]))[0];
const denied = (r) => r.ok === false && r.error.category === 'permission-denied';

describe('broker: confinement', () => {
  it('allows ordinary reads and matches fs.readFileSync (parity)', async () => {
    const p = mkProject({ 'src/a.txt': 'héllo\nworld\n' });
    const r = await one(mk(p), 'read', { path: 'src/a.txt' });
    expect(r.ok).toBe(true);
    expect(r.value.text).toBe(fs.readFileSync(path.join(p.root, 'src/a.txt'), 'utf8'));
    expect(r.value.bytes).toBe(fs.statSync(path.join(p.root, 'src/a.txt')).size);
    expect(r.value.truncated).toBe(false);
  });
  it('denies ../ escapes', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    expect(denied(await one(mk(p), 'read', { path: '../outside.txt' }))).toBe(true);
    expect(denied(await one(mk(p), 'read', { path: 'src/../../etc/hosts' }))).toBe(true);
  });
  it('denies an absolute path outside the project', async () => {
    const p = mkProject();
    const other = mkProject({ 'o.txt': 'secret' });
    expect(denied(await one(mk(p), 'read', { path: path.join(other.root, 'o.txt') }))).toBe(true);
  });
  it('denies a symlink that points outside the project', async () => {
    const p = mkProject();
    const other = mkProject({ 'o.txt': 'secret' });
    fs.symlinkSync(other.root, path.join(p.root, 'link'));
    const r = await one(mk(p), 'read', { path: 'link/o.txt' });
    expect(denied(r)).toBe(true);
    expect(r.error.guidance).toMatch(/do not retry via another tool/);
  });
  it('allows a symlink that stays inside the project', async () => {
    const p = mkProject({ 'real/a.txt': 'in' });
    fs.symlinkSync(path.join(p.root, 'real'), path.join(p.root, 'alias'));
    expect((await one(mk(p), 'read', { path: 'alias/a.txt' })).ok).toBe(true);
  });
  it('resolveConfined reports reasons', () => {
    const p = mkProject();
    expect(resolveConfined(p.root, 'a\0b').reason).toBe('invalid-path');
    expect(resolveConfined(p.root, '../x').reason).toBe('outside-project');
    expect(resolveConfined(p.root, 'new/file.txt').ok).toBe(true);
  });
});

describe('broker: guards', () => {
  it('blocks .env and private key reads', async () => {
    const p = mkProject({ '.env': 'TOKEN=abc', 'deploy/id_rsa': 'KEY', 'keys/server.pem': 'KEY' });
    const b = mk(p);
    for (const f of ['.env', 'deploy/id_rsa', 'keys/server.pem']) expect(denied(await one(b, 'read', { path: f })), f).toBe(true);
  });
  it('never lists or greps credential files found while walking', async () => {
    const p = mkProject({ '.env': 'NEEDLE=1', 'src/a.txt': 'NEEDLE', 'keys/x.pem': 'NEEDLE' });
    const b = mk(p);
    const g = await one(b, 'grep', { pattern: 'NEEDLE' });
    expect(g.ok).toBe(true);
    expect(g.value.matches.map((m) => m.path)).toEqual(['src/a.txt']);
    expect((await one(b, 'glob', { pattern: '**/*' })).value.paths).toEqual(['src/a.txt']);
  });
  it('treats a sensitive-guard ask verdict as denied (cannot prompt inside a program)', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const sensitive = async () => ({ code: 0, stdout: JSON.stringify({ hookSpecificOutput: { permissionDecision: 'ask', permissionDecisionReason: 'needs owner' } }), stderr: '' });
    const r = await one(mk(p, { authorization: { sensitive } }), 'read', { path: 'a.txt' });
    expect(denied(r)).toBe(true);
    expect(r.error.message).toMatch(/sensitive-data-guard/);
  });
  it('treats a sensitive-guard block (exit 2) as denied and a pass as allowed', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    expect(denied(await one(mk(p, { authorization: { sensitive: async () => ({ code: 2, stdout: '', stderr: 'BLOCKED' }) } }), 'read', { path: 'a.txt' }))).toBe(true);
    expect((await one(mk(p, { authorization: { sensitive: async () => ({ code: 0, stdout: '', stderr: '' }) } }), 'read', { path: 'a.txt' })).ok).toBe(true);
  });
  it('fails closed when a guard throws', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    expect(denied(await one(mk(p, { authorization: { sensitive: async () => { throw new Error('boom'); } } }), 'read', { path: 'a.txt' }))).toBe(true);
    expect(denied(await one(mk(p, { authorization: { fileGuard: () => { throw new Error('boom'); } } }), 'read', { path: 'a.txt' }))).toBe(true);
  });
  it('passes the synthetic payload shape to the guards', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const seen = [];
    const b = mk(p, { authorization: { fileGuard: (payload) => { seen.push(['file', payload.tool_name]); return null; }, sensitive: async (ctx) => { seen.push(['sens', ctx.payload.tool_name, typeof ctx.deadlineMs]); return null; } } });
    await one(b, 'read', { path: 'a.txt' });
    await one(b, 'grep', { pattern: 'x' });
    expect(seen).toEqual(expect.arrayContaining([['file', 'Read'], ['sens', 'Read', 'number'], ['file', 'Grep'], ['sens', 'Grep', 'number']]));
  });
});

describe('broker: Claude settings rules', () => {
  it('a project deny rule blocks the equivalent nested tool', async () => {
    const p = mkProject({ 'src/a.txt': 'x', 'docs/b.txt': 'y' });
    writeSettings(p.root, { permissions: { deny: ['Read(./src/**)'] } });
    const b = mk(p);
    expect(denied(await one(b, 'read', { path: 'src/a.txt' }))).toBe(true);
    expect(denied(await one(b, 'stat', { path: 'src/a.txt' }))).toBe(true);
    expect((await one(b, 'read', { path: 'docs/b.txt' })).ok).toBe(true);
  });
  it('settings.local.json and user settings (HOME) are honoured', async () => {
    const p = mkProject({ 'a.txt': 'x', 'b.txt': 'y' });
    writeSettings(p.root, { permissions: { deny: ['Read(./a.txt)'] } }, 'settings.local.json');
    fs.mkdirSync(path.join(p.home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(p.home, '.claude', 'settings.json'), JSON.stringify({ permissions: { deny: ['Read(b.txt)'] } }));
    const b = mk(p);
    expect(denied(await one(b, 'read', { path: 'a.txt' }))).toBe(true);
    expect(denied(await one(b, 'read', { path: 'b.txt' }))).toBe(true);
  });
  it('an ask rule is denied with guidance to use the ordinary tool', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    writeSettings(p.root, { permissions: { ask: ['Read(./a.txt)'] } });
    const r = await one(mk(p), 'read', { path: 'a.txt' });
    expect(denied(r)).toBe(true);
    expect(r.error.guidance).toMatch(/ordinary tool/);
  });
  it('Grep and Glob rules apply to grep and glob', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    writeSettings(p.root, { permissions: { deny: ['Grep', 'Glob'] } });
    const b = mk(p);
    expect(denied(await one(b, 'grep', { pattern: 'x' }))).toBe(true);
    expect(denied(await one(b, 'glob', { pattern: '*' }))).toBe(true);
    expect((await one(b, 'read', { path: 'a.txt' })).ok).toBe(true);
  });
  it('a corrupt settings file fails closed for every call', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    writeSettings(p.root, '{ not json');
    const r = await one(mk(p), 'read', { path: 'a.txt' });
    expect(denied(r)).toBe(true);
    expect(r.error.message).toMatch(/settings/);
    expect(loadPermissionRules(p.root, p.env).error).toMatch(/unparseable/);
  });
  it('a missing settings file is not an error; a non-array deny list is', () => {
    const p = mkProject();
    expect(loadPermissionRules(p.root, p.env)).toMatchObject({ rules: [] });
    writeSettings(p.root, { permissions: { deny: 'Read(x)' } });
    expect(loadPermissionRules(p.root, p.env).error).toMatch(/malformed/);
  });
  it('ruleMatches handles globs, directories, basenames and bare tools', () => {
    const at = (rel) => ({ abs: path.join('/proj', rel), rel });
    expect(ruleMatches('Read(./.env)', 'Read', at('.env'))).toBe(true);
    expect(ruleMatches('Read(./.env)', 'Read', at('a/.env'))).toBe(false);
    expect(ruleMatches('Read(**/*.pem)', 'Read', at('a/b/k.pem'))).toBe(true);
    expect(ruleMatches('Read(secrets)', 'Read', at('secrets/x.txt'))).toBe(true);
    expect(ruleMatches('Read(*.key)', 'Read', at('deep/dir/a.key'))).toBe(true);
    expect(ruleMatches('Read', 'Read', at('anything'))).toBe(true);
    expect(ruleMatches('Read(./x)', 'Grep', at('x'))).toBe(false);
    expect(ruleMatches('Bash(rm:*)', 'Read', at('x'))).toBe(false);
  });
});

describe('broker: owner STOP and denial finality', () => {
  it('owner STOP blocks dispatch for every call in the batch', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const b = mk(p, { authorization: { ownerStop: async () => true } });
    const out = await b.dispatch([call('read', { path: 'a.txt' }), call('stat', { path: 'a.txt' })]);
    expect(out.map((r) => r.error?.category)).toEqual(['owner-stop', 'owner-stop']);
    expect(b.stopped()).toBe(true);
    expect((await one(b, 'read', { path: 'a.txt' })).error.category).toBe('owner-stop'); // stays stopped
    expect(b.summary().completedOps).toEqual([]);
  });
  it('honours a real route-state STOP record', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const dir = path.join(p.root, '.ukit', 'storage', 'cache', 'route-state');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 's1.json'), JSON.stringify({ sessionId: 's1', ownerControl: { kind: 'stop', ts: new Date().toISOString(), sessionId: 's1' } }));
    expect((await one(mk(p), 'read', { path: 'a.txt' })).error.category).toBe('owner-stop');
  });
  it('a denied target is not retried through another tool', async () => {
    const p = mkProject({ 'secret.txt': 'x' });
    let n = 0;
    const b = mk(p, { authorization: { fileGuard: (payload) => { n += 1; return payload.tool_input.file_path?.endsWith('secret.txt') && n === 1 ? { action: 'edit', ruleId: 'FG-X' } : null; } } });
    expect(denied(await one(b, 'read', { path: 'secret.txt' }))).toBe(true);
    const again = await one(b, 'stat', { path: 'secret.txt' }); // the guard would now pass, the denial stays final
    expect(denied(again)).toBe(true);
    expect(again.error.message).toMatch(/previously-denied/);
    expect(b.denials().length).toBe(2);
  });
  it('validates arguments before anything else', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const b = mk(p);
    expect((await one(b, 'read', {})).error.category).toBe('invalid-args');
    expect((await one(b, 'read', { path: 'a.txt', extra: 1 })).error.category).toBe('invalid-args');
    expect((await one(b, 'read', { path: 5 })).error.category).toBe('invalid-args');
    expect((await one(b, 'bash', { command: 'ls' })).error.category).toBe('unknown-tool');
  });
  it('journals operations and exposes completed ops with digests', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const events = [];
    const journal = { record: (id, f) => events.push([id, f.state]), close() {} };
    const b = mk(p, { journal });
    await one(b, 'read', { path: 'a.txt' });
    await one(b, 'read', { path: '../x' });
    expect(events.map((e) => e[1])).toEqual(['AUTHORIZED', 'DISPATCHED', 'SUCCEEDED', 'DENIED']);
    const s = b.summary();
    expect(s.completedOps).toHaveLength(1);
    expect(s.completedOps[0]).toMatchObject({ tool: 'read', target: 'a.txt' });
    expect(s.completedOps[0].digest).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('broker: conflicting guard verdicts and guard call counts (654, 655)', () => {
  const counting = (fileVerdict = null, sensVerdict = null) => {
    const n = { file: 0, sens: 0 };
    return { n, authorization: { fileGuard: () => { n.file += 1; if (fileVerdict instanceof Error) throw fileVerdict; return fileVerdict; }, sensitive: async () => { n.sens += 1; if (sensVerdict instanceof Error) throw sensVerdict; return sensVerdict; } } };
  };
  it('file guard allows + settings deny -> denied', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    writeSettings(p.root, { permissions: { deny: ['Read(./a.txt)'] } });
    const g = counting(null, null);
    const r = await one(mk(p, { authorization: g.authorization }), 'read', { path: 'a.txt' });
    expect(denied(r)).toBe(true);
  });
  it('file guard denies + settings allow -> denied (the strictest verdict wins)', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    writeSettings(p.root, { permissions: { allow: ['Read(./a.txt)'] } });
    const g = counting({ code: 2, stdout: '', stderr: 'BLOCKED by guard' });
    const r = await one(mk(p, { authorization: g.authorization }), 'read', { path: 'a.txt' });
    expect(denied(r)).toBe(true);
    expect(r.error.message).toMatch(/file-guard/);
  });
  it('sensitive guard denies while file guard and settings allow -> denied', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    writeSettings(p.root, { permissions: { allow: ['Read(./a.txt)'] } });
    const g = counting(null, { code: 2, stdout: '', stderr: 'BLOCKED' });
    expect(denied(await one(mk(p, { authorization: g.authorization }), 'read', { path: 'a.txt' }))).toBe(true);
  });
  it('guard throwing + settings allow -> denied (fails closed)', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    writeSettings(p.root, { permissions: { allow: ['Read(./a.txt)'] } });
    for (const g of [counting(new Error('boom')), counting(null, new Error('boom'))]) expect(denied(await one(mk(p, { authorization: g.authorization }), 'read', { path: 'a.txt' }))).toBe(true);
  });
  it('each guard is consulted exactly once per target of an operation (no duplicate calls) for read, stat and writeFile', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    for (const [tool, args] of [['read', { path: 'a.txt' }], ['stat', { path: 'a.txt' }], ['writeFile', { path: 'w.txt', content: 'w' }]]) {
      const g = counting();
      expect((await one(mk(p, { authorization: g.authorization, config: { writes: true } }), tool, args)).ok, tool).toBe(true);
      expect(g.n, tool).toEqual({ file: 1, sens: 1 });
    }
  });
  it('a walking tool consults the sensitive guard once and the file guard once per distinct path (no path twice)', async () => {
    const p = mkProject({ 'a.txt': 'x', 'b.txt': 'y', 'd/c.txt': 'z' });
    for (const [tool, args] of [['list', { dir: '.' }], ['glob', { pattern: '**/*.txt' }], ['grep', { pattern: 'x|y|z', regex: true }]]) {
      const paths = []; let sens = 0;
      const authorization = { fileGuard: (payload) => { paths.push(payload.tool_input.file_path ?? payload.tool_input.path); return null; }, sensitive: async () => { sens += 1; return null; } };
      expect((await one(mk(p, { authorization }), tool, args)).ok, tool).toBe(true);
      expect(sens, tool).toBe(1);
      expect(new Set(paths).size, tool).toBe(paths.length);
      expect(paths.length, tool).toBeGreaterThan(0);
    }
  });
  it('a batch of N distinct reads consults each guard N times, not more', async () => {
    const p = mkProject({ 'a.txt': 'x', 'b.txt': 'y', 'c.txt': 'z' });
    const g = counting();
    const res = await mk(p, { authorization: g.authorization }).dispatch(['a', 'b', 'c'].map((f) => call('read', { path: `${f}.txt` })));
    expect(res.every((r) => r.ok)).toBe(true);
    expect(g.n).toEqual({ file: 3, sens: 3 });
  });
  it('a denied operation is not re-judged: retrying the same target does not call the guards again', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const g = counting({ code: 2, stdout: '', stderr: 'BLOCKED' });
    const b = mk(p, { authorization: g.authorization });
    await one(b, 'read', { path: 'a.txt' });
    const after = { ...g.n };
    expect(denied(await one(b, 'read', { path: 'a.txt' }))).toBe(true);
    expect(g.n).toEqual(after);
  });
});
