// Sol review stack round-1 bug regressions (advisor context leaks, failure classification). Unit-style, <= 10 cases.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const adv = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-advisor.mjs')).href);

const dirs = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solr1-'))); dirs.push(d); return d; };
const g = (cwd, ...x) => execFileSync('git', x, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
const ctxOf = (root, files = []) => adv.buildAdvisorContext({ projectRoot: root, sessionId: 'default', stage: 'implementation', question: 'q', files });
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('advisor context leaks', () => {
  it('R1-1 subdir project: tracked pkg/.env diff is withheld from the advisor bundle', async () => {
    const top = mk(); g(top, 'init', '-q');
    const pkg = path.join(top, 'pkg'); fs.mkdirSync(pkg);
    fs.writeFileSync(path.join(pkg, '.env'), 'PORT=1\n'); fs.writeFileSync(path.join(pkg, 'a.txt'), 'a\n');
    g(top, 'add', '.'); g(top, '-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
    fs.writeFileSync(path.join(pkg, '.env'), 'PORT=PLAINVALUE777\n');
    const c = await ctxOf(pkg);
    expect(c.text).not.toContain('PLAINVALUE777');
  });

  it('R1-2 --file symlink pointing outside the repo is skipped, not read', async () => {
    const root = mk(); const outside = mk();
    fs.writeFileSync(path.join(outside, 'o.txt'), 'OUTSIDE_CONTENT_42');
    fs.symlinkSync(path.join(outside, 'o.txt'), path.join(root, 'link.txt'));
    const c = await ctxOf(root, ['link.txt']);
    expect(c.text).not.toContain('OUTSIDE_CONTENT_42');
  });

  it('R1-2b --file symlink to a sensitive in-repo file is skipped', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, '.env'), 'PORT=SENSITIVE_PLAIN_9');
    fs.symlinkSync(path.join(root, '.env'), path.join(root, 'notes.txt'));
    const c = await ctxOf(root, ['notes.txt']);
    expect(c.text).not.toContain('SENSITIVE_PLAIN_9');
  });
});

describe('advisor failure reporting', () => {
  it('R1-3 a hex session id containing "401" in the banner does not turn a connection failure into auth', () => {
    expect(adv.classifyFailure('session id: 019a4011-aaaa-bbbb\nERROR: ECONNREFUSED 127.0.0.1')).toBe('connection');
    expect(adv.classifyFailure('workdir: /tmp/x4291\nstream error: socket hang up')).toBe('connection');
  });
  it('R1-3b a real HTTP status still classifies', () => {
    expect(adv.classifyFailure('unexpected status 401 Unauthorized')).toBe('auth');
    expect(adv.classifyFailure('HTTP 429 Too Many Requests')).toBe('quota');
  });
  it('R1-4 failure reason shows the error line, not the first banner line', async () => {
    const root = mk(); g(root, 'init', '-q');
    const spawn = () => {
      const { EventEmitter } = require_events();
      const child = new EventEmitter(); child.stderr = new EventEmitter(); child.pid = 0;
      child.stdin = { on() {}, end() { setImmediate(() => { child.stderr.emit('data', 'Reading prompt from stdin...\nERROR: quota exceeded for model\n'); child.emit('close', 1); }); } };
      child.kill = () => {};
      return child;
    };
    const r = await adv.runAdvise({ projectRoot: root, sessionId: 'sess-r14', stage: 'implementation', question: 'q', spawn, env: {} });
    // V5-07: a classified quota failure is reported as unavailable (never approval), reason line kept.
    expect(r.status).toBe('unavailable');
    expect(r.unavailableReason).toBe('quota');
    expect(r.reason).toContain('quota exceeded');
  });
});

import { EventEmitter } from 'node:events';
function require_events() { return { EventEmitter }; }
