// A generated or heavily commented source file used to keep the index refresh on
// CPU for minutes (comment stripping and import matching were quadratic).
import { mkdtempSync, mkdirSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';

const repo = path.resolve(import.meta.dirname, '../../..');
const { stripCommentsStringAware } = await import(path.join(repo, 'template_project/.claude/ukit/index/lib/index-core.mjs'));
const LINES = 1_000_000;

describe('a very large commented source file', () => {
  let root; let refresh; let query; let callers;
  const run = (script, ...args) => spawnSync(process.execPath, [path.join(root, '.claude/ukit/index', script), ...args], {
    cwd: root, encoding: 'utf8', timeout: 40_000, env: { ...process.env, HOME: root, UKIT_NATIVE: '0' },
  });
  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'l4big-'));
    mkdirSync(path.join(root, 'src'));
    cpSync(path.join(repo, 'template_project/.claude/ukit'), path.join(root, '.claude/ukit'), { recursive: true });
    writeFileSync(path.join(root, 'src/huge.js'), `// head\n\n  import { small } from './small.js';\nexport { other } from './small.js';\nexport * from './small.js';\nexport function insideHuge() { return small(); }\n${'// x\n'.repeat(LINES)}`);
    writeFileSync(path.join(root, 'src/small.js'), 'export function small() { return 1; }\nexport const other = 2;\n');
    refresh = run('refresh-index.mjs');
    query = run('query-index.mjs', '--symbol', 'insideHuge');
    callers = run('resolve-context.mjs', '--target', 'src/small.js');
  }, 280_000);

  it('is indexed and answered with the right line instead of keeping the refresh on CPU', () => {
    expect(refresh.status, refresh.stderr).toBe(0);
    expect(query.status, query.stderr).toBe(0);
    expect(query.stdout).toMatch(new RegExp(`insideHuge src/huge\\.js:6\\b`));
  });

  it('keeps its imports and re-exports as dependency edges', () => {
    expect(callers.status, callers.stderr).toBe(0);
    expect(callers.stdout).toContain('src/huge.js');
  });

  it('strips comments but never text inside strings, templates or regular expressions', () => {
    const src = "a/*x*/b // c\n'//s' \"/*d*/\" `//t${1/2}` x = /\\/\\/[/*]/g; y//z";
    expect(stripCommentsStringAware(src)).toBe("ab \n'//s' \"/*d*/\" `//t${1/2}` x = /\\/\\/[/*]/g; y");
  });
});
