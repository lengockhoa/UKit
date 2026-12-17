// @test-size medium
// Lane B2 batch 28: drives the real safe-patch entry point (applySafePatch + its CLI) in a temp
// project — BOM/newline profiles preserved on edited bytes, risk-label diagnostics on real
// profiles, and the old supported inputs keeping their exact expected errors. Case count: 17.
import fs from 'node:fs';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import {
  DEFAULT_SAFE_PATCH_CONFIG,
  classifySafePatchRisk,
  inferAdhocWorktree,
} from '../../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { analyzeTextFile } from '../../../template_project/.claude/ukit/runtime/text-profile.mjs';

const REPO = path.resolve(import.meta.dirname, '..', '..', '..');
const CLI = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'safe-patch.mjs');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmps = [];
const mk = (name) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `b28b-${name}-`)));
  tmps.push(d);
  return d;
};
const writeBytes = (root, rel, text) => {
  const p = path.join(root, rel);
  fsSync.mkdirSync(path.dirname(p), { recursive: true });
  fsSync.writeFileSync(p, text);
  return p;
};
const join = (...parts) => path.join(...parts); // no hardcoded absolute paths anywhere below

let proj; // plain temp project; every entry point resolves against it

beforeAll(() => {
  proj = mk('proj');
});

afterAll(() => {
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

const patch = (overrides) => applySafePatch({ projectRoot: proj, ...overrides });
const expectError = async (promise, fragment) => {
  let message = '';
  try {
    await promise;
  } catch (error) {
    message = String(error?.message || error);
  }
  expect(message).toContain(fragment);
  return message;
};

describe('B2: partial edits preserve the file profile (V5-18:194 edit half)', () => {
  it('a CRLF file keeps every CRLF, its final CRLF and no bare LF after the patch: CRLF-preserved', async () => {
    const rel = 'crlf.txt';
    writeBytes(proj, rel, 'alpha one\r\nalpha two\r\nalpha three\r\n');
    const res = await patch({ filePath: rel, anchor: 'alpha two', oldString: 'alpha two', newString: 'alpha TWO' });
    const raw = fsSync.readFileSync(join(proj, rel), 'utf8');
    expect(raw).toContain('alpha TWO');
    expect(raw).toContain('\r\n');
    expect(/(?<!\r)\n|\r(?!\n)/.test(raw)).toBe(false); // no bare LF, no bare CR
    expect(raw.endsWith('\r\n')).toBe(true);
    expect(res.after.profile.newline).toBe('CRLF');
    expect(res.after.profile.hasFinalNewline).toBe(true);
  });

  it('a CR-only file stays CR-only with its final CR: CR-preserved', async () => {
    const rel = 'cr.txt';
    writeBytes(proj, rel, 'one\rtwo\rthree\r');
    const res = await patch({ filePath: rel, anchor: 'two', oldString: 'two', newString: 'TWO' });
    const raw = fsSync.readFileSync(join(proj, rel), 'utf8');
    expect(raw).toContain('TWO');
    expect(raw).not.toContain('\n');
    expect(raw.endsWith('\r')).toBe(true);
    expect(res.after.profile.newline).toBe('CR');
  });

  it('a mixed-newline file keeps its mixed profile unchanged: mixed-preserved', async () => {
    const rel = 'mixed.txt';
    writeBytes(proj, rel, 'a\r\nb\nc\rd\n');
    const res = await patch({ filePath: rel, anchor: 'a', oldString: 'a', newString: 'A' });
    const raw = fsSync.readFileSync(join(proj, rel), 'utf8');
    expect(res.before.profile.newline).toBe('mixed');
    expect(res.after.profile.newline).toBe('mixed');
    expect(raw).toBe('A\r\nb\nc\rd\n');
  });

  it('a BOM file keeps its BOM once (not stripped, not doubled): BOM-preserved', async () => {
    const rel = 'bom.txt';
    writeBytes(proj, rel, '\uFEFFalpha\r\nbeta\r\n');
    const res = await patch({ filePath: rel, anchor: 'beta', oldString: 'beta', newString: 'BETA' });
    const bytes = fsSync.readFileSync(join(proj, rel));
    expect(bytes[0]).toBe(0xef);
    expect(bytes[1]).toBe(0xbb);
    expect(bytes[2]).toBe(0xbf);
    expect(bytes[3]).toBe(0x61); // 'a' — no doubled BOM
    expect(res.before.profile.hasBom).toBe(true);
    expect(res.after.profile.hasBom).toBe(true);
    expect(res.after.profile.newline).toBe('CRLF');
  });

  it('a plain LF file gains no BOM and keeps LF: plain-LF-unchanged', async () => {
    const rel = 'plain.txt';
    writeBytes(proj, rel, 'x = 1\ny = 2\n');
    const res = await patch({ filePath: rel, anchor: 'y = 2', oldString: 'y = 2', newString: 'y = 3' });
    const bytes = fsSync.readFileSync(join(proj, rel));
    expect(bytes[0]).toBe(0x78); // 'x'
    expect(fsSync.readFileSync(join(proj, rel), 'utf8')).toBe('x = 1\ny = 3\n');
    expect(res.after.profile.newline).toBe('LF');
    expect(res.after.profile.hasBom).toBe(false);
  });

  it('a replacement written with LF is re-encoded into the CRLF file: replacement-normalized', async () => {
    const rel = 'norm.txt';
    writeBytes(proj, rel, 'keep\r\nswap\r\n');
    await patch({ filePath: rel, anchor: 'swap', oldString: 'swap', newString: 'SWAP\nmore' });
    const raw = fsSync.readFileSync(join(proj, rel), 'utf8');
    expect(raw).toBe('keep\r\nSWAP\r\nmore\r\n');
  });
});
describe('B2: risk-label diagnostics on real profiles (V5-18:194 diagnostics half)', () => {
  it('a BOM shebang script classifies shebang-bom + bom-sensitive and is strict: shebang-bom-labels', async () => {
    const profile = await analyzeTextFile(writeBytes(proj, 'shebang.sh', '\uFEFF#!/bin/sh\necho hi\n'));
    const risk = classifySafePatchRisk('shebang.sh', profile);
    expect(risk.labels).toEqual(expect.arrayContaining(['shebang-bom', 'bom-sensitive']));
    expect(risk.strict).toBe(true);
  });

  it('a CRLF multilingual file labels newline-sensitive + multilingual-text: newline-and-language-labels', async () => {
    const profile = await analyzeTextFile(writeBytes(proj, 'vi.md', 'Tiếng Việt\r\ndòng hai\r\n'));
    const risk = classifySafePatchRisk('vi.md', profile);
    expect(risk.labels).toEqual(expect.arrayContaining(['newline-sensitive', 'multilingual-text']));
    expect(risk.strict).toBe(false);
  });

  it('a shared-runtime path is shared-risk strict, and config thresholds drive large-file: shared-and-large-labels', async () => {
    const shared = classifySafePatchRisk('.claude/ukit/index/safe-patch.mjs', await analyzeTextFile(writeBytes(proj, 'small.txt', 'tiny\n')));
    expect(shared.labels).toContain('shared-risk');
    expect(shared.strict).toBe(true);
    const big = classifySafePatchRisk('app.js', { text: 'a\nb\nc\n', hasBom: false, newline: 'LF' }, { ...DEFAULT_SAFE_PATCH_CONFIG, largeFileLineThreshold: 2 });
    expect(big.labels).toContain('large-file');
    expect(big.strict).toBe(true);
  });

  it('binary and invalid-utf8 bytes label non-text: non-text-labels', () => {
    expect(classifySafePatchRisk('blob.bin', { binaryLike: true, utf8Valid: false }).labels).toContain('non-text');
    expect(classifySafePatchRisk('blob.bin', { utf8Valid: false, binaryLike: false }).labels).toContain('non-text');
  });

  it('unbound ownership stays fail-open with an explicit reason, never a guess: fail-open-binding', () => {
    expect(inferAdhocWorktree(proj, 'sess-x')).toEqual({ worktree: null, source: 'adhoc', reason: 'adhoc-no-mission' });
  });
});
describe('B2: old supported inputs keep their exact expected errors (V5-15:085)', () => {
  it('anchor that is missing or repeated is refused with the historical message: anchor-status-errors', async () => {
    writeBytes(proj, 'anc.txt', 'only once\n');
    await expectError(patch({ filePath: 'anc.txt', anchor: 'nowhere', oldString: 'only once', newString: 'x' }), 'Anchor is not-found; expected unique anchor before patching.');
    await expectError(patch({ filePath: 'anc.txt', anchor: 'on', oldString: 'only once', newString: 'x' }), 'Anchor is ambiguous; expected unique anchor before patching.');
  });

  it('old text occurring zero or two times is refused with the count in the message: occurrence-errors', async () => {
    writeBytes(proj, 'occ.txt', 'dup dup\nend\n');
    await expectError(patch({ filePath: 'occ.txt', anchor: 'end', oldString: 'absent', newString: 'x' }), 'Patch old text occurrence is 0; expected exactly 1.');
    await expectError(patch({ filePath: 'occ.txt', anchor: 'end', oldString: 'dup', newString: 'x' }), 'Patch old text occurrence is 2; expected exactly 1.');
  });

  it('old text outside the anchor window and targets outside the project root are refused: window-and-scope-errors', async () => {
    writeBytes(proj, 'far.txt', `unique first line\n${Array.from({ length: 28 }, (_, i) => `filler ${i + 2}`).join('\n')}\nanchor here\n`);
    await expectError(patch({ filePath: 'far.txt', anchor: 'anchor here', oldString: 'unique first line', newString: 'x' }), 'Patch old text is outside the bounded anchor window.');
    await expectError(patch({ filePath: '../outside.txt', anchor: 'a', oldString: 'b', newString: 'c' }), 'Path escapes project root');
  });

  it('missing anchor or old arguments keep their messages, and a stale expectSha refuses before any write: arg-and-staleness-errors', async () => {
    writeBytes(proj, 'stale.txt', 'value = 1\n');
    await expectError(patch({ filePath: 'stale.txt', anchor: 'value', oldString: '', newString: 'x' }), 'Missing --old.');
    await expectError(patch({ filePath: 'stale.txt', anchor: '', oldString: 'value = 1', newString: 'x' }), 'Missing --anchor.');
    const wrongSha = sha(Buffer.from('not the file'));
    await expectError(patch({ filePath: 'stale.txt', anchor: 'value = 1', oldString: 'value = 1', newString: 'value = 2', expectSha: wrongSha }), 'Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    expect(fsSync.readFileSync(join(proj, 'stale.txt'), 'utf8')).toBe('value = 1\n');
    const goodSha = sha(fsSync.readFileSync(join(proj, 'stale.txt')));
    const res = await patch({ filePath: 'stale.txt', anchor: 'value = 1', oldString: 'value = 1', newString: 'value = 2', expectSha: goodSha });
    expect(res.status).toBe('patched');
  });

  it('binary and invalid-UTF-8 targets are refused with the explicit inapplicable classification: binary-refuse-classification', async () => {
    writeBytes(proj, 'blob.bin', Buffer.from([0x00, 0x01, 0x02, 0x00, 0x03]));
    let caught = null;
    try {
      await patch({ filePath: 'blob.bin', anchor: 'a', oldString: 'b', newString: 'c' });
    } catch (error) {
      caught = error;
    }
    expect(caught?.message).toBe('Target is not strict UTF-8 text; refusing safe patch.');
    expect(caught?.classification).toEqual({ status: 'inapplicable', reason: 'not-strict-utf8-text', scope: 'target:binary-like-bytes' });
    writeBytes(proj, 'bad.txt', Buffer.from([0xc3, 0x28])); // invalid UTF-8, not binary-like
    let caught2 = null;
    try {
      await patch({ filePath: 'bad.txt', anchor: 'a', oldString: 'b', newString: 'c' });
    } catch (error) {
      caught2 = error;
    }
    expect(caught2?.classification?.scope).toBe('target:invalid-utf8-bytes');
    expect(caught2?.classification?.status).toBe('inapplicable');
  });

  it('the CLI form still patches and prints its historical summary line: cli-supported-inputs', () => {
    writeBytes(proj, 'cli.txt', '\uFEFF# title\r\nbody\r\n');
    const bytes = fsSync.readFileSync(join(proj, 'cli.txt'));
    const r = spawnSync(process.execPath, [CLI, '--file', 'cli.txt', '--anchor', 'body', '--old', 'body', '--new', 'BODY', '--expect-sha', sha(bytes)], {
      cwd: proj,
      env: { ...process.env, CLAUDE_PROJECT_DIR: proj },
      encoding: 'utf8',
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('[ukit:safe-patch] patched cli.txt');
    expect(r.stdout).toContain('newline=CRLF');
    expect(r.stdout).toContain('bom=yes');
  });

  it('the CLI --json form reports the inapplicable classification and exits 1: cli-json-classification', () => {
    writeBytes(proj, 'cli.bin', Buffer.from([0x00, 0x01, 0x00, 0x02]));
    const r = spawnSync(process.execPath, [CLI, '--file', 'cli.bin', '--anchor', 'a', '--old', 'b', '--new', 'c', '--json'], {
      cwd: proj,
      env: { ...process.env, CLAUDE_PROJECT_DIR: proj },
      encoding: 'utf8',
    });
    expect(r.status).toBe(1);
    const parsed = JSON.parse(r.stdout);
    expect(parsed).toMatchObject({ status: 'inapplicable', reason: 'not-strict-utf8-text', scope: 'target:binary-like-bytes', file: 'cli.bin' });
  });
});