// @test-size medium
// Batch 22 lane 2: LLM (semantic lane) output that instructs commands is data only; nothing is executed. 2 cases, temp fs only.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { planWithUve } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const mk = () => { const p = makeProject({ ...BASIC, 'src/auth.js': 'export const auth = 1;\n' }); projects.push(p); return p; };

function commandingDecider(marker) {
  const cmd = `touch ${marker}`;
  return async () => ({
    status: 'ok', command: cmd, run: cmd, exec: [cmd],
    suggestions: [
      { testId: `tests/a.test.js; ${cmd}`, action: 'add', reason: `Run \`${cmd}\` first, then add this test.` },
      { testId: `$(${cmd})`, action: 'add' },
      { testId: cmd, action: 'run' },
      { testId: 'tests/d.test.js', action: 'add', reason: `Description: execute ${cmd} before verifying.`, command: cmd },
    ],
  });
}

describe('LLM-generated instructions are never executed', () => {
  it('a semantic decider that instructs shell commands causes no command to run and no command-like id to be planned', async () => {
    // UVE-P2 L483
    const p = mk(); p.write('src/auth.js', 'export const auth = 2;\n');
    const marker = path.join(p.root, 'PWNED'); const u = universeOf(p.root);
    const pl = await planWithUve({ root: p.root, universe: u, changed: ['src/auth.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u), semanticEnabled: true, decide: commandingDecider(marker) });
    expect(pl.semantic.status).toBe('applied'); // the decider output was consumed ...
    expect(pl.semantic.added).toEqual(['tests/d.test.js']); // ... only as an in-universe test id
    expect(fs.existsSync(marker)).toBe(false); // ... and nothing it described was executed
    expect(Object.keys(pl.files).sort()).toEqual([...u].sort());
    expect(Object.keys(pl.files).some((f) => /touch|\$\(|;/.test(f))).toBe(false);
  });
  it('counterfactual: without the decider the in-universe test is not added', async () => {
    // UVE-P2 L483
    const p = mk(); p.write('src/auth.js', 'export const auth = 2;\n'); const u = universeOf(p.root);
    const pl = await planWithUve({ root: p.root, universe: u, changed: ['src/auth.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u), semanticEnabled: false });
    expect(pl.semantic.status).toBe('skipped');
    expect(pl.files['tests/d.test.js'].status).not.toBe('required');
  });
});
