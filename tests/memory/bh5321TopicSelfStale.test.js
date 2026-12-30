// Round 21: a topic page for `docs` (or any parent of docs/memory/topics) is written inside the module it
// fingerprints, so it was stale right after every build and never became current. The topic pages are now left out
// of a module's files. 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listModuleFiles, readTopicPage, writeTopicPage } from '../../src/core/memory/topicPages.js';

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5321-topic-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'guide.md'), '# Guide\nHow to run the app.\n');
  return root;
}

describe('topic page built for a folder that holds the topic pages', () => {
  it('is current right after it is built, and after a rebuild', async () => {
    const root = project();
    const first = await writeTopicPage(root, 'docs');
    expect((await readTopicPage(root, first.rel)).stale).toBe(false);
    await writeTopicPage(root, 'docs');
    expect((await readTopicPage(root, first.rel)).stale).toBe(false);
  });

  it('does not count the topic pages as module files', async () => {
    const root = project();
    await writeTopicPage(root, 'docs');
    const { files } = await listModuleFiles(root, 'docs');
    expect(files).toEqual(['docs/guide.md']);
  });

  it('still goes stale when a real file of the module changes', async () => {
    const root = project();
    const built = await writeTopicPage(root, 'docs');
    fs.writeFileSync(path.join(root, 'docs', 'guide.md'), '# Guide\nHow to run and test the app.\n');
    expect((await readTopicPage(root, built.rel)).stale).toBe(true);
  });
});
