import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearInterruptedNpmCopies, rollbackGlobalPackage, updateUkit, verifyInstalledPackage } from '../../src/core/update.js';

// npm killed while it replaced the global package leaves `.ukit-<8 chars>` behind; npm then refuses every install.
let root; let scope; let calls;
const PARKED = '.ukit-j87vwOqI';
// Stands in for npm only: refuses while the parked copy exists, as npm's ENOTEMPTY rename does.
const npm = (_cmd, args) => {
  const a = args.join(' ');
  if (/\broot -g\b/.test(a)) return { status: 0, stdout: `${root}\n` };
  calls.push(a);
  return { status: fs.existsSync(path.join(scope, PARKED)) ? 190 : 0, stdout: '' };
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'parked-')); scope = path.join(root, '@ngockhoale'); calls = [];
  fs.mkdirSync(path.join(scope, 'ukit'), { recursive: true }); fs.mkdirSync(path.join(scope, PARKED, 'src'), { recursive: true });
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

describe('global update after an interrupted npm', () => {
  it('update and rollback remove the parked copy and retry once', () => {
    expect(updateUkit({ spawnSync: npm }).status).toBe(0);
    expect(calls).toHaveLength(2);
    fs.mkdirSync(path.join(scope, PARKED)); calls = [];
    expect(rollbackGlobalPackage('5.2.83', { spawnSync: npm })).toEqual({ ok: true, reason: null });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('@ngockhoale/ukit@5.2.83');
  });
  it('a copy that did not stop the new install is removed too, but not beside a package that is not there or is linked', () => {
    // npm was killed after parking the old copy: no package is in the way, so the next install succeeds.
    const parked = () => fs.existsSync(path.join(scope, PARKED));
    const ok = (_c, args) => (/\broot -g\b/.test(args.join(' ')) ? { status: 0, stdout: `${root}\n` } : { status: 1, stdout: '' });
    verifyInstalledPackage({ spawnSync: ok });
    expect(parked()).toBe(true); // nothing was installed: the parked copy may be the only one left
    fs.writeFileSync(path.join(scope, 'ukit', 'package.json'), JSON.stringify({ name: '@ngockhoale/ukit', version: '5.2.85' }));
    fs.renameSync(path.join(scope, 'ukit'), path.join(scope, 'checkout')); fs.symlinkSync(path.join(scope, 'checkout'), path.join(scope, 'ukit'), 'junction');
    verifyInstalledPackage({ spawnSync: ok });
    expect(parked()).toBe(true);
    fs.unlinkSync(path.join(scope, 'ukit')); fs.renameSync(path.join(scope, 'checkout'), path.join(scope, 'ukit'));
    verifyInstalledPackage({ spawnSync: ok });
    expect(fs.readdirSync(scope)).toEqual(['ukit']);
  });
  it('an unrelated npm failure is reported after one attempt', () => {
    fs.rmSync(path.join(scope, PARKED), { recursive: true });
    const failing = (c, args, o) => { const r = npm(c, args, o); return calls.length ? { ...r, status: 1 } : r; };
    expect(() => updateUkit({ spawnSync: failing })).toThrow('exited with code 1');
    expect(calls).toHaveLength(1);
  });
  it('only real parked directories go: the package, other names, links and a linked install stay', () => {
    fs.mkdirSync(path.join(scope, '.ukit-my-own-notes')); fs.mkdirSync(path.join(scope, '.other-j87vwOqI'));
    fs.symlinkSync(path.join(scope, '.ukit-my-own-notes'), path.join(scope, '.ukit-AAAAAAAA'), 'junction');
    expect(clearInterruptedNpmCopies({ spawnSync: npm })).toEqual([PARKED]);
    expect(fs.readdirSync(scope).sort()).toEqual(['.other-j87vwOqI', '.ukit-AAAAAAAA', '.ukit-my-own-notes', 'ukit']);
    fs.mkdirSync(path.join(scope, PARKED)); fs.rmSync(path.join(scope, 'ukit'), { recursive: true });
    fs.symlinkSync(path.join(scope, '.other-j87vwOqI'), path.join(scope, 'ukit'), 'junction');
    expect(clearInterruptedNpmCopies({ spawnSync: npm })).toEqual([]);
    expect(fs.existsSync(path.join(scope, PARKED))).toBe(true);
  });
});
