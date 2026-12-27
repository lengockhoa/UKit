// The security batch guard reads omp hashline headers: an allowlisted edit passes, any other target is refused.
import { describe, it, expect, afterEach } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeRepo, rm } from './_fixture.js';

const TEMPLATE = path.resolve('template_project/.claude');
const load = (rel) => import(pathToFileURL(path.join(TEMPLATE, rel)).href);

let root;
afterEach(() => { rm(root); });

async function edit(input) {
  const B = await load('ukit/security/batch.mjs');
  root = makeRepo();
  const [one] = B.proposeBatches([{ id: 'F1', file: 'src/routes/user.js', status: 'open' }], { root }).batches;
  const batch = B.saveBatch(root, one);
  B.approveBatch(root, batch.id, { by: 'owner', hash: batch.hash });
  B.startBatch(root, batch.id);
  const { runHook } = await load('hooks/security-batch-guard.mjs');
  return runHook({ payload: { tool_name: 'Edit', tool_input: { input } }, projectRoot: root, env: { CLAUDE_PROJECT_DIR: root } });
}
const wrapped = (body) => `*** Begin Patch\n${body}\n*** End Patch`;
const section = (file, extra = '') => `[${file}#1A2B]\nPUT 1.=1:\n+x${extra}`;

describe('hashline bodies under an active batch', () => {
  it('control: an allowlisted section passes', async () => {
    expect((await edit(wrapped(section('src/routes/user.js')))).code).toBe(0);
  });
  it.each([
    ['a second section', `${section('src/routes/user.js')}\n${section('src/unrelated.js')}`],
    ['a move destination', section('src/routes/user.js', '\nMV src/unrelated.js')],
  ])('%s outside the batch is refused', async (_label, body) => {
    const r = await edit(wrapped(body));
    expect(r.stderr.startsWith('BLOCKED')).toBe(true);
  });
});
