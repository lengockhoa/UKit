// A settings file UKit rewrites keeps the owner's CRLF line ends, and one UKit cannot parse is never replaced.
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runDecision } from '../../src/cli/commands/decision.js';
import { runIntel } from '../../src/cli/commands/intel.js';
import { diffInstallPlan } from '../../src/core/diffPlan.js';
import { hostJsonText } from '../../src/core/fileOps.js';
import { allowRoot } from '../../src/core/techIntel/authorize.js';

const BOM = '\uFEFF';
const dirs = [];
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x4-json-'))); dirs.push(d); return d; };
const put = (d, rel, text) => { const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const read = (f) => fs.readFileSync(f, 'utf8');
const loneLf = (text) => (text.match(/(?<!\r)\n/g) ?? []).length;
const crlfJson = (value) => `${JSON.stringify(value, null, 2)}\n`.replace(/\n/g, '\r\n');
const quiet = () => { vi.spyOn(console, 'log').mockImplementation(() => {}); return vi.spyOn(console, 'error').mockImplementation(() => {}); };
const allow = (home, root) => allowRoot(root, { homeDir: home, env: {}, isTTY: true });

it.skipIf(process.platform === 'win32')('ukit decision writes through a linked file and keeps the link', async () => {
  quiet();
  const home = tmp();
  const real = put(tmp(), 'dot.json', '{"mine":1}\n');
  const link = path.join(home, '.ukit/storage/gatewayDecision.json');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(real, link);
  await runDecision({ projectRoot: home, homeDir: home, argv: ['--scheme', 'api-key'] });
  expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
  expect(JSON.parse(read(real))).toMatchObject({ mine: 1, UKIT_DECISION_SCHEME: 'api-key' });
});

it.skipIf(process.platform === 'win32')('a link that leads nowhere is refused by both commands and stays', async () => {
  const error = quiet();
  const home = tmp();
  fs.mkdirSync(path.join(home, '.ukit/storage'), { recursive: true });
  const links = ['.ukit/config.json', '.ukit/storage/gatewayDecision.json'].map((rel) => path.join(home, rel));
  for (const link of links) fs.symlinkSync(path.join(home, 'gone.json'), link);
  expect(await allow(home, tmp())).toMatchObject({ ok: false, code: 'denied:user-config-broken-link' });
  await runDecision({ projectRoot: home, homeDir: home, argv: ['--scheme', 'api-key'] });
  expect(process.exitCode).toBe(1);
  expect(error.mock.calls.flat().join('\n')).toContain('link that leads nowhere');
  for (const link of links) expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
  expect(fs.existsSync(path.join(home, 'gone.json'))).toBe(false);
});

it.skipIf(process.platform === 'win32').each([0o644, 0o600, 0o664])('ukit intel allow keeps mode %o', async (mode) => {
  const home = tmp();
  const f = put(home, '.ukit/config.json', '{"mine":1}\n');
  fs.chmodSync(f, mode);
  expect(await allow(home, tmp())).toMatchObject({ ok: true });
  expect(fs.statSync(f).mode & 0o777).toBe(mode);
});

it('hostJsonText writes the BOM and the line ends of the original', () => {
  expect(hostJsonText('', { a: 1 })).toBe('{\n  "a": 1\n}\n');
  expect(hostJsonText(null, { a: 1 })).toBe('{\n  "a": 1\n}\n');
  expect(hostJsonText(`${BOM}{\r\n}\r\n`, { a: 1 })).toBe(`${BOM}{\r\n  "a": 1\r\n}\r\n`);
});

describe('a CRLF file stays CRLF', () => {
  it('when an install fills in the runtime config', async () => {
    const renderedContent = read(path.resolve(import.meta.dirname, '../../template_project/ukit/storage/config.json')).replace('{{ukit.version}}', '3.4.28');
    const { safePatch, ...older } = JSON.parse(renderedContent);
    const f = put(tmp(), 'config.json', crlfJson({ ...older, mine: 'giữ' }));
    const [entry] = await diffInstallPlan({ entries: [{ id: 'runtime-config', targetPath: f, renderedContent }] });
    expect(JSON.parse(entry.renderedContent)).toMatchObject({ mine: 'giữ', safePatch });
    expect(entry.action).toBe('update');
    expect(loneLf(entry.renderedContent)).toBe(0);
  });

  it('when ukit intel disable changes it', async () => {
    quiet();
    const root = tmp();
    const f = put(root, '.ukit/storage/config.json', crlfJson({ mine: 1 }));
    await runIntel({ projectRoot: root, homeDir: root, argv: ['disable'] });
    expect(JSON.parse(read(f))).toMatchObject({ mine: 1, techIntel: { enabled: false } });
    expect(loneLf(read(f))).toBe(0);
  });

  it('when ukit decision changes it', async () => {
    quiet();
    const home = tmp();
    const f = put(home, '.ukit/storage/gatewayDecision.json', crlfJson({ UKIT_DECISION_API_KEY: 'owner-key-123456' }));
    await runDecision({ projectRoot: home, homeDir: home, argv: ['--scheme', 'api-key'] });
    expect(JSON.parse(read(f))).toMatchObject({ UKIT_DECISION_API_KEY: 'owner-key-123456', UKIT_DECISION_SCHEME: 'api-key' });
    expect(loneLf(read(f))).toBe(0);
  });
});

describe.each([['a trailing comma', '{\n  "mine": "owner-key-123456",\n}\n'], ['an array', '["owner-key-123456"]\n']])('a file with %s is refused and left alone', (_name, body) => {
  it('by ukit intel allow', async () => {
    const home = tmp();
    const f = put(home, '.ukit/config.json', body);
    expect(await allow(home, tmp())).toMatchObject({ ok: false, code: 'denied:user-config-invalid' });
    expect(read(f)).toBe(body);
  });

  it('by ukit decision', async () => {
    const error = quiet();
    const home = tmp();
    const f = put(home, '.ukit/storage/gatewayDecision.json', body);
    await runDecision({ projectRoot: home, homeDir: home, argv: ['--scheme', 'api-key'] });
    expect(read(f)).toBe(body);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls.flat().join('\n')).toContain('Nothing was written');
  });
});

it.each([['missing', null], ['empty', ''], ['only a BOM', BOM]])('ukit intel allow starts a new file when it is %s', async (_name, body) => {
  const home = tmp();
  const root = tmp();
  if (body !== null) put(home, '.ukit/config.json', body);
  expect(await allow(home, root)).toMatchObject({ ok: true });
  expect(JSON.parse(read(path.join(home, '.ukit/config.json')).replace(BOM, '')).techIntel.allowedRoots).toEqual([root]);
});

it.skipIf(process.platform === 'win32')('ukit intel allow keeps a linked config a link', async () => {
  const home = tmp();
  const target = put(home, 'dotfiles/ukit.json', '{"mine":1}');
  fs.mkdirSync(path.join(home, '.ukit'));
  fs.symlinkSync(target, path.join(home, '.ukit/config.json'));
  expect(await allow(home, tmp())).toMatchObject({ ok: true });
  expect(fs.lstatSync(path.join(home, '.ukit/config.json')).isSymbolicLink()).toBe(true);
  expect(JSON.parse(read(target))).toMatchObject({ mine: 1, techIntel: {} });
});
