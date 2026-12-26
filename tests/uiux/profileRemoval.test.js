import { it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchChrome } from '../../template_project/.claude/ukit/uiux/cdp.mjs';

// A stand-in browser: it ends as soon as its helper process writes into the profile; the helper goes on for another 1.5 seconds,
// then leaves the file "written" next to the browser.
const HELPER = "const fs=require('fs'),d=process.argv[1]+'/Default',end=Date.now()+1500;let n=0;"
  + "while(Date.now()<end){try{fs.mkdirSync(d,{recursive:true});fs.writeFileSync(d+'/f'+(n++%50),'x')}catch{}}fs.writeFileSync(process.argv[2],'')";
const BROWSER = `#!${process.execPath}
const fs = require('node:fs'); const path = require('node:path');
const profile = process.argv.find((a) => a.startsWith('--user-data-dir=')).slice(16);
require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(HELPER)}, profile, path.join(__dirname, 'written')], { detached: true, stdio: 'ignore' }).unref();
setInterval(() => { if (fs.existsSync(path.join(profile, 'Default'))) process.exit(1); }, 5);
`;

it.skipIf(process.platform === 'win32')('a browser helper still writing after the browser ended leaves no profile behind', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-uiux-test-')); const tmp = path.join(base, 'tmp'); const exe = path.join(base, 'browser.cjs');
  try {
    fs.writeFileSync(exe, BROWSER, { mode: 0o755 }); fs.mkdirSync(tmp); vi.stubEnv('TMPDIR', tmp);
    await expect(launchChrome(exe)).rejects.toThrow(/exited early/);
    await vi.waitFor(() => expect(fs.existsSync(path.join(base, 'written'))).toBe(true), { timeout: 15000, interval: 20 });
    expect(fs.readdirSync(tmp)).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(base, { recursive: true, force: true });
  }
}, 40000);
