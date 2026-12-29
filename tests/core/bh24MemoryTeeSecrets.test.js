import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { compressHookPayload } from '../../template_project/.claude/ukit/runtime/output-compression.mjs';
import { redactText, scanText } from '../../template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs';

const dirs = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const KEY = `ghp_${'a1B2c3D4'.repeat(5)}`; // built here: no key-shaped literal in the source
const stdout = Array.from({ length: 300 }, (_, i) => (i === 7
  ? `FAIL auth with token ${KEY} rejected`
  : `line ${i} of ordinary build output here`)).join('\n');
const payload = {
  tool_name: 'Bash',
  tool_input: { command: `curl -H "Authorization: token ${KEY}" https://example.test` },
  tool_response: { stdout, stderr: '', exitCode: 1 },
};

async function storedText(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const texts = await Promise.all(entries.map((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? storedText(full) : fs.readFile(full, 'utf8').then((text) => `${full}\n${text}`);
  }));
  return texts.join('\n');
}

async function project(config) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-tee-secret-'));
  dirs.push(dir);
  if (config) {
    await fs.mkdir(path.join(dir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
  }
  return dir;
}

describe('secret values in stored tool output', () => {
  it('writes none of them under .ukit, and answers a repeat the same way', async () => {
    const dir = await project();
    const first = await compressHookPayload(payload, { projectRoot: dir });
    const second = await compressHookPayload(payload, { projectRoot: dir });
    const stored = await storedText(path.join(dir, '.ukit'));
    expect(stored).toContain('[REDACTED:GitHub token]');
    expect(stored).not.toContain(KEY);
    expect(second).toBe(first);
  });

  it('keeps the output as it was when the sensitive data gate is off', async () => {
    const dir = await project({ security: { sensitiveDataGate: false } });
    await compressHookPayload(payload, { projectRoot: dir });
    expect(await storedText(path.join(dir, '.ukit'))).toContain(KEY);
  });
});

describe('shapes masked only in stored copies', () => {
  const body = 'a1B2c3D4'.repeat(5); // every sample is assembled here
  const masked = (line) => redactText(line, { storedCopy: true }).text;
  const samples = [
    ['npm', `npm_${body.slice(0, 36)}`], ['hugging face', `hf_${body}`], ['sendgrid', `SG.${body}.${body}`],
    ['google oauth', `ya29.${body}`], ['slack webhook', `https://hooks.slack.com/services/${body}`],
    ['bearer', `Authorization: Bearer ${body}`], ['url password', `postgres://admin:${body}@db.test/app`],
    ['option', `deploy --password ${body}`], ['variable', `AWS_SESSION_TOKEN=${body}`],
  ];

  it.each(samples)('%s', (_name, line) => {
    expect(masked(line)).toContain('[REDACTED:');
    expect(masked(line)).not.toContain(body);
  });

  it('keeps the key name and a plain path, and leaves the guards as they were', () => {
    expect(masked(`+ password: "${body}"`)).toContain('password: "[REDACTED:generic-credential]');
    expect(masked('password=/var/run/files/db-password')).toBe('password=/var/run/files/db-password');
    expect(masked('npm token --password <value>')).toBe('npm token --password <value>');
    expect(scanText(`AWS_SESSION_TOKEN=${body}`).hasSecret).toBe(false);
  });

  it('says so in the Tee log line and in the log', async () => {
    const dir = await project();
    const reply = await compressHookPayload(payload, { projectRoot: dir });
    expect(reply).toContain('(secret values masked)');
    expect(await storedText(path.join(dir, '.ukit'))).toContain('Note: secret values are masked in this log');
  });
});
