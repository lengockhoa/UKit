// Round 7 regression tests for the template runtime (.claude/ukit/runtime).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const R = '../../template_project/.claude/ukit/runtime/';
const { transition, readState, stateFile } = await import(`${R}rescue/recovery-state.mjs`);
const { scanTranscript } = await import(`${R}rescue/reconstruct.mjs`);
const { extractRequirements } = await import(`${R}mission/classify.mjs`);
const { isVerbatimOutputCommand } = await import(`${R}output-compression.mjs`);
const { buildAdvisorContext } = await import(`${R}sol-advisor.mjs`);

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'r7-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('rescue recovery-state tolerates null persisted fields', () => {
  it('ring:null does not crash transition', async () => {
    const file = stateFile(root);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ state: 'HEALTHY', ring: null, breaker: null, history: null }));
    const r = await transition({ root, from: 'HEALTHY', to: 'PRESSURE', eventId: 'e1' });
    expect(r.ok).toBe(true);
    expect((await readState({ root })).state).toBe('PRESSURE');
  });
});

describe('rescue reconstruct supersede detection', () => {
  const scan = async (text) => {
    const f = path.join(root, 't.jsonl');
    fs.writeFileSync(f, `${JSON.stringify({ type: 'user', message: { content: text }, timestamp: '2026-01-01T00:00:00Z' })}\n`);
    return (await scanTranscript(f)).prompts[0];
  };
  it('Vietnamese diacritic phrase "thay vì" is a supersede', async () => {
    expect((await scan('thay vì login hãy làm signup')).supersedes).toBe(true);
  });
  it('"không cần nữa" is a supersede', async () => {
    expect((await scan('việc này không cần nữa')).supersedes).toBe(true);
  });
  it('English still works and embedded words do not', async () => {
    expect((await scan('Actually, do something else')).supersedes).toBe(true);
    expect((await scan('insteadx of nothing')).supersedes).toBe(false);
  });
});

describe('mission classify FILE_RE', () => {
  it('keeps multi-dot file names whole', () => {
    expect(extractRequirements('Add tests for utils/foo.ts and bar.test.ts').files).toContain('bar.test.ts');
    expect(extractRequirements('update vite.config.js now').files).toContain('vite.config.js');
  });
});

describe('output-compression verbatim wrappers', () => {
  it.each(['sudo cat /etc/hosts', 'time cat f.txt', 'env X=1 cat f.txt', 'command cat f.txt', 'nohup tail -n 5 f'])(
    '%s is a verbatim read', (cmd) => { expect(isVerbatimOutputCommand(cmd)).toBe(true); });
  it('wrapped non-read commands stay compressible', () => {
    expect(isVerbatimOutputCommand('sudo npm test')).toBe(false);
  });
});

describe('sol-advisor sensitive path policy', () => {
  it('withholds .pgpass, .netrc and id_dsa passed via --file', async () => {
    fs.writeFileSync(path.join(root, '.pgpass'), 'db:5432:app:u:Zr8mQ2vLp9xT\n');
    fs.writeFileSync(path.join(root, '.netrc'), 'machine h login b password Zr8mQ2vLp9xT\n');
    fs.writeFileSync(path.join(root, 'id_dsa'), 'plain-Zr8mQ2vLp9xT\n');
    const c = await buildAdvisorContext({ projectRoot: root, sessionId: 's1', stage: 'debugging', question: 'q', files: ['.pgpass', '.netrc', 'id_dsa'], verified: true });
    expect(c.text.includes('Zr8mQ2vLp9xT')).toBe(false);
  });
});
