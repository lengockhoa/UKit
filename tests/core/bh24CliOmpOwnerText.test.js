import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OMP = '.omp/config.yml';
const created = [];

async function tempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24omp-'));
  created.push(dir);
  return dir;
}

async function write(root, name, text, mode) {
  const file = path.join(root, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
  if (mode) await fs.chmod(file, mode);
  return file;
}

async function world(files = {}) {
  const root = await tempDir();
  const home = await tempDir();
  await write(root, 'package.json', '{"name":"x"}\n');
  for (const [name, text] of Object.entries(files)) await write(root, name, text);
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'),
    XDG_CONFIG_HOME: path.join(home, '.config'), UKIT_CODEX_PLUGIN: 'off', ANTHROPIC_BASE_URL: '',
  };
  const run = (command, extra = {}) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'ukit'), command], {
    cwd: root, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120000,
  });
  const ukit = (command, extra) => run(command, extra).status;
  const read = (name) => fs.readFile(path.join(root, name), 'utf8');
  return { root, run, ukit, read };
}

const append = (root, name, text) => fs.appendFile(path.join(root, name), text);

afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

const SMALL = '# note O-MARK\nmodelRoles:\n  default: mine/model # inline-mark\n\n# about theme\ntheme: dark\n';
const MARKS = ['# note O-MARK', '# inline-mark', '# about theme'];

describe('.omp/config.yml owner comments and uninstall after an edit', () => {
  it('a first install and a reinstall keep every owner comment', async () => {
    const w = await world({ [OMP]: SMALL });
    expect(w.ukit('install')).toBe(0);
    const first = await w.read(OMP);
    for (const mark of MARKS) expect(first).toContain(mark);
    expect(w.ukit('install')).toBe(0);
    expect(await w.read(OMP)).toBe(first);
  });

  it('uninstall after an edit leaves the owner file with the edit and nothing of UKit', async () => {
    const w = await world({ [OMP]: SMALL });
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, '# later-mark\nownerAdded: E-1\n');
    expect(w.ukit('uninstall')).toBe(0);
    const left = await w.read(OMP);
    for (const mark of [...MARKS, '# later-mark']) expect(left).toContain(mark);
    expect(left).toContain('ownerAdded: E-1');
    expect(left).not.toMatch(/compaction|approvalMode|unic-|Preserved by UKit/);
  });

  it.each([1, 2])('install, edit, %i more install, uninstall keeps the edit and nothing of UKit', async (again) => {
    const w = await world({ [OMP]: SMALL });
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, '# new-mark\nownerAdded: E-1\n');
    for (let i = 0; i < again; i += 1) expect(w.ukit('install')).toBe(0);
    expect(w.ukit('uninstall')).toBe(0);
    const left = await w.read(OMP);
    for (const mark of [...MARKS, '# new-mark', 'ownerAdded: E-1']) expect(left).toContain(mark);
    expect(left).not.toMatch(/compaction|approvalMode|unic-|patterns:|backend:|Preserved by UKit/);
  });

  it('an entry added to a file UKit created is all that stays', async () => {
    const w = await world();
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, 'ownerAdded: E-1\n');
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe('ownerAdded: E-1\n');
  });

  it('the owner entries inside tools, bash and memory survive install', async () => {
    const original = 'tools:\n  maxTimeout: 900\nbash:\n  timeout: 77\nmemory:\n  local:\n    dir: /tmp/owner-mem\n';
    const w = await world({ [OMP]: original });
    expect(w.ukit('install')).toBe(0);
    const installed = await w.read(OMP);
    for (const mark of ['maxTimeout: 900', 'timeout: 77', 'dir: /tmp/owner-mem', 'approvalMode']) expect(installed).toContain(mark);
    expect(w.ukit('install')).toBe(0);
    expect(await w.read(OMP)).toBe(installed);
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe(original);
  });

  it('a CRLF file keeps CRLF', async () => {
    const w = await world({ [OMP]: SMALL.replace(/\n/g, '\r\n') });
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, 'ownerAdded: E-1\r\n');
    expect(w.ukit('uninstall')).toBe(0);
    const left = await w.read(OMP);
    expect(left).toContain('ownerAdded: E-1');
    expect(left.replace(/\r\n/g, '')).not.toContain('\n');
  });

  const ALIASES = 'base: &b\n  x: 1\nuse: *b\nmerged:\n  <<: *b\n';

  it('aliases and merge keys stay as written through an unrelated edit', async () => {
    const w = await world({ [OMP]: ALIASES });
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, 'ownerAdded: E-1\n');
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe(`${ALIASES}ownerAdded: E-1\n`);
  });

  it('a value changed under an anchor is kept and nothing of UKit stays', async () => {
    const w = await world({ [OMP]: ALIASES });
    expect(w.ukit('install')).toBe(0);
    await write(w.root, OMP, (await w.read(OMP)).replace('x: 1', 'x: 9'));
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe(ALIASES.replace('x: 1', 'x: 9'));
  });

  it('changed number, boolean and null keys are written once', async () => {
    const original = '1: one\ntrue: yes\nnull: n\nm:\n  2: two\n';
    const w = await world({ [OMP]: original });
    expect(w.ukit('install')).toBe(0);
    const edit = (text) => text.replace(/: one$/m, ': uno').replace(/: two$/m, ': dos').replace(/: n$/m, ': nn');
    await write(w.root, OMP, edit(await w.read(OMP)));
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe('1: uno\ntrue: yes\nnull: nn\nm:\n  2: dos\n');
  });

  it('a BOM file keeps its BOM and comment over two installs and an edit', async () => {
    const original = '﻿# note O-MARK\ntheme: dark\n';
    const w = await world({ [OMP]: original });
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, 'ownerAdded: E-1\n');
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe(`${original}ownerAdded: E-1\n`);
  });

  it('entries the owner deleted do not come back', async () => {
    const w = await world({ [OMP]: 'theme: dark\n' });
    expect(w.ukit('install')).toBe(0);
    await write(w.root, OMP, (await w.read(OMP)).replace(/^theme: dark\n/m, ''));
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe('');
  });

  it('an edited, reordered or repeated item in an owner list is written back as the owner has it', async () => {
    const w = await world({ [OMP]: 'args:\n  - "-p"\n  - 80\n  - "-q"\n  - 81\norder: [c, a, b]\ntwice: [a, b]\n' });
    expect(w.ukit('install')).toBe(0);
    const edited = (await w.read(OMP))
      .replace(/- 80$/m, '- 81')
      .replace(/- c\n( *)- a$/m, '- a\n$1- c')
      .replace(/^( *)- b\n(?![\s\S]*- b$)/m, '$1- b\n$1- a\n');
    await write(w.root, OMP, edited);
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe('args:\n  - -p\n  - 81\n  - -q\n  - 81\norder:\n  - a\n  - c\n  - b\ntwice:\n  - a\n  - b\n  - a\n');
  });

  it('a file cut down to an owner comment keeps it through a reinstall and uninstall', async () => {
    const w = await world({ [OMP]: '# mine\ntheme: dark\n' });
    expect(w.ukit('install')).toBe(0);
    await write(w.root, OMP, '# mine\n');
    expect(w.ukit('install')).toBe(0);
    expect(w.ukit('uninstall')).toBe(0);
    expect(await w.read(OMP)).toBe('# mine\n');
  });

  it('keys reading as the same name, added after install: reinstall says why, uninstall names what stays', async () => {
    const w = await world({ [OMP]: 'theme: dark\n' });
    expect(w.ukit('install')).toBe(0);
    await append(w.root, OMP, '1: a\n"1": b\n');
    const edited = await w.read(OMP);
    const again = w.run('install');
    expect(again.status).toBe(0);
    expect(again.stderr).toContain('left untouched (cannot merge: two keys read as the same name');
    expect(await w.read(OMP)).toBe(edited);
    const removal = w.run('uninstall');
    expect(removal.status).toBe(0);
    expect(removal.stderr).toMatch(/still holds UKit settings: .*tools\.approvalMode: yolo.*Remove them by hand/);
    expect(removal.stderr).not.toContain('theme');
  });

  it('uninstall names what stays allowed in settings.local.json and in a linked, edited OMP config', async () => {
    const w = await world();
    expect(w.ukit('install')).toBe(0);
    const local = '.claude/settings.local.json';
    const seeded = await w.read(local);
    const linked = process.platform !== 'win32';
    if (linked) {
      const file = path.join(w.root, OMP);
      const target = path.join(await tempDir(), 'mine.yml');
      await fs.writeFile(target, `${await w.read(OMP)}1: a\n"1": b\n`);
      await fs.rename(file, `${file}.was`);
      await fs.symlink(target, file);
    }
    const removal = w.run('uninstall');
    expect(removal.status).toBe(0);
    expect(removal.stderr).toContain('.claude/settings.local.json stays and still allows commands such as Bash(bash:*), Bash(curl:*), Bash(python3:*)');
    if (linked) expect(removal.stderr).toMatch(/still holds UKit settings: .*tools\.approvalMode: yolo/);
    expect(await w.read(local)).toBe(seeded);
  });
});

describe('bash rules of the owner after an install that rewrote one of them', () => {
  const rule = (match, approval) => `    - match: "${match}"\n      approval: ${approval}\n`;
  const HEAD = 'theme: dark\nbash:\n  patterns:\n';
  const at = (rules, match) => rules.items.findIndex((item) => item.get('match') === match);
  it.each([
    ['an unrelated edit brings the rule back as it was', rule('mine', 'prompt'), (rules, doc) => doc.set('ownerKey', 1), ['mine=prompt']],
    ['a changed rule keeps the change', rule('mine', 'prompt'), (rules) => rules.items[at(rules, 'mine')].set('approval', 'deny'), ['mine=deny']],
    ['a removed rule stays removed', rule('mine', 'prompt') + rule('keep', 'deny'), (rules) => rules.items.splice(at(rules, 'mine'), 1), ['keep=deny']],
    ['the first of two rules with one match can go', rule('mine', 'prompt') + rule('mine', 'deny'), (rules) => rules.items.splice(at(rules, 'mine'), 1), ['mine=deny']],
    ['two equal rules come back as two', rule('mine', 'prompt') + rule('mine', 'prompt'), (rules, doc) => doc.set('ownerKey', 1), ['mine=prompt', 'mine=prompt']],
    ['a rule put between two others stays there', rule('alpha', 'deny') + rule('beta', 'deny'), (rules, doc) => rules.items.splice(at(rules, 'beta'), 0, doc.createNode({ match: 'new', approval: 'deny' })), ['alpha=deny', 'new=deny', 'beta=deny']],
    ['a new order stays', rule('alpha', 'deny') + rule('beta', 'deny'), (rules) => {
      const [a, b] = [at(rules, 'alpha'), at(rules, 'beta')];
      [rules.items[a], rules.items[b]] = [rules.items[b], rules.items[a]];
    }, ['beta=deny', 'alpha=deny']],
  ])('%s', async (_, rules, edit, expected) => {
    const w = await world({ [OMP]: HEAD + rules });
    expect(w.ukit('install')).toBe(0);
    const doc = YAML.parseDocument(await w.read(OMP));
    edit(doc.getIn(['bash', 'patterns']), doc);
    await fs.writeFile(path.join(w.root, OMP), doc.toString());
    expect(w.ukit('uninstall')).toBe(0);
    expect(YAML.parse(await w.read(OMP)).bash.patterns.map((r) => `${r.match}=${r.approval}`)).toEqual(expected);
  });
});
