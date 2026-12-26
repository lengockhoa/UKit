import { it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchChrome } from '../../template_project/.claude/ukit/uiux/cdp.mjs';

// A stand-in browser: it ends at once, while a helper process keeps writing into its profile for another 1.5 seconds.
const HELPER = "const fs=require('fs'),d=process.argv[1]+'/Default',end=Date.now()+1500;let n=0;"
  + "while(Date.now()<end){try{fs.mkdirSync(d,{recursive:true});fs.writeFileSync(d+'/f'+(n++%50),'x')}catch{}}";
const BROWSER = `#!${process.execPath}
const profile = process.argv.find((a) => a.startsWith('--user-data-dir=')).slice(16);
require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(HELPER)}, profile], { detached: true, stdio: 'ignore' }).unref();
setTimeout(() => process.exit(1), 300);
`;

it.skipIf(process.platform === 'win32')('a browser helper still writing after the browser ended leaves no profile behind', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-uiux-test-')); const before = process.env.TMPDIR;
  try {
    const exe = path.join(base, 'browser.cjs'); const tmp = path.join(base, 'tmp');
    fs.writeFileSync(exe, BROWSER, { mode: 0o755 }); fs.mkdirSync(tmp); process.env.TMPDIR = tmp;
    await expect(launchChrome(exe)).rejects.toThrow(/exited early/);
    await new Promise((r) => { setTimeout(r, 1700); });
    expect(fs.readdirSync(tmp)).toEqual([]);
  } finally {
    if (before === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = before;
    fs.rmSync(base, { recursive: true, force: true });
  }
}, 30000);
