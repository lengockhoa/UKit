import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { recordFor } from '../../src/core/managedTemplateMerge.js';

// A section-managed agent definition as UKit ships it: front matter preamble + `## ` sections.
const AGENT_TEMPLATE = '---\nname: code-reviewer\ndescription: UKit reviewer\nmodel: opus\n---\nUKit intro\n\n## Code Review\n- ukit step\n\n## Reviewer Verdict\n- verdict\n';
const UKIT_SECTIONS = '\n## Code Review\n- ukit step\n\n## Reviewer Verdict\n- verdict\n';

async function installRecord(dir, rel) {
  await fs.mkdir(path.join(dir, '.claude/ukit/.ukit'), { recursive: true });
  await fs.writeFile(path.join(dir, '.claude/ukit/.ukit/install.json'), JSON.stringify({
    tool: 'ukit', version: '0.0.0-test', installedAt: new Date().toISOString(),
    files: [{ p: rel, t: 'agent' }],
    managedSections: { [rel]: recordFor(AGENT_TEMPLATE, { markdown: true }) },
  }));
}

describe('uninstall of an agent file that UKit merged into the owner\'s own agent', () => {
  let dir;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5313-')); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it.each(['.claude/agents/code-reviewer.md', '.omp/agents/code-reviewer.md'])('gives back the owner\'s agent in %s', async (rel) => {
    const owner = '---\nname: code-reviewer\ndescription: OWNER reviewer\n---\nOWNER BODY\n\n## Owner checklist\n- check A\n';
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), `${owner}${UKIT_SECTIONS}`);
    await installRecord(dir, rel);
    await uninstallUkit({ projectRoot: dir });
    expect(await fs.readFile(path.join(dir, rel), 'utf8')).toBe(owner);
  });

  it('keeps a UKit agent the owner extended whole, front matter included', async () => {
    const rel = '.claude/agents/code-reviewer.md';
    const extended = `${AGENT_TEMPLATE}\n## Team notes\n- ours\n`;
    await fs.mkdir(path.join(dir, '.claude/agents'), { recursive: true });
    await fs.writeFile(path.join(dir, rel), extended);
    await installRecord(dir, rel);
    await uninstallUkit({ projectRoot: dir });
    expect(await fs.readFile(path.join(dir, rel), 'utf8')).toBe(extended);
  });
});
