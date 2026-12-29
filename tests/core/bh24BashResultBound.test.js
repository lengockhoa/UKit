// The limit for one Bash result that is otherwise kept word for word (27 cases, unit).
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  boundBashResult, boundText, isFollowUp, resolveResultLimit,
} from '../../template_project/.claude/ukit/runtime/bash-result-bound.mjs';

const text = (count, at = {}) => `${Array.from({ length: count }, (_, i) => at[i + 1] ?? `const line${i + 1} = compute(${i + 1});`).join('\n')}\n`;
const limited = (value) => resolveResultLimit({ tokenPipeline: { maxResultCharacters: value } });

describe('limit setting', () => {
  it.each([[undefined, 8000], ['9000', 8000], [-1, 8000], [0, 0], [500, 2000], [12000.7, 12000]])('%s gives %s', (value, expected) => {
    expect(limited(value)).toBe(expected);
  });
});

describe('cut text', () => {
  it('head, the printed command and tail give the whole text back', () => {
    const whole = text(500);
    const out = boundText(whole, 8000, '/p/tee/x.log');
    const [marker, from, to] = out.match(/\[UKit cut[^\n]*\n[^\n]*sed -n '(\d+),(\d+)p' \/p\/tee\/x\.log\]\n/);
    const [head, tail] = out.split(marker);
    const middle = `${whole.split('\n').slice(from - 1, to).join('\n')}\n`;
    expect(head + middle + tail).toBe(whole);
    expect(marker).toContain(`cut ${to - from + 1} lines`);
    expect(out.length).toBeLessThanOrEqual(8000);
  });

  it('names error lines of the cut part with their line number', () => {
    const out = boundText(text(500, { 250: 'src/a.js: error TS2304: missing' }), 8000, '/x.log');
    expect(out).toContain('250: src/a.js: error TS2304: missing');
  });

  it('names the files of a patch, not the word error in its code', () => {
    const out = boundText(text(500, { 1: 'diff --git a/a b/a', 250: 'diff --git a/b b/b', 251: '+Error: in the code', 260: 'npm error code ELIFECYCLE' }), 8000, '/x.log');
    expect(out).toContain('250: diff --git a/b b/b');
    expect(out).toContain('260: npm error code ELIFECYCLE');
    expect(out).not.toContain('Error: in the code');
    expect(out).toContain('Above the cut it breaks off in: a/a b/a. Below the cut it goes on in: a/b b/b]');
  });

  it('counts error lines beyond the first twelve', () => {
    const errors = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [200 + i, `Error: number ${i}`]));
    expect(boundText(text(500, errors), 8000, '/x.log')).toContain('first 12 of 30');
  });

  it('names or counts every error line that the list pushes out of the end part', () => {
    const lines = Array.from({ length: 26 }, (_, i) => [475 + i, `Error: ${'e'.repeat(150)} ${i}`]);
    const out = boundText(text(500, Object.fromEntries(lines)), 8000, '/x.log');
    const [, to] = out.match(/sed -n '\d+,(\d+)p'/);
    const cut = lines.filter(([line]) => line <= to).length;
    const listed = out.match(/^\d+: Error: /gm).length;
    expect(cut).toBeGreaterThan(0);
    expect(listed === cut || out.includes(`first ${listed} of ${cut}:`)).toBe(true);
    expect(out.length).toBeLessThanOrEqual(8000);
  });

  it('cuts one JSON record per line only between records', () => {
    const records = Array.from({ length: 400 }, (_, i) => JSON.stringify({ i, text: 'some value of a record' }));
    const out = boundText(`${records.join('\n')}\n`, 8000, '/x.log').split('\n').filter((line) => line.startsWith('{'));
    expect(out.length).toBeLessThan(400);
    expect(out.every((line) => records.includes(line))).toBe(true);
  });

  it('quotes a path with a blank', () => {
    expect(boundText(text(500), 8000, '/my dir/x.log')).toContain("p' '/my dir/x.log']");
  });

  it.each([
    ['a JSON document', JSON.stringify(text(500).split('\n'), null, 1)],
    ['one very long line', 'x'.repeat(20000)],
    ['a text just over the limit', text(500).slice(0, 8900)],
  ])('leaves %s whole', (_name, value) => {
    expect(boundText(value, 8000, '/x.log')).toBeNull();
  });
});

describe('second look', () => {
  const cuts = [{ hash: 'h1', files: ['src/a.js', '/p/src/b.js'] }];
  it.each([
    ["sed -n '10,90p' /p/.ukit/storage/cache/tee/result-1.log", 'h2', true],
    ['cat src/a.js', 'h1', true],
    ["sed -n '10,90p' src/a.js", 'h2', true],
    ['head -200 src/b.js', 'h2', true],
    ["sed -n '10,90p' src/a.js src/new.js", 'h2', false],
    ['cat src/a.js src/new.js', 'h2', false],
  ])('%s with output %s: %s', (command, hash, expected) => {
    expect(isFollowUp(command, hash, cuts)).toBe(expected);
  });
});

describe('storing first', () => {
  let root;
  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bound-')); });
  afterEach(() => fs.rm(root, { recursive: true, force: true }));
  const save = async (file, value) => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, value);
    return Buffer.byteLength(value);
  };
  const bound = (options = {}) => {
    const stdout = text(500);
    return boundBashResult({ session_id: 's', tool_response: { stdout } }, {
      command: 'cat a.js', stdout, exitCode: null, harness: 'claude-code', config: {}, projectRoot: root,
      cacheRoot: path.join(root, 'cache'), store: save, redact: (value) => value, ...options,
    });
  };

  it('cuts when the whole text is on disk', async () => {
    expect(await bound()).toContain('UKit cut');
    const [name] = await fs.readdir(path.join(root, 'cache/tee'));
    expect(await fs.readFile(path.join(root, 'cache/tee', name), 'utf8')).toBe(text(500));
  });

  it.each([
    ['nothing could be stored', { store: async () => 0 }],
    ['only a part was stored', { store: async (file, value) => { await save(file, value.slice(0, 900)); return Buffer.byteLength(value); } }],
    ['the stored copy would hide a secret', { redact: (value) => value.replace('line250', '***') }],
    ['the cut could not be noted', { store: async (file, value) => (file.endsWith('.json') ? 0 : save(file, value)) }],
  ])('leaves the output whole when %s', async (_name, options) => {
    expect(await bound(options)).toBe('');
  });
});
