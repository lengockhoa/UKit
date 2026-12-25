// @test-size medium
// A host process that dies with a worker running, and the session that reconnects afterwards. The host is a stand-in process named like
// the real one: it runs the hook commands of the installed project itself, so the hooks find it as their real parent process. Cases: 7
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { goalStatus, settleEndedHosts } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { installed } from './_l3-installed.js';

const HOST = `import { spawnSync } from 'node:child_process'; import { createInterface } from 'node:readline';
createInterface({ input: process.stdin }).on('line', (l) => { const { cmds, input } = JSON.parse(l); const out = cmds.map((c) => { const r = spawnSync('sh', ['-c', c], { input, encoding: 'utf8' }); return r.stdout + r.stderr; }).join('\\n'); process.stdout.write(JSON.stringify(out) + '\\n'); });`;
let I; const hosts = [];
function host() {
  fs.writeFileSync(path.join(I.root, 'host.mjs'), HOST);
  const c = spawn(process.execPath, [path.join(I.root, 'host.mjs')], { argv0: 'claude', cwd: I.p, env: I.env, stdio: ['pipe', 'pipe', 'ignore'] }); hosts.push(c);
  let buf = ''; const waits = []; c.stdout.on('data', (d) => { buf += d; let n; while ((n = buf.indexOf('\n')) >= 0) { waits.shift()?.(JSON.parse(buf.slice(0, n))); buf = buf.slice(n + 1); } });
  const event = (session, name, more = {}) => new Promise((resolve) => {
    const cmds = (I.json('.claude/settings.json').hooks[name] || []).filter((h) => !h.matcher || !more.tool_name || new RegExp(`^(?:${h.matcher})$`).test(more.tool_name)).flatMap((h) => h.hooks.map((x) => x.command));
    waits.push(resolve); c.stdin.write(`${JSON.stringify({ cmds, input: JSON.stringify({ session_id: session, cwd: I.p, permission_mode: 'bypassPermissions', hook_event_name: name, ...more }) })}\n`);
  });
  const worker = (s, id, rel, more = {}) => event(s, 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { subagent_type: 'feature-implementer', description: `Edit ${rel}`, prompt: `Edit only ${rel}.` }, ...more });
  const kill = () => new Promise((resolve) => { c.on('exit', resolve); c.kill('SIGKILL'); });
  return { pid: c.pid, event, worker, kill, say: (s, prompt) => event(s, 'UserPromptSubmit', { prompt }) };
}
const journal = () => { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d, { recursive: true }).filter((f) => /events[^/]*\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(d, f), 'utf8').trim().split('\n').map((l) => ({ ...JSON.parse(l), mission: path.dirname(f) }))); };
const running = (s) => goalStatus(I.p, journal().find((e) => e.kind === 'dispatch').mission, journal().find((e) => e.kind === 'dispatch' && e.data.toolUseId === s).sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId);
const ended = (id) => journal().filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id);
const refused = (out) => /"permissionDecision":\s*"deny"/.test(out);

beforeAll(async () => { I = installed({ 'package.json': '{"name":"f","version":"1.0.0","scripts":{"test":"node -e 0"}}\n', ...Object.fromEntries('abcdefg'.split('').map((n) => [`src/${n}.js`, '1;\n'])) }, 'l3-reconnect-'); expect(I.ukit('install').exit).toBe(0); }, 120000);
afterAll(() => { for (const c of hosts) c.kill('SIGKILL'); I?.clean(); });

describe('reconnect after the host ended', { timeout: 90000 }, () => {
  let first; let second; let restored;
  it('V5-04:202 while the earlier host lives, a reconnect keeps its worker, its slot and its file', async () => {
    first = host(); await first.say('S1', 'Change src/a.js and src/b.js with one worker each.');
    expect(refused(await first.worker('S1', 'w1', 'src/a.js'))).toBe(false);
    const rec = journal().find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'w1').data.hostProc;
    expect(rec).toEqual({ pid: first.pid, start: expect.stringMatching(process.platform === 'linux' ? /^proc:.+:\d+$/ : /\d\d:\d\d:\d\d \d{4}$/), status: 'verified' });
    second = host(); expect(await second.event('S1', 'SessionStart', { source: 'resume' })).not.toContain('host ended');
    expect(ended('w1')).toEqual([]); expect(running('w1')).toEqual(['w1']);
    const again = await second.worker('S1', 'w2', 'src/a.js'); expect(refused(again)).toBe(true); expect(again).toContain('running dispatch w1');
  });
  it('V5-04:202 once that host is gone, the reconnect releases the slot and says that the worker will not report', async () => {
    await first.kill(); restored = await second.event('S1', 'SessionStart', { source: 'resume' });
    expect(restored).toMatch(/host ended: 1 worker\(s\).*w1 Edit src\/a\.js \(src\/a\.js\)/); expect(restored).not.toMatch(/await its result/);
    expect(ended('w1').map((e) => [e.data.status, e.data.reason])).toEqual([['killed', 'host-ended']]);
    expect(running('w1')).toEqual([]);
  });
  it('V5-04:202 the released file is claimed again by one new worker of the live host only', async () => {
    expect(refused(await second.worker('S1', 'w3', 'src/a.js'))).toBe(false); expect(refused(await second.worker('S1', 'w4', 'src/a.js'))).toBe(true);
    expect(journal().find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'w3').data.hostProc.pid).toBe(second.pid);
    await second.event('S1', 'SessionStart', { source: 'resume' }); expect(ended('w3')).toEqual([]); // its own live workers stay
  });
  it('V5-04:202 a host that sends no resume event is reconciled before the next claim', async () => {
    const lost = host(); await lost.say('S2', 'Change src/c.js with a worker.'); await lost.worker('S2', 'x1', 'src/c.js'); await lost.kill();
    expect(refused(await second.worker('S2', 'x2', 'src/c.js'))).toBe(false); expect(ended('x1')[0].data.reason).toBe('host-ended');
  });
  it('V5-04:202 a host whose state cannot be proven keeps the claim', async () => {
    const e = journal().find((x) => x.kind === 'dispatch' && x.data.toolUseId === 'w3'); const call = (probe) => settleEndedHosts({ projectRoot: I.p, missionId: e.mission, probe });
    expect(await call(() => ({ exists: null, start: null }))).toEqual([]); expect(await call(() => ({ exists: true, start: null }))).toEqual([]);
    expect(await call((pid) => ({ exists: true, start: pid === e.data.hostProc.pid ? e.data.hostProc.start : 'x' }))).toEqual([]); expect(ended('w3')).toEqual([]);
  });
  it('V5-04:207 a stopped goal stays stopped over the reconnect until the owner resumes it, then counts only live work', async () => {
    const old = host(); await old.say('S3', 'Change src/d.js and src/e.js with one worker each.'); await old.worker('S3', 'y1', 'src/d.js'); await old.say('S3', 'STOP'); await old.kill();
    expect(await second.event('S3', 'SessionStart', { source: 'resume' })).toMatch(/host ended: 1 worker/);
    const early = await second.worker('S3', 'y2', 'src/d.js'); expect(refused(early)).toBe(true); expect(ended('y2')[0].data.reason).toBe('owner-stop');
    await second.say('S3', 'Tiếp tục'); expect(refused(await second.worker('S3', 'y3', 'src/d.js'))).toBe(false);
    expect(running('y1')).toEqual(['y3']);
  });
  it('V5-04:207 the resumed session works under the permission mode it has now, not the one it had before', async () => {
    const input = { subagent_type: 'feature-implementer', description: 'Check the auth tokens', prompt: 'Edit only src/f.js: security-sensitive change of the authentication token check.' };
    const transcript_path = path.join(I.root, 'S4.jsonl'); fs.writeFileSync(transcript_path, '{"type":"user","version":"2.1.332"}\n');
    const call = (h, id, permission_mode) => h.event('S4', 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: input, transcript_path, permission_mode });
    const before = host(); await before.say('S4', 'Change the authentication token check in src/f.js with a worker.');
    expect(await call(before, 'z1', 'bypassPermissions')).toMatch(/"updatedInput":\{[^}]*"effort":"high"/); await before.kill();
    await second.event('S4', 'SessionStart', { source: 'resume', permission_mode: 'plan' }); expect(ended('z1')[0].data.reason).toBe('host-ended');
    expect(await call(second, 'z2', 'plan')).not.toMatch(/"updatedInput"|"permissionDecision"/);
    const kept = journal().filter((e) => e.kind === 'dispatch' && /^z/.test(e.data.toolUseId)).map((e) => e.data.effortApplied.applied); expect(kept).toEqual(['applied-host-input', 'advisory']);
  });
});
