// @test-serial
// Trailing punctuation is trimmed from a ref in one pass, whatever its length.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveRefs } from '../../template_project/.claude/ukit/index/extract-image.mjs';
import { publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { asksToHold, bansShipping, extractRequirements } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

let dir;
let image;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-trim-'));
  image = path.join(dir, 'shot.png');
  fs.writeFileSync(image, 'png');
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('ref path noise', () => {
  it.each([['.'], [',;:']])('still resolves a ref followed by %s', (tail) => {
    expect(resolveRefs([`${image}${tail}`]).map((ref) => ref.value)).toEqual([image]);
  });

  it.each([['"', '".'], ["'", "',"], ['(', ').'], ['"', '.)]"']])('unwraps %s ... %s', (open, close) => {
    expect(resolveRefs([`${open}${image}${close}`]).map((ref) => ref.value)).toEqual([image]);
  });

  it('does not freeze on a long punctuation run inside a ref', () => {
    const run = '.'.repeat(100000);
    const started = Date.now();
    resolveRefs([`${dir}/none${run}x.png`, `"${run}x.png"`]);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

describe('a long filler run behind a stop', () => {
  it('is scanned once by the publication scope', () => {
    const prompt = `stop. ${'ok then '.repeat(25000)}`;
    const started = Date.now();
    publicationScope(prompt);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('long punctuation in a mission prompt', () => {
  it('is trimmed in one pass by the requirement and ship-ban readers', () => {
    const run = '.'.repeat(60000);
    const started = Date.now();
    const { files } = extractRequirements(`fix a/${run}x and src/app.js.`);
    bansShipping(`please fix a/${run}x now`);
    asksToHold(`please fix a/${run}x now`);
    expect(files).toContain('src/app.js');
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
