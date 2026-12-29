import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { embedOptedIn, embedRepoStatus, embedRevoked, spawnBackgroundEmbed } from '../../template_project/.claude/ukit/index/lib/semantic-lane.mjs';

let root;
afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = undefined; });
const project = (config, manifest) => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-x3-embed-'));
  const write = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  write('.ukit/storage/config.json', `\uFEFF${JSON.stringify(config)}`);
  write('.claude/ukit/index/embed-index.mjs', '');
  if (manifest) write('.cache/index/semantic.json', JSON.stringify(manifest));
  return { HOME: root, USERPROFILE: root, UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:9/v1', UKIT_INDEX_EMBED_MODEL: 'm' };
};

describe('semantic embed consent in a config.json saved with a BOM', () => {
  it('honours a revocation over the manifest marker', () => {
    const env = project({ index: { semanticEmbed: false } }, { v: 2, optIn: true });
    let spawned = 0;
    expect(embedRevoked(root, env)).toBe(true);
    expect(embedOptedIn(root, env)).toBe(false);
    expect(spawnBackgroundEmbed({ rootDir: root, env, spawnImpl: () => { spawned += 1; return { pid: 1, unref() {}, on() {} }; } }).started).toBe(false);
    expect(spawned).toBe(0);
    expect(embedRepoStatus(root, env).optInSource).toContain('revoked');
  });

  it('honours an opt-in', () => {
    const env = project({ index: { semanticEmbed: true } });
    expect(embedOptedIn(root, env)).toBe(true);
    expect(embedRepoStatus(root, env).optInSource).toBe('config index.semanticEmbed');
  });
});
