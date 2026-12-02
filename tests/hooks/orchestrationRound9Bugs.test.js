import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const load = (rel) => import(pathToFileURL(path.join(RT, rel)).href);
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r9-')); dirs.push(d); return d; };

describe('round 9: mission redaction of quoted credential values', () => {
  it('redacts a double-quoted value containing spaces', async () => {
    const { redactText } = await load('mission/redact.mjs');
    const out = redactText('password = "correct horse battery staple"').text;
    expect(out).not.toContain('horse');
    expect(out).toContain('[REDACTED:credential assignment]');
  });
  it('redacts a single-quoted value containing spaces', async () => {
    const { redactText } = await load('mission/redact.mjs');
    expect(redactText("secret: 'my long secret phrase'").text).not.toContain('phrase');
  });
  it('redacts pwd= and passphrase= assignments', async () => {
    const { redactText } = await load('mission/redact.mjs');
    expect(redactText('pwd=hunter22x').text).not.toContain('hunter22x');
    expect(redactText('passphrase: "open sesame now"').text).not.toContain('sesame');
  });
});

describe('round 9: mission drift ignores pure prohibitions', () => {
  it('a prohibition requirement does not raise req-without-task or checkpoint drift', async () => {
    const { detectDrift } = await load('mission/drift.mjs');
    const reqs = { 'R-1': { id: 'R-1', status: 'active', kind: 'prohibition', text: "don't touch the database" } };
    const graph = { state: { reqs, tasks: {}, acs: {} }, tasksForReq: () => [], readySet: () => [], edges: () => [] };
    const codes = detectDrift(graph, { checkpoint: { activeReqIds: [] } }).map((f) => f.code);
    expect(codes).not.toContain('req-without-task');
    expect(codes).not.toContain('req-missing-from-checkpoint');
  });
  it('a real requirement still raises req-without-task', async () => {
    const { detectDrift } = await load('mission/drift.mjs');
    const reqs = { 'R-1': { id: 'R-1', status: 'active', kind: 'requirement', text: 'add a login page' } };
    const graph = { state: { reqs, tasks: {}, acs: {} }, tasksForReq: () => [], readySet: () => [], edges: () => [] };
    expect(detectDrift(graph).map((f) => f.code)).toContain('req-without-task');
  });
});
