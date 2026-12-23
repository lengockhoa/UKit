// Lane 1: the written invariants stay tied to tests that exist and run.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const DOC = fs.readFileSync(new URL('../../../docs/design/UVE-INVARIANTS.md', import.meta.url), 'utf8');
const rows = DOC.split('\n').filter((l) => /^\| [A-Z]/.test(l) && !l.startsWith('| Invariant ')).map((l) => l.split('|').map((c) => c.trim()).slice(1, 3));
/** Titles of the cases that run: not skipped, not todo, not alone. */
const titles = (file) => [...fs.readFileSync(new URL(`./${file}.test.js`, import.meta.url), 'utf8').matchAll(/^\s*it(?:\.each\(.*\))?\((['"`])(.*?)\1, /gm)].map((m) => m[2]);

describe('invariants for later releases', () => {
  it('UVE:059 every written invariant names at least one live test, and each name still finds exactly one', () => {
    expect(rows.length).toBeGreaterThanOrEqual(12);
    for (const [what, by] of rows) {
      const refs = [...by.matchAll(/`(l1-[\w-]+): ([^`]+)`/g)].map((m) => [m[1], m[2]]); expect(refs.length, what).toBeGreaterThan(0);
      for (const [file, start] of refs) expect(titles(file).filter((t) => t.startsWith(start)), `${file}: ${start}`).toHaveLength(1);
    }
  });

  it('UVE:059 the decisions that must not be undone silently are among them', () => {
    const all = rows.map((r) => r[0]).join('\n');
    for (const topic of [/release verification runs every test/, /never read as independence/, /every recorded input is identical/, /frozen before the first test/, /neither remove one/, /No secret/, /no server, no container/]) expect(all).toMatch(topic);
  });
});
