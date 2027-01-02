// Cap23 requirement 779: an update interrupted while it registers the MCP server leaves .mcp.json and .codex/config.toml whole,
// either the old content or the new content, never a torn file. The interruption is real: a child process is killed by the
// UKIT_TEST_CRASH_AT=pre-rename hook of writeFileAtomic after the temp file is written and before the rename publishes it.
// Cases: 5
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const MODULE = pathToFileURL(path.resolve('src/core/codeModeRegistration.js')).href;
const OWNER = JSON.stringify({ mcpServers: { other: { command: 'x' } } }, null, 2);
const TOML = '[mcp_servers.mine]\ncommand = "y"\n';

function register(root, home, crash) {
  const code = `import { registerCodeMode } from ${JSON.stringify(MODULE)}; console.log(JSON.stringify(await registerCodeMode({ projectRoot: process.argv[1], env: {}, home: process.argv[2] })));`;
  return spawnSync(process.execPath, ['--input-type=module', '-e', code, root, home], { encoding: 'utf8', env: { ...process.env, ...(crash ? { UKIT_TEST_CRASH_AT: 'pre-rename' } : { UKIT_TEST_CRASH_AT: '' }) } });
}
const read = (root, rel) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8') : null);
const strays = (root) => fs.readdirSync(root).filter((n) => /\.tmp-/.test(n));

describe('interrupted registration (779)', () => {
  it('killed after the temp write and before the rename: an existing .mcp.json is byte-for-byte the old file', () => {
    const { root, home } = mkProject({ '.mcp.json': OWNER });
    const r = register(root, home, true);
    expect(r.status).toBe(1);
    expect(read(root, '.mcp.json')).toBe(OWNER);
    expect(JSON.parse(read(root, '.mcp.json')).mcpServers['ukit-codemode']).toBeUndefined();
  });

  it('killed while creating .mcp.json: no .mcp.json appears, so no half-written file can be parsed by the host', () => {
    const { root, home } = mkProject();
    expect(register(root, home, true).status).toBe(1);
    expect(read(root, '.mcp.json')).toBeNull();
    expect(strays(root).length).toBeGreaterThan(0); // the unpublished temp file is the only trace
  });

  it('the next registration completes from the interrupted state and leaves one valid entry', () => {
    const { root, home } = mkProject({ '.mcp.json': OWNER });
    register(root, home, true);
    const r = register(root, home, false);
    expect(r.status).toBe(0);
    const doc = JSON.parse(read(root, '.mcp.json'));
    expect(Object.keys(doc.mcpServers).sort()).toEqual(['other', 'ukit-codemode']);
  });

  it('killed while writing the second file: .mcp.json is the complete new content and .codex/config.toml the old one', () => {
    const { root, home } = mkProject({ '.mcp.json': OWNER, '.codex/config.toml': TOML });
    expect(register(root, home, false).status).toBe(0);
    // drop our block from Codex only, then crash during the re-registration of that file: .mcp.json is unchanged (no write), codex write is cut
    fs.writeFileSync(path.join(root, '.codex/config.toml'), TOML);
    expect(register(root, home, true).status).toBe(1);
    expect(read(root, '.codex/config.toml')).toBe(TOML);
    expect(JSON.parse(read(root, '.mcp.json')).mcpServers['ukit-codemode']).toEqual({ command: 'node', args: ['.claude/ukit/codemode/server.mjs'] });
  });

  it('a completed registration is byte-stable on a repeat run (no rewrite, so nothing to interrupt)', () => {
    const { root, home } = mkProject({ '.mcp.json': OWNER, '.codex/config.toml': TOML });
    register(root, home, false);
    const once = [read(root, '.mcp.json'), read(root, '.codex/config.toml')];
    const again = register(root, home, true); // a crash hook armed: exits 0 because nothing is written
    expect(again.status).toBe(0);
    expect([read(root, '.mcp.json'), read(root, '.codex/config.toml')]).toEqual(once);
  });
});
