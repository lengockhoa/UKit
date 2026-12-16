// @test-size small
// V5-13 S36 audit: the Sol advisor/review secret-path filter (sol-advisor.mjs sensitivePath) must be a superset of the
// repo predicate src/index/sensitivePath.js — the installed runtime cannot import src/, so this test is the lock.
// Before the fix a .pypirc with a plain-word password (which the content scanner does not detect) reached the advisor
// packet verbatim; notes.txt carrying a plain-word value is the counterfactual proving the scanner lets it through, so
// only the path filter withholds the .pypirc.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isSensitivePath } from '../../src/index/sensitivePath.js';
import { buildAdvisorContext, sensitivePath } from '../../template_project/.claude/ukit/runtime/sol-advisor.mjs';

const CORPUS = [
  '.env', '.env.local', '.env.example', 'app/.env.production', 'cert.pem', 'tls.key', 'a.p12', 'b.pfx', 'release.jks',
  'android/app/upload.keystore', 'credentials', 'credentials.json', 'credential', '.git-credentials', '.npmrc',
  'ci/build.npmrc', '.netrc', '.pypirc', 'id_rsa', 'id_ed25519', 'id_rsa.pub', 'home/.ssh/config', '.ssh/known_hosts',
  '.aws/config', 'x/.gnupg/pubring.kbx', 'win\\.ssh\\id_ecdsa',
  'src/new.js', 'README.md', 'docs/credentials-guide.md', 'src/envelope.js', 'keys/readme.txt', 'ssh/notes.md',
];

describe('Sol sensitivePath covers the repo secret-path predicate', () => {
  it.each(CORPUS.filter((p) => isSensitivePath(p)))('withholds %s', (p) => {
    expect(sensitivePath(p)).toBe(true);
  });
  it.each(['src/new.js', 'README.md', 'docs/guide.md', 'src/envelope.js', 'ssh/notes.md'])('keeps ordinary file %s', (p) => {
    expect(sensitivePath(p)).toBe(false);
  });
});

describe('advisor packet withholds a plain-word secret by path only', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 's36-sol-path-'));
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  put('.pypirc', '[pypi]\nusername = owner\npassword = plainpypiwordvalue\n');
  put('.ssh/config', 'Host prod\n  # passphrase plainsshwordvalue\n');
  put('upload.jks', 'plainjkswordvalue\n');
  put('notes.txt', 'password = plainnoteswordvalue\n');

  it('skips .pypirc/.ssh/.jks while the same-shape notes.txt passes the content scanner', async () => {
    const ctx = await buildAdvisorContext({ projectRoot: root, sessionId: 'default', stage: 'implementation', question: 'q', files: ['.pypirc', '.ssh/config', 'upload.jks', 'notes.txt'], verified: false });
    expect(ctx.text).toContain('plainnoteswordvalue');
    for (const v of ['plainpypiwordvalue', 'plainsshwordvalue', 'plainjkswordvalue']) expect(ctx.text).not.toContain(v);
    const skipped = /\(skipped: ([^\n]*?) — outside the repo, sensitive or unreadable\)/.exec(ctx.text)?.[1].split(', ');
    expect(skipped).toEqual(['.pypirc', '.ssh/config', 'upload.jks']);
  });
});
