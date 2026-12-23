// @test-size small
// Part 2 section 21: which engine tests asserted a behaviour that later changed on purpose. The record lists every commit since the
// last v4 release that removed an `expect(` line from an engine test, and says whether the behaviour changed or only the wording.
// A changed one names the old and the new expectation: the old must be gone from the file, the new one in it, and the same
// commit (or the one named as `productCommit`) must have changed shipped code. Where the history is available the list itself is recomputed from git.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REC = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l2-outdated-tests.json'), 'utf8'));
const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
const history = git('cat-file', '-e', `${REC.from}^{commit}`).status === 0 && git('cat-file', '-e', `${REC.to}^{commit}`).status === 0 && git('rev-parse', '--is-shallow-repository').stdout?.trim() === 'false';
const changed = REC.edits.filter((e) => e.kind === 'behaviour-changed');

describe('UVE part 2: tests whose asserted behaviour changed', () => {
  it('UVE-P2:L458 each outdated expectation is named with its successor: the old one is gone from the test, the new one is in it', () => {
    expect(changed.length).toBeGreaterThan(5);
    for (const e of changed) {
      const text = (e.now ?? [e.file]).map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n'); // `now`: the file was split later
      expect(text.includes(e.before), `${e.commit} still asserts: ${e.before}`).toBe(false);
      expect(text.includes(e.after), `${e.commit} no longer asserts: ${e.after}`).toBe(true);
      expect(e.why.length).toBeGreaterThan(30);
    }
    for (const e of REC.edits) expect(['behaviour-changed', 'same-behaviour']).toContain(e.kind);
  });
  it.skipIf(!history)('UVE-P2:L458 the record holds every such edit git knows, and each behaviour change came with a change of shipped code', () => {
    const seen = new Set(); let c = ''; let f = '';
    for (const l of git('log', '--format=@@@%h', '--abbrev=8', '--diff-filter=M', '-p', `${REC.from}..${REC.to}`, '--', ...REC.scope).stdout.split('\n')) {
      if (l.startsWith('@@@')) c = l.slice(3, 11); else if (l.startsWith('--- a/')) f = l.slice(6); else if (/^-.*\bexpect\(/.test(l)) seen.add(`${c} ${f}`);
    }
    expect(REC.edits.map((e) => `${e.commit} ${e.file}`).sort()).toEqual([...seen].sort());
    for (const e of changed) {
      const diff = git('show', '--format=', '-U0', e.commit, '--', e.file).stdout.split('\n');
      expect(diff.some((l) => l.startsWith('-') && l.includes(e.before)), e.commit).toBe(true); expect(diff.some((l) => l.startsWith('+') && l.includes(e.after)), e.commit).toBe(true);
      expect(git('show', '--format=', '--name-only', e.productCommit ?? e.commit).stdout.split('\n').some((x) => /^(src|native|template_project|template_user)\//.test(x)), e.commit).toBe(true);
    }
  });
});
