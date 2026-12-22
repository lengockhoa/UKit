// A secret written into a memory source must not come back out of any recall lane,
// including when the snippet cut would split it below its own pattern length.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expand, getContextInjection, search } from '../../src/core/memory/retrieval.js';
import { redactText as srcRedact } from '../../src/core/sensitiveValueScanner.js';
import { redactText as runtimeRedact } from '../../template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs';
import { recallForHook, redactRecallDocs } from '../../template_project/.claude/ukit/runtime/memory-recall.mjs';

const BIN = path.resolve(import.meta.dirname, '../../bin/ukit');
const KEY = `sk-${'quokka0fixture'}${'0'.repeat(12)}`;
const PASSWORD = 'password: quokkaFixtureValue0000';

let root;
let home;
const write = async (rel, body) => {
  const abs = path.join(root, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, body);
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'recall-secret-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'recall-secret-home-'));
  await write('package.json', '{"name":"quokka"}');
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

describe('recall never prints a stored secret', () => {
  it('plain `ukit memory recall` masks a key in docs/MEMORY.md and keeps the rest of the note', async () => {
    await write('.ukit/storage/config.json', '{}');
    await write('docs/MEMORY.md', `- quokka gateway config token is ${KEY} for staging\n`);
    const run = spawnSync(process.execPath, [BIN, 'memory', 'recall', 'quokka gateway config'], {
      cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home },
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('quokka gateway config token is [REDACTED:');
    expect(run.stdout).toContain('for staging');
    expect(run.stdout).not.toContain('sk-quokka');
  });

  it('masks a key that straddles the snippet cut in the CLI and hook lanes', async () => {
    const lead = 'quokka gateway config '.padEnd(145, 'x');
    await write('docs/MEMORY.md', `- ${lead} ${KEY}\n`);
    const text = await getContextInjection('quokka gateway config', null, { projectRoot: root, homeDir: home });
    expect(text).toContain('quokka gateway config');
    expect(text).not.toContain('sk-quokka');
    const [hit] = await search('quokka gateway config', 'all', 5, { projectRoot: root, homeDir: home });
    expect(hit.snippet).not.toContain('sk-quokka');
    const hook = await recallForHook({ projectRoot: root, query: 'quokka gateway config' });
    expect(hook.ranked).toHaveLength(1);
    expect(JSON.stringify(hook)).not.toContain('sk-quokka');
  });

  it('masks a record that entered the store without the write guard, in recall and expand', async () => {
    const record = {
      id: 'mem_00000000000a', type: 'project_rule', scope: 'repo', project_id: 'p1', text: `quokka deploy uses ${PASSWORD}`,
      status: 'active', trust_tier: 'verified', provenance: 'manual', created_by: 'user', created_at: 1, revision: 1,
      confidence: 1, evidence: [], supersedes: [], superseded_by: null, valid_from: 1, valid_until: null, meta: {},
    };
    await write('.ukit/storage/memory/v2/records.json', JSON.stringify({ schemaVersion: 2, revision: 1, records: [record] }));
    const opts = { projectRoot: root, homeDir: home };
    const text = await getContextInjection('quokka deploy', 'p1', opts);
    expect(text).toContain('quokka deploy uses [REDACTED:');
    expect(text).not.toContain('quokkaFixtureValue');
    const [hit] = await search('quokka deploy', 'all', 5, { ...opts, projectId: 'p1' });
    const full = await expand(hit.id, { ...opts, projectId: 'p1' });
    expect(full.fullContent).toContain('quokka deploy uses [REDACTED:');
    expect(full.fullContent).not.toContain('quokkaFixtureValue');
  });

  it('honours the gate switch and returns clean items untouched', async () => {
    const clean = { id: 'a', text: 'quokka gateway listens on 8080' };
    const dirty = { id: 'b', text: `token ${KEY}`, content: { rules: [PASSWORD] } };
    const [a, b] = await redactRecallDocs([clean, dirty]);
    expect(a).toBe(clean);
    expect(JSON.stringify(b)).not.toMatch(/sk-quokka|quokkaFixtureValue/);
    expect(dirty.text).toContain(KEY);
    expect(await redactRecallDocs([dirty], { security: { sensitiveDataGate: false } })).toEqual([dirty]);
  });

  it('the runtime and source redactors give the same result', () => {
    for (const sample of [KEY, PASSWORD, 'nothing here', `a ${KEY} b ${PASSWORD} c`, '']) {
      expect(runtimeRedact(sample)).toEqual(srcRedact(sample));
    }
  });
});
