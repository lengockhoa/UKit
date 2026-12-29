// @test-serial compares real wall times: the release suite runs it alone
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const template = fileURLToPath(new URL('../../template_project/.claude/', import.meta.url));
let proj;
beforeAll(() => {
  proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-vision-'));
  fs.mkdirSync(path.join(proj, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(path.join(template, 'ukit/index/extract-image.mjs'), path.join(proj, '.claude/ukit/index/extract-image.mjs'));
  fs.mkdirSync(path.join(proj, 'shots'));
  fs.writeFileSync(path.join(proj, 'shots/real.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  // the extractor arms a named file only when it has a session transcript
  fs.writeFileSync(path.join(proj, 's.jsonl'), '{}\n');
});
afterAll(() => { fs.rmSync(proj, { recursive: true, force: true }); });

const route = (prompt) => spawnSync('bash', [path.join(template, 'hooks/vision-router.sh')], {
  input: JSON.stringify({ session_id: 's', cwd: proj, prompt, transcript_path: path.join(proj, 's.jsonl') }),
  cwd: proj,
  env: { PATH: process.env.PATH, HOME: proj, TMPDIR: os.tmpdir(), CLAUDE_PROJECT_DIR: proj },
  encoding: 'utf8',
  timeout: 20_000,
});

describe.skipIf(process.platform === 'win32')('vision router on a pasted log', () => {
  it.each(['$(', '.', '"', 'http://'])('answers 200 KB of repeated %j quickly', (unit) => {
    const started = Date.now();
    const result = route(unit.repeat(Math.ceil(200_000 / unit.length)));
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(Date.now() - started).toBeLessThan(6000);
  }, 30_000);

  it('still reads a wrapped image path after a long run', () => {
    const result = route(`${'$('.repeat(100_000)} see (shots/missing.png).`);
    expect(result.stdout).toContain('did not resolve from the project root ((shots/missing.png).)');
  }, 30_000);

  it('arms the image named after 600 names that do not exist', () => {
    const gone = Array.from({ length: 600 }, (_, i) => `shots/gone-${i}.png`).join('\n');
    const result = route(`${gone}\nnow look at shots/real.png`);
    expect(result.stdout).toContain('new image input detected (local file path)');
  }, 30_000);
});
