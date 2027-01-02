// An owner's inline/dotted `ukit-codemode` entry in .codex/config.toml is never duplicated, and disable removes only UKit's block.
import { describe, expect, it } from 'vitest';
import { mergeCodexToml } from '../../src/core/codeModeRegistration.js';

const INLINE = '[mcp_servers]\nukit-codemode = { command = "mine", args = ["x"] }\nother = { command = "o" }\n';

describe('mergeCodexToml with an owner entry of the same name', () => {
  it.each([
    ['inline value under [mcp_servers]', INLINE],
    ['quoted inline key', '[mcp_servers]\n"ukit-codemode" = { command = "mine" }\n'],
    ['dotted key at top level', 'mcp_servers.ukit-codemode = { command = "mine" }\n'],
    ['dotted quoted key', "mcp_servers.'ukit-codemode' = { command = \"mine\" }\n"],
    ['CRLF file', '[mcp_servers]\r\nukit-codemode = { command = "mine" }\r\n'],
  ])('leaves %s untouched on enable and reports kept', (_name, text) => {
    const r = mergeCodexToml(text, true);
    expect(r.status).toBe('kept');
    expect(r.text).toBe(text);
  });
  it('disable never touches the owner entry', () => {
    const r = mergeCodexToml(INLINE, false);
    expect(r).toEqual({ status: 'absent', text: INLINE });
  });
  it('a same-named key in an unrelated table is not the owner entry', () => {
    const r = mergeCodexToml('[other]\nukit-codemode = 1\n', true);
    expect(r.status).toBe('written');
    expect(r.text).toContain('[mcp_servers.ukit-codemode]');
  });
  it('enable then disable restores the original when no inline entry exists', () => {
    const base = '[mcp_servers]\nother = { command = "o" }\n';
    const on = mergeCodexToml(base, true);
    expect(on.status).toBe('written');
    expect(mergeCodexToml(on.text, false).text).toBe(base);
  });
  it('UKit block is removed while the owner inline entry stays (mixed file)', () => {
    const on = mergeCodexToml('[a]\nb = 1\n', true).text;
    const mixed = `${on}\n[mcp_servers]\nkeep = { command = "k" }\n`;
    const off = mergeCodexToml(mixed, false);
    expect(off.status).toBe('removed');
    expect(off.text).toContain('keep = { command = "k" }');
    expect(off.text).not.toContain('ukit-codemode');
  });
});
