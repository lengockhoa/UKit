// @test-size heavy
// The support digest of memory (ukit memory recall --explain) through the installed command: what it reuses, what it re-checks, what changed it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CHANGE, REPO, at, changed, json, row, world } from './l4-memory-drive.mjs';

const ASK = 'when does the release train leave'; const SRC = 'docs/schedule.md'; let o;
beforeAll(() => {
  const { w, install, close } = world('l4-mdig-'); const p = install('dig'); const m = at(w, p); o = { close, p, m };
  const file = path.join(p, SRC); const text = '# Schedule\nThe release train leaves on Tuesday at nine.\n'; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text);
  o.id = m.approve(`The release train leaves on Tuesday at nine, see ${SRC}`); m.mem('search', ASK);
  const look = () => { const r = m.mem('recall', '--explain', '--json', ASK); const d = JSON.parse(r.out); return { exit: r.exit, d, hit: d.hits.find((h) => h.id === o.id) }; };
  o.first = look(); const t = m.tree(); o.second = look(); o.written = changed(t, m.tree()).filter((f) => !f.startsWith('.ukit/storage/observability/')); // telemetry logs the read
  fs.writeFileSync(file, `${text}Moved to Friday.\n`); o.moved = look(); fs.writeFileSync(file, text); o.back = look(); fs.rmSync(file); o.gone = look();
  fs.writeFileSync(file, text); const mem = path.join(p, 'docs/MEMORY.md'); const was = fs.readFileSync(mem, 'utf8'); fs.writeFileSync(mem, `${was}\n- The release train leaves on Friday at ten. [supersedes: ${o.id}]\n`); o.retired = look(); o.retiredText = m.mem('recall', '--explain', ASK).out;
}, 180_000);
afterAll(() => o?.close());
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' }); const has = (c) => git('cat-file', '-e', `${c}^{commit}`).status === 0;

describe('support digest of memory', () => {
  it('V5-17:219 while the linked source is unchanged the same finding is reused without a write to memory or project files; a changed or deleted source marks it', () => {
    expect(o.first).toMatchObject({ exit: 0, hit: { id: o.id, projectMatch: expect.stringMatching(/^(match|alias)$/), wrongScope: false, validity: null } }); expect(o.second.d).toEqual(o.first.d); expect(o.written).toEqual([]);
    expect(o.moved.hit.validity).toBe('changed'); expect(o.back.hit).toEqual(o.first.hit); expect(o.gone.hit.validity).toBe('missing'); expect(o.moved.hit.source).toEqual(o.first.hit.source); expect(o.first.d.excluded.superseded).toEqual([]);
  });
  it('V5-17:220 the change of the support digest keeps its requirements and scope, matches the real diff and is the behavior seen here', () => {
    const f = 'src/core/memory/recallDiagnose.js'; const [c, ...more] = CHANGE.changes.filter((x) => x.files.includes(f)); expect(more).toEqual([]); expect(c.requirements.length).toBeGreaterThan(0); expect(c.scope.length).toBeGreaterThan(20);
    for (const id of c.requirements) { expect(id).toMatch(/^V5-17:/); expect(row(id).status, id).toBe('done'); expect(row(id).textSha, id).toMatch(/^[a-f0-9]{16}$/); }
    if (has(CHANGE.baseCommit) && has(CHANGE.headCommit)) expect(git('diff', '--name-only', CHANGE.baseCommit, CHANGE.headCommit, '--', f).stdout.trim()).toBe(f);
    expect(json('package.json').files).toContain('src/'); expect(o.retired.d.excluded.superseded).toEqual([expect.objectContaining({ id: o.id, reason: 'project-note' })]); expect(o.retired.hit).toBeUndefined(); expect(o.retiredText).toMatch(new RegExp(`superseded ${o.id} -> \\S+ reason=project-note`));
  });
});
