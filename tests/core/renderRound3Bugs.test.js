import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { parseSections, renderOutput } from '../../src/render/instructionRenderer.js';
import { validateManifest } from '../../src/manifest/validateManifest.js';
import { detectStack } from '../../src/stack/detectStack.js';
import { summarizeSessionTail } from '../../src/diagnostics/ompStallSnapshot.js';

const tmpDirs = [];
async function tmp() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r3-'));
  tmpDirs.push(dir);
  return dir;
}
afterEach(async () => {
  while (tmpDirs.length) await fs.rm(tmpDirs.pop(), { recursive: true, force: true });
});

describe('round 3 render/manifest/stack/diagnostics bugs', () => {
  it('renderer keeps CRLF and trailing whitespace on `## ` heading lines byte-exact', () => {
    const md = '## Alpha\r\nbody\r\n\r\n## Beta  \r\nmore\r\n';
    const out = renderOutput(
      { target: 'X.md', h1: '# T', banner: 'b', sections: [{ from: 's', heading: '*' }] },
      new Map([['s', parseSections(md)]]),
    );
    expect(out).toBe(`# T\nb\n\n${md}`);
  });

  it('validateManifest rejects Windows-absolute targetPath/sourceTemplate on any host', () => {
    const base = { id: 'a', type: 'config', mergeStrategy: 'overwrite_with_backup', enabledByDefault: true };
    for (const bad of ['C:\\Windows\\x', 'C:/Windows/x', '\\\\server\\share\\x']) {
      const res = validateManifest({
        version: 1,
        name: 'm',
        items: [{ ...base, sourceTemplate: 'ok/file', targetPath: bad }, { ...base, id: 'b', sourceTemplate: bad, targetPath: 'ok' }],
      });
      expect(res.valid, bad).toBe(false);
      expect(res.errors.join('\n'), bad).toMatch(/relative path/);
    }
  });

  it('detectStack: workspaces.packages = [] is not a monorepo (matches array form)', async () => {
    const dir = await tmp();
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', workspaces: { packages: [] } }));
    expect((await detectStack(dir)).flags.monorepo).toBe(false);
  });

  it('summarizeSessionTail tolerates JSON lines that are null', () => {
    const tail = ['null', JSON.stringify({ type: 'session', id: 'abc' }), '42'].join('\n');
    const summary = summarizeSessionTail(tail);
    expect(summary.sessionId).toBe('abc');
  });
});
