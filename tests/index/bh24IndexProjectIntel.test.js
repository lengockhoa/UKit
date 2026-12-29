// project-intel reads drafts and snapshots written with CRLF line ends or a BOM.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collect, snapshot, validate, parseDoc } from '../../template_project/.claude/ukit/index/project-intel.mjs';

const doc = ['---', 'doc_type: project-intelligence', 'schema_version: 1.0', 'mode: export', 'status: partial', 'scope: ["src/a"]', '---', '',
  '## PI-01 Overview', 'The function lives in `src/a/x.js:1` and nothing else.', '', '```pi-facts', '{"components":[]}', '```', ''].join('\n');

let root;
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
  return path.join(root, file);
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-pi-'));
  write('src/a/x.js', 'export function x() {}\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('project-intel line ends', () => {
  it.each([['CRLF', doc.replace(/\n/g, '\r\n')], ['a BOM', `﻿${doc}`]])('keeps the front matter of a draft with %s', (_label, text) => {
    const result = snapshot(write('draft.md', text), { root });
    const { meta } = parseDoc(fs.readFileSync(path.join(root, result.file), 'utf8'));
    expect(result.status).toBe('partial');
    expect(meta.mode).toBe('export');
    expect(meta.scope).toEqual(['src/a']);
  });

  it('accepts a snapshot checked out with CRLF', () => {
    const file = path.join(root, snapshot(write('draft.md', doc), { root }).file);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
    expect(validate(file, { root }).code).toBe(0);
  });
});

describe('project-intel in a folder of a git repository', () => {
  it('counts only the changes of that folder, without its own output', () => {
    const git = (...args) => execFileSync('git', ['-c', 'user.email=a@b', '-c', 'user.name=a', ...args], { cwd: root });
    write('other.js', 'o\n');
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'one');
    write('other.js', 'changed outside\n');
    write('src/b.js', 'new\n');
    write('src/docs/project-intelligence/OLD.md', 'own output\n');
    const { dirty } = collect(path.join(root, 'src')).vcs;
    expect(dirty).toMatchObject({ modified: 0, untrackedFiles: ['b.js'] });
  });
});
