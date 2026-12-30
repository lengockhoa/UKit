// Codex reads only the first 32 KiB (project_doc_max_bytes) of AGENTS.md. An owner's AGENTS.md plus UKit's rules
// can be longer; then the project's .codex/config.toml must raise the limit, or the UKit rules at the end never reach Codex.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveHostBudget } from '../../src/core/compact/contextBudget.js';
import {
  applyCodexDocLimit, applyCodexWindow, formatCodexDocLimitReport, mergeCodexDocLimit, removeCodexDocLimit,
} from '../../src/core/codexWindowConfig.js';

const shipped = JSON.parse(fs.readFileSync(new URL('../../template_project/ukit/storage/config.json', import.meta.url), 'utf8')).compact;

describe('project_doc_max_bytes in .codex/config.toml', () => {
  let dir;
  let file;
  const agents = (bytes) => fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'x'.repeat(bytes));
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-doclimit-'));
    file = path.join(dir, '.codex', 'config.toml');
    fs.mkdirSync(path.dirname(file));
  });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('an AGENTS.md over 32 KiB gets a limit that covers it; one that fits gets none', async () => {
    agents(51_192);
    const report = await applyCodexDocLimit({ projectRoot: dir });
    expect(report).toMatchObject({ status: 'written', bytes: 51_192, maxBytes: 61_440 });
    expect(fs.readFileSync(file, 'utf8')).toContain('project_doc_max_bytes = 61440');
    expect(formatCodexDocLimitReport(report).join('\n')).toContain('51,192 bytes, more than the 32,768 Codex reads by default');
    expect((await applyCodexDocLimit({ projectRoot: dir })).status).toBe('unchanged');

    agents(26_000);
    expect(await applyCodexDocLimit({ projectRoot: dir })).toMatchObject({ status: 'removed', maxBytes: null });
    expect(fs.existsSync(file)).toBe(false);
    expect(formatCodexDocLimitReport({ status: 'unchanged', maxBytes: null })).toEqual([]);
  });

  it('nothing is written without Codex, and uninstall takes the block out', async () => {
    agents(40_000);
    fs.rmSync(path.dirname(file), { recursive: true });
    expect((await applyCodexDocLimit({ projectRoot: dir })).status).toBe('no-codex');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, 'model = "x"\n[a]\nb = 1\n');
    await applyCodexDocLimit({ projectRoot: dir });
    const text = fs.readFileSync(file, 'utf8');
    expect(text.indexOf('project_doc_max_bytes')).toBeLessThan(text.indexOf('[a]'));
    expect((await removeCodexDocLimit(dir)).status).toBe('removed');
    expect(fs.readFileSync(file, 'utf8')).toBe('model = "x"\n[a]\nb = 1\n');
  });

  it('a limit the owner set is left as it is and named in the report', async () => {
    agents(40_000);
    fs.writeFileSync(file, 'project_doc_max_bytes = 100000\n');
    const report = await applyCodexDocLimit({ projectRoot: dir });
    expect(report).toMatchObject({ status: 'unchanged', kept: ['project_doc_max_bytes'] });
    expect(fs.readFileSync(file, 'utf8')).toBe('project_doc_max_bytes = 100000\n');
    expect(formatCodexDocLimitReport(report).join('\n')).toContain('UKit left it as it is');
    expect(mergeCodexDocLimit('\uFEFFa = 1\r\n', 40_960).text).toBe('\uFEFF# UKit: AGENTS.md is longer than the 32 KiB Codex reads by default (do not edit)\r\nproject_doc_max_bytes = 40960\r\n# /UKit AGENTS.md size\r\na = 1\r\n');
  });

  it('next to the context window block, a reinstall leaves the file as it is', async () => {
    agents(40_000);
    const budget = deriveHostBudget({ ...shipped, contextWindowTokens: 400_000 });
    const install = async () => { await applyCodexWindow({ projectRoot: dir, budget }); return applyCodexDocLimit({ projectRoot: dir }); };
    await install();
    const first = fs.readFileSync(file, 'utf8');
    expect(first).toContain('model_context_window = 400000');
    expect((await install()).status).toBe('unchanged');
    expect(fs.readFileSync(file, 'utf8')).toBe(first);
  });
});
