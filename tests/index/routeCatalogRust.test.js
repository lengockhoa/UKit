import { describe, it, expect } from 'vitest';
import { ROUTE_CATALOG } from '../../src/index/routeCatalog.js';

const rust = () => ROUTE_CATALOG.find((entry) => entry.id === 'rust');
const score = (type, text) => rust().signals
  .filter((signal) => signal.type === type && new RegExp(signal.regex.source, signal.regex.flags).test(text))
  .reduce((sum, signal) => sum + signal.score, 0);

describe('rust route entry (V5-16)', () => {
  it('is registered with the managed skill path', () => {
    expect(rust()).toMatchObject({ path: '.claude/skills/rust/SKILL.md' });
  });

  it.each(['Cargo.toml', 'Cargo.lock', 'crates/core/src/lib.rs', 'rust-toolchain.toml'])('routes file %s', (file) => {
    expect(score('file', file)).toBeGreaterThan(0);
  });

  it.each(['fix the cargo clippy warnings', 'bump a dependency in Cargo.toml', 'add a rust module'])('routes prompt "%s"', (prompt) => {
    expect(score('prompt', prompt.toLowerCase())).toBeGreaterThan(0);
  });

  it.each(['Rust crate lib.rs', 'publish to crates.io', 'cargo crate layout', 'bump the crate version'])('routes crate phrasing "%s"', (prompt) => {
    expect(score('prompt', prompt.toLowerCase())).toBeGreaterThan(0);
  });

  it.each(['crate logo css', 'fix the crates icon spacing', 'crate of beer label'])('does not route a bare crate word "%s"', (prompt) => {
    expect(score('prompt', prompt.toLowerCase())).toBe(0);
  });

  // V5-16 S35: the installed UserPromptSubmit hook routes from the prompt alone (no --target); a prompt that names a
  // Rust source file must still select the rust skill, as a prompt naming a .vue file selects frontend-vue.
  it.each(['fix the parser bug in src/parser.rs', 'why does crates/core/src/lib.rs panic?', 'tests/roundtrip.rs fails'])('routes a prompt naming a .rs file "%s"', (prompt) => {
    expect(score('prompt', prompt.toLowerCase())).toBeGreaterThan(0);
  });

  it.each(['update the users.rss feed', 'support rs-232 serial ports', 'fix the parser bug in src/parser.js'])('does not route a non-Rust lookalike "%s"', (prompt) => {
    expect(score('prompt', prompt.toLowerCase())).toBe(0);
  });

  it('does not route unrelated files or prompts', () => {
    expect(score('file', 'src/app.js')).toBe(0);
    expect(score('prompt', 'rename the button label')).toBe(0);
  });
});
