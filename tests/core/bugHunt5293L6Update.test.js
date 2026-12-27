import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hasUkitInstalled } from '../../src/core/installedMarkers.js';

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l6-up-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('project markers in the home folder', () => {
  it('ignores the user layer ~/.ukit', () => {
    fs.mkdirSync(path.join(dir, '.ukit'));
    expect(hasUkitInstalled(dir, { homeDir: dir })).toBe(false);
    expect(hasUkitInstalled(dir, { homeDir: path.join(dir, 'other') })).toBe(true);
  });

  it('still refreshes a home folder that has a real install', () => {
    fs.mkdirSync(path.join(dir, '.claude', 'ukit'), { recursive: true });
    expect(hasUkitInstalled(dir, { homeDir: dir })).toBe(true);
  });
});
