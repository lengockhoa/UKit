import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const control = process.env.UKIT_PILOT_CONTROL || fs.readFileSync('/tmp/ukit-pilot-control-path', 'utf8').trim();
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

test('both arms preserve all frozen acceptance files and missing implementation baseline', () => {
  const hashes = JSON.parse(fs.readFileSync(`${control}/frozen-acceptance-sha256.json`));
  for (const cap of [2, 4]) {
    for (const [relative, hash] of Object.entries(hashes)) {
      assert.equal(sha(fs.readFileSync(`${control}/arm${cap}/fixtures/${relative}`)), hash);
    }
    for (const module of ['a/slug.py', 'b/ratelimit.py', 'c/parse.py', 'd/merge.py']) {
      assert.equal(fs.existsSync(`${control}/arm${cap}/fixtures/${module}`), false);
    }
  }
});

test('spec and release archive hashes match frozen preparation', () => {
  assert.equal(sha(fs.readFileSync(`${control}/fixture.tar`)), '6f4b9c2b6e888005f1440e045fe821f5bc6a765c3d032ea27f4597a1d2d4e594');
  assert.equal(sha(fs.readFileSync(`${control}/PILOT_SPEC.md`)), fs.readFileSync(`${control}/spec-sha256.txt`, 'utf8').trim());
});
