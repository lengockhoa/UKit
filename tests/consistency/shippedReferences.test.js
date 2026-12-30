import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Every path / subcommand a shipped instruction file names must resolve in an installed project.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith('.md')) out.push(p);
  }
  return out;
}

const shipped = [
  ...walk(abs('template_project/.claude')),
  ...walk(abs('template_project/.omp')),
  ...walk(abs('template_project/instructions')),
  ...walk(abs('template_user/playbooks')),
  abs('template_project/AGENTS.md'),
  abs('template_project/CLAUDE.md'),
].filter((p) => fs.existsSync(p));

const cliSource = fs.readFileSync(abs('src/cli/index.js'), 'utf8');
const subcommands = new Set([...cliSource.matchAll(/command === '([a-z-]+)'/g)].map((m) => m[1]));
const rel = (p) => path.relative(root, p);
const GUARD = /UKit repo|repo-only/i;

function lines(file) {
  return fs.readFileSync(file, 'utf8').split('\n').map((text, i) => ({ text, at: `${rel(file)}:${i + 1}` }));
}

describe('shipped instruction references resolve in an installed project', () => {
  it('collects the shipped markdown set', () => {
    expect(shipped.length).toBeGreaterThan(100);
    expect(subcommands.has('install')).toBe(true);
    expect(subcommands.has('mission')).toBe(true);
  });

  it('every backticked `ukit <subcommand>` is a real CLI subcommand', () => {
    const bad = [];
    for (const file of shipped) {
      for (const { text, at } of lines(file)) {
        for (const m of text.matchAll(/`ukit ([a-z][a-z-]*)/g)) {
          if (!subcommands.has(m[1])) bad.push(`${at} ukit ${m[1]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('every `node .claude/ukit/...mjs` script is shipped', () => {
    const bad = [];
    for (const file of shipped) {
      for (const { text, at } of lines(file)) {
        for (const m of text.matchAll(/node (\.claude\/ukit\/[\w./-]+\.mjs)/g)) {
          if (!fs.existsSync(abs(`template_project/${m[1]}`))) bad.push(`${at} ${m[1]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('repo-only doc files are never named without a UKit-repo-only guard', () => {
    const repoOnly = /docs\/(?:pstack|design|research)\/[A-Z][\w-]*\.md|docs\/plans\/[A-Z][\w-]*\.md|docs\/(?:INSTRUCTION_AUDIT|UKIT_CODEV_PRINCIPLES)\.md/;
    const bad = [];
    for (const file of shipped) {
      for (const { text, at } of lines(file)) {
        if (repoOnly.test(text) && !GUARD.test(text)) bad.push(`${at} ${text.match(repoOnly)[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('`yarn skill:audit init` is scoped to the UKit repo in the playbook', () => {
    const text = fs.readFileSync(abs('template_user/playbooks/skill-evaluation.md'), 'utf8');
    const line = text.split('\n').find((l) => l.includes('skill:audit init'));
    expect(line).toMatch(/UKit repo/);
  });

  it('omp RULES.md does not point at an uninstalled guide or call unic-decision local', () => {
    const text = fs.readFileSync(abs('template_project/.omp/RULES.md'), 'utf8');
    expect(text).not.toContain('UNIC_DECISION_GUIDE');
    expect(text).not.toContain('JEV/Lava');
  });
});
