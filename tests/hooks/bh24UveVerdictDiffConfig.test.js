// The verdict currency check parses git patches: the user's colour or prefix settings must not change its answer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { verdictCurrent } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const made = [];
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('verdictCurrent under user git diff settings', () => {
  for (const [key, value] of [['color.ui', 'always'], ['color.diff', 'always'], ['diff.noprefix', 'true']]) {
    it(`a docs-only move stays recoverable with ${key}=${value}`, () => {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-verdict-'));
      made.push(d);
      const git = (...a) => execFileSync('git', ['-C', d, ...a], { encoding: 'utf8' }).trim();
      const commit = (file, text) => {
        fs.mkdirSync(path.dirname(path.join(d, file)), { recursive: true });
        fs.writeFileSync(path.join(d, file), text);
        git('add', '-A');
        git('commit', '-qm', 'c');
        return git('rev-parse', 'HEAD');
      };
      git('init', '-q');
      git('config', 'user.email', 't@example.invalid');
      git('config', 'user.name', 'T');
      git('config', key, value);
      const baseSha = commit('src/a.js', '1\n');
      const headSha = commit('src/a.js', '2\n');
      commit('docs/n.md', 'x\n');
      expect(verdictCurrent({ headSha, baseSha, patchId: 'f'.repeat(40) }, { cwd: d }).status).toBe('stale-recoverable');
    });
  }
});
