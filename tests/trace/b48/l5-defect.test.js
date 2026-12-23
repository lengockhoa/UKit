// @test-size heavy
// b48 lane 5: a real crash in an installed project, followed from the entry point that shows it to the one owner of the code.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck } from './l5-cargo.js';
import { commitAll, hostless, mkBase, packPrefix, project, ukit, write } from './l5-installed.js';

const FILES = {
  'package.json': '{"name":"shop","type":"module","bin":{"shop":"bin/shop.js"},"scripts":{"test":"node --test"}}\n', 'yarn.lock': '',
  'src/price.js': 'export function priceLabel(p) {\n  return p.toFixed(2);\n}\n',
  'src/priceFormat.js': 'export const priceFormat = (p) => `~${p}`;\n', // similar name, not the owner
  'src/cart.js': "import { priceLabel } from './price.js';\nexport const lines = (l) => l.map((x) => priceLabel(x));\n",
  'src/invoice.js': "import { priceLabel } from './price.js';\nexport const invoice = (x) => `Total ${priceLabel(x)}`;\n",
  'bin/shop.js': "#!/usr/bin/env node\nimport { lines } from '../src/cart.js';\nimport { invoice } from '../src/invoice.js';\nconst [cmd, v] = process.argv.slice(2);\nconsole.log(cmd === 'invoice' ? invoice(v) : lines([v]).join());\n",
  'tests/price.test.js': "import { test } from 'node:test'; import assert from 'node:assert';\nimport { priceLabel } from '../src/price.js';\ntest('price', () => { assert.equal(priceLabel(2), '2.00'); assert.equal(priceLabel('3'), '3.00'); });\n",
};
let base; let prefix; let root;
beforeAll(() => { base = mkBase('defect'); prefix = packPrefix(base); root = project(base, 'shop', FILES, prefix); commitAll(root); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const node = (...args) => { const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...hostless(), HOME: prefix.env.HOME, CODEX_HOME: prefix.env.CODEX_HOME, CLAUDE_PROJECT_DIR: root } }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const index = (script, ...args) => node(`.claude/ukit/index/${script}.mjs`, ...args).out;
const mission = (...args) => { const r = ukit(prefix, root, ['mission', '--session', 's1', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };

describe('b48 l5: from the crash to the owner', () => {
  it('V5-15:294 the installed lookups name the defect, every entry point it reaches and the one owner, and the project\'s own test policy judges the fix', () => {
    const shop = (cmd) => node('bin/shop.js', cmd, '3'); const crash = shop('invoice'); expect(crash.code).toBe(1);
    // the actual defect, from the real error text; the owner is the module that defines the failing symbol
    const text = `${/TypeError: .*/.exec(crash.out)[0]} ${/at priceLabel/.exec(crash.out)[0]}`;
    const seen = index('triage', text); const suspects = /suspects: (.*)/.exec(seen)[1].split(', ');
    expect(suspects[0]).toBe('src/price.js'); expect(index('query-index', 'priceLabel')).toMatch(/1\. src\/price\.js[^\n]*\n(?:(?!2\. ).*\n)*? +reasons: .*symbol_exact:priceLabel/);
    // the entry points: both callers of the owner, and the command both are reached through
    const callers = (f) => /^callers: (.*)$/m.exec(index('resolve-context', '--target', f, 'callers'))?.[1].split(', ').filter((c) => !c.startsWith('tests/'));
    expect(callers('src/price.js')).toEqual(['src/cart.js', 'src/invoice.js']); for (const c of callers('src/price.js')) expect(callers(c), c).toEqual(['bin/shop.js']);
    // policy: the project uses yarn and its own runner; that is the command UKit recommends and then runs itself
    const command = /^test: (.*)$/m.exec(seen)[1]; expect(command).toBe('yarn test tests/price.test.js');
    expect(mission('capture', 'Fix the crash of `shop invoice 3` in src/price.js.').code).toBe(0);
    const prove = () => mission('verify', 'all', 'test', 'node --test tests/price.test.js', '--run', '--files', callers('src/price.js').concat('src/price.js').join(',')).code;
    const verdict = () => closeCheck({ mission: (_, a) => mission(...a) }, root).verdict;
    // a repair at one entry point leaves the defect, the other entry point and the verdict as they were
    write(root, 'src/invoice.js', FILES['src/invoice.js'].replace('priceLabel(x)}', 'priceLabel(Number(x))}'));
    expect([shop('invoice').out.trim(), shop('list').code, prove(), verdict()]).toEqual(['Total 3.00', 1, 1, 'not-closable']);
    write(root, 'src/invoice.js', FILES['src/invoice.js']);
    // at the owner it repairs all of them
    write(root, 'src/price.js', FILES['src/price.js'].replace('p.toFixed', 'Number(p).toFixed'));
    expect([shop('invoice').out.trim(), shop('list').out.trim(), prove(), verdict()]).toEqual(['Total 3.00', '3.00', 0, 'closable']);
  }, 300_000);
});
