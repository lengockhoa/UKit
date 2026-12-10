import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { loadSkillTombstones } from '../../template_project/.claude/ukit/index/lib/skill-tombstones.mjs';

// V5-16 #144/#344: a superseded managed implementation is retired only with a recorded replacement, and the
// shipped package holds none of the retired names while the Rust skill and native sources behave as documented.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILLS = path.join(ROOT, 'template_project/.claude/skills');
const tomb = loadSkillTombstones();

describe('managed retirement list versus remaining contents', () => {
  it('every retired skill has an existing replacement and no longer ships a directory', () => {
    expect(Object.keys(tomb).length).toBeGreaterThan(0);
    for (const [name, entry] of Object.entries(tomb)) {
      expect(fs.existsSync(path.join(SKILLS, name))).toBe(false);
      expect(entry.replacement).toBeTruthy();
      expect(fs.existsSync(path.join(SKILLS, entry.replacement, 'SKILL.md'))).toBe(true);
    }
  });

  it('npm pack contents hold no retired skill and ship the Rust skill, while JS fallbacks are deliberately kept', () => {
    const out = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' });
    const files = JSON.parse(out)[0].files.map((f) => f.path);
    for (const name of Object.keys(tomb)) expect(files.some((f) => f.includes(`.claude/skills/${name}/`))).toBe(false);
    expect(files).toContain('template_project/.claude/skills/rust/SKILL.md');
    // The JS implementations of the native ops are retained as the runtime fallback (nothing was retired for them).
    expect(files).toContain('template_project/.claude/ukit/index/lib/native.mjs');
    expect(files).toContain('template_project/.claude/ukit/index/lib/index-core.mjs');
  }, 120000);
});

describe('managed Rust skill content', () => {
  const text = fs.readFileSync(path.join(SKILLS, 'rust/SKILL.md'), 'utf8');
  it('documents the cargo workflow commands and the lock and toolchain policy', () => {
    for (const cmd of ['cargo check', 'cargo test', 'cargo clippy', 'cargo fmt --check', '--locked', 'cargo +<channel>', '--manifest-path', '-p <crate>', '--test <name>']) expect(text).toContain(cmd);
  });
  it('requires an availability check and a grep fallback before rust-analyzer or tree-sitter', () => {
    expect(text).toMatch(/Check availability first \(`command -v`\), and fall back to grep\/outline when absent/);
  });
  it('sends simple lookup to grep and outline and forbids assuming all features', () => {
    expect(text).toMatch(/Start with grep/);
    expect(text).toMatch(/Never assume `--all-features`/);
  });
  it('lists the same cargo test forms the verification plan emits', () => {
    expect(text).toContain('`deriveCargoCommands`');
    expect(text).toMatch(/Prefer the narrow command first/);
  });
});
