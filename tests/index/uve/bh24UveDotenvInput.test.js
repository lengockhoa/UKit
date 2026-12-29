// @test-size small
import { afterEach, describe, expect, it } from 'vitest';
import { buildGraph, createHasher, evidenceKey, sharedInputs } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { BASIC, makeProject } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { for (const p of projects.splice(0)) p.cleanup(); });

const keyOfTest = (p, file) => { const h = createHasher(p.root); return evidenceKey(file, buildGraph(p.root, p.index()), h, sharedInputs(p.root, h, {})); };

describe('UVE and the .env files git ignores', () => {
  it('gives a test another key when a .env file of its folders appears, changes or goes', () => {
    const p = makeProject(BASIC); projects.push(p);
    const without = keyOfTest(p, 'tests/b.test.js');
    p.write('.env', 'LIMIT=5\n'); const created = keyOfTest(p, 'tests/b.test.js');
    p.write('.env', 'LIMIT=7\n'); const edited = keyOfTest(p, 'tests/b.test.js');
    p.write('tests/.env.local', 'A=1\n'); const nearer = keyOfTest(p, 'tests/b.test.js');

    expect(new Set([without, created, edited, nearer]).size).toBe(4);
  });

  it('keeps the key when only an example or swap file of a folder changes', () => {
    const p = makeProject(BASIC); projects.push(p);
    const without = keyOfTest(p, 'tests/b.test.js');
    p.write('.env.example', 'LIMIT=\n');
    p.write('tests/.env.swp', 'x\n');

    expect(keyOfTest(p, 'tests/b.test.js')).toBe(without);
  });
});
