import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';
import { redactText, scanText } from '../../src/core/sensitiveValueScanner.js';
import { redactText as redactInstalled } from '../../template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs';
import { descriptorHasSecret } from '../../template_project/.claude/ukit/index/lib/semantic-lane.mjs';

const ENV = '.e' + 'nv';
const VALUE = 'abcdEF12' + 'ghijKL34' + 'mnop';
const armor = (edge) => `-----${edge} PGP PRIV${'ATE'} KEY BLOCK-----`;

describe('sensitive-data guard: shell globs and braces (5.2.93)', () => {
  let project;
  beforeAll(() => { project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-sd-')); });
  afterAll(() => fs.rmSync(project, { recursive: true, force: true }));
  const code = async (command) => (await runHook({
    payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }, projectRoot: project, env: {},
  })).code;

  it.each([`cat ${ENV}*`, 'cat .e*', 'cat .en?', `cat {${ENV},x}`, 'cat .{env,x}'])('blocks %s', async (command) => {
    expect(await code(command)).toBe(2);
  });
  it.each(['cat *.ts', 'cat src/{a,b}.js', `grep -o '.*' notes.txt`, `sed 's/a/.*g' f`])('allows %s', async (command) => {
    expect(await code(command)).toBe(0);
  });
});

describe('sensitive-data guard: Grep globs that leave files out (5.2.93)', () => {
  const code = async (glob) => (await runHook({
    payload: { hook_event_name: 'PreToolUse', tool_name: 'Grep', tool_input: { path: '.', pattern: 'x', glob } }, projectRoot: os.tmpdir(), env: {},
  })).code;
  it('an exclusion is no read, a selection is', async () => {
    for (const glob of ['!.e*', '!**/.e*', `!${ENV}*`, `*.js,!${ENV}`, `!{${ENV}*,x}`]) expect(await code(glob), glob).toBe(0);
    for (const glob of [`${ENV}*`, `{${ENV}*,x}`, `*.js,${ENV}`, `**/${ENV}`]) expect(await code(glob), glob).toBe(2);
  });
});

describe('secret value patterns (5.2.93)', () => {
  const KEY = 'pass' + 'word';
  it('a dotted or bracketed password is a value; a known object path or a closed call is code', () => {
    for (const text of [`${KEY}=MyDog.LikesLongWalks`, `${KEY}: correct.horse.battery.staple`, 'API_KEY=AbCdEfGhIjKlMn.OpQrStUvWx12', `${KEY}=Abcdefghijklmnopq(rs`,
      `${KEY}=Zx9Kq7Lm2Pw8Rt5Yb3(x)`, `secret=config.Zx9Kq7Lm2Pw8Rt5Yb3`]) {
      expect([redactText(text).redacted, redactInstalled(text).redacted, descriptorHasSecret(text)], text).toEqual([true, true, true]);
    }
    for (const text of ['const apiKey = process.env.OPENAI_API_KEY;', `${KEY} = getPasswordFromVault()`, 'access_token = response.data.accessTokenValue', 'api_key=settings.DEFAULT_API_KEY', 'secret=config.oauth2ClientSecret']) {
      expect([redactText(text).redacted, redactInstalled(text).redacted, descriptorHasSecret(text)], text).toEqual([false, false, false]);
    }
    expect(descriptorHasSecret(JSON.stringify({ [KEY]: VALUE }))).toBe(true);
  });

  it('detects and redacts a PGP private key block in both scanners', () => {
    const text = `${armor('BEGIN')}\n${VALUE}\n${armor('END')}`;
    expect(scanText(text).hasSecret).toBe(true);
    expect(redactText(text).text).not.toContain(VALUE);
    expect(redactInstalled(text).text).not.toContain(VALUE);
  });

  it.each([
    JSON.stringify({ ['pass' + 'word']: VALUE }),
    `'client_${'sec'}ret': '${VALUE}'`,
    `aws_${'sec'}ret_access_key = ${VALUE}`,
  ])('redacts a quoted or compound credential name: %s', (text) => {
    expect(redactText(text).text).not.toContain(VALUE);
    expect(redactInstalled(text).text).not.toContain(VALUE);
  });

  it.each([
    'const apiKey = process.env.OPENAI_API_KEY;',
    `${'pass'}word = getPasswordFromVault()`,
    `access_${'token'} = response.data.accessTokenValue`,
  ])('leaves code references alone: %s', (text) => {
    expect(scanText(text).hasSecret).toBe(false);
    expect(redactInstalled(text).text).toBe(text);
  });
});
