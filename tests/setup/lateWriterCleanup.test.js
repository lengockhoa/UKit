import { spawn } from 'node:child_process';
import fs, { rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { calledFromTest } from './late-writer-cleanup.mjs';

// A child that keeps adding files for a while, like a detached hook that writes its last notes.
const WRITER = `const fs=require('fs'),p=require('path');const end=Date.now()+700;let n=0;
while(Date.now()<end){try{fs.mkdirSync(process.argv[1],{recursive:true});fs.writeFileSync(p.join(process.argv[1],'n'+(n++)),'x')}catch{}}`;

async function withWriter(remove) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-late-writer-'));
  const inner = path.join(base, 'a', 'b');
  const child = spawn(process.execPath, ['-e', WRITER, inner], { stdio: 'ignore' });
  const closed = new Promise((resolve) => { child.once('close', resolve); });
  while (!fs.existsSync(path.join(inner, 'n20'))) await new Promise((resolve) => { setTimeout(resolve, 5); });
  try { await remove(base); } finally { await closed; rmSync(base, { recursive: true, force: true }); }
}

it('a test removing its folder survives a child that is still writing there', async () => {
  await withWriter((base) => rmSync(base, { recursive: true, force: true }));
  await withWriter((base) => rm(base, { recursive: true, force: true }));
});

it('only a removal written in this repo\'s own tests folder counts as one from a test', () => {
  const at = (file) => `Error: caller\n    at rmSync (x)\n    at remove (${file}:3:5)`;
  const here = fileURLToPath(new URL('.', import.meta.url));
  expect(calledFromTest(at(path.join(here, 'a.test.js')))).toBe(true);
  expect(calledFromTest(at(new URL('../release/a.test.js', import.meta.url).href))).toBe(true);
  for (const file of ['/work/shop/tests/product.js', 'D:\\\\work\\\\tests\\\\product.js', path.join(here, '../../node_modules/lib/tests/clean.js'), path.join(here, '../../src/tests/clean.js')]) expect(calledFromTest(at(file)), file).toBe(false);
});

it('other errors and plain removals are passed on unchanged', async () => {
  const missing = path.join(os.tmpdir(), 'ukit-late-writer-missing');
  expect(() => rmSync(missing)).toThrow(/ENOENT/);
  await expect(rm(missing)).rejects.toThrow(/ENOENT/);
});
