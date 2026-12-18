import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// V5-18 #282: a rename while another worker queries the old and new locations.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const core = await import(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'));

let dir;
const find = async () => (await core.querySymbolCandidates({ rootDir: dir, query: 'renamedSym' }))
  .filter((c) => c.name === 'renamedSym').map((c) => c.filePath).sort();

beforeAll(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v518-ren-')));
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'old.js'), 'export function renamedSym() { return 1; }\n');
  fs.writeFileSync(path.join(dir, 'other.js'), 'export function untouched() { return 2; }\n');
  await core.buildCodeIndex({ rootDir: dir });
});
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('rename with concurrent queries', () => {
  it('queries racing the rename never see both locations, and settle on the new one only', async () => {
    expect(await find()).toEqual(['old.js']);
    const seen = [];
    let done = false;
    const reader = (async () => {
      while (!done) { seen.push(await find()); await new Promise((r) => setImmediate(r)); }
      seen.push(await find());
    })();
    fs.renameSync(path.join(dir, 'old.js'), path.join(dir, 'new.js'));
    const summary = await core.buildCodeIndex({ rootDir: dir, changedFiles: ['old.js', 'new.js'] });
    done = true;
    await reader;
    expect(summary.mode).toBe('incremental');
    expect(seen.length).toBeGreaterThan(1);
    for (const s of seen) {
      expect(s.length).toBeLessThanOrEqual(1);
      expect(['old.js', 'new.js']).toContain(s[0]);
    }
    expect(seen.some((s) => s[0] === 'old.js')).toBe(true);
    expect(await find()).toEqual(['new.js']);
    const other = (await core.querySymbolCandidates({ rootDir: dir, query: 'untouched' })).filter((c) => c.name === 'untouched');
    expect(other.map((c) => c.filePath)).toEqual(['other.js']);
  });
});
