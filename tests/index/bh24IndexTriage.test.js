import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildCodeIndex, triageBug } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

describe('triage suspect order', () => {
  it('keeps the file a stack trace names ahead of a weak src/ hit', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-triage-')));
    roots.push(root);
    for (const [rel, text] of [['src/components/UserCard.js', 'export function UserCard(){}\n'], ['internal/store/cache.go', 'package store\nfunc Lookup(){}\n']]) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), text);
    }
    await buildCodeIndex({ rootDir: root });
    const result = await triageBug({ rootDir: root, signature: 'panic: nil pointer dereference\nexample.com/m/internal/store.Lookup(...)\n\t/go/src/m/internal/store/cache.go:2 +0x1d' });
    expect(result.suspectFiles[0]).toBe('internal/store/cache.go');
  });
});
