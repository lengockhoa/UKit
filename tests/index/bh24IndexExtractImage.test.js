import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../template_project/.claude/ukit/index/extract-image.mjs', import.meta.url));

const image = (bytes) => `${JSON.stringify({
  type: 'user',
  message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from(bytes).toString('base64') } }] },
})}\n`;
const prose = (length) => `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'x'.repeat(length) }] } })}\n`;

describe('extract-image session discovery in a long session', () => {
  let root;
  let sessions;

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-img-')));
    sessions = path.join(root, 'cfg', 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
    await fs.mkdir(sessions, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const put = async (name, content, ageSeconds = 0) => {
    const file = path.join(sessions, name);
    await fs.writeFile(file, content);
    const time = new Date(Date.now() - ageSeconds * 1000);
    await fs.utimes(file, time, time);
  };
  const extract = async () => {
    const result = spawnSync(process.execPath, [SCRIPT, '--json'], {
      cwd: root, env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(root, 'cfg') }, encoding: 'utf8', timeout: 30000,
    });
    const { images } = JSON.parse(result.stdout);
    return Promise.all(images.map((entry) => fs.readFile(path.resolve(root, entry.path), 'utf8')));
  };

  it('takes the late image of the newest session, not the one of an older session', async () => {
    await put('old.jsonl', image('OLD'), 60);
    await put('new.jsonl', prose(100_000) + image('LATE'));

    expect(await extract()).toEqual(['LATE']);
  });

  // The search reads 1 MiB chunks from the end: put the marker across that boundary.
  it('sees a marker split between two chunks', async () => {
    const line = image('SPLIT');
    const fromMarker = line.length - line.indexOf('"type":"image"');
    const padding = 1024 * 1024 + 6 - fromMarker;
    await put('new.jsonl', line + prose(padding - prose(0).length));

    expect(await extract()).toEqual(['SPLIT']);
  });
});
