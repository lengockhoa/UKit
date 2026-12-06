#!/usr/bin/env node
// Deterministic skill audit for the release gate: every template_project/.claude/skills/<dir>/SKILL.md
// must have valid frontmatter (name == directory, non-empty description), a unique name, and every
// relative markdown link / `references/...` path it cites must exist. Pure fs; no model calls.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text.replace(/^﻿/, ''));
  if (!m) return null;
  const out = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^[>|][+-]?$/.test(v)) { // block scalar
      const parts = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      v = parts.join(' ');
    }
    out[kv[1]] = v.replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

function referencedPaths(body) {
  const refs = new Set();
  for (const m of body.matchAll(/\]\(([^)\s]+)\)/g)) {
    const t = m[1].split('#')[0];
    if (t && !/^[a-z][a-z0-9+.-]*:/i.test(t) && !t.startsWith('/')) refs.add(t);
  }
  for (const m of body.matchAll(/`((?:\.\/)?references\/[\w./-]+\.\w+)`/g)) refs.add(m[1]);
  return [...refs];
}

export function auditTemplateSkills(skillsDir) {
  const errors = [];
  const seen = new Map();
  let count = 0;
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('_')) continue; // _shared holds no skill
    const file = path.join(skillsDir, entry.name, 'SKILL.md');
    const rel = `${entry.name}/SKILL.md`;
    if (!fs.existsSync(file)) { errors.push(`${rel}: missing SKILL.md`); continue; }
    count++;
    const text = fs.readFileSync(file, 'utf8');
    const fm = parseFrontmatter(text);
    if (!fm) { errors.push(`${rel}: missing or malformed frontmatter`); continue; }
    if (!fm.name) errors.push(`${rel}: frontmatter name is empty`);
    else {
      if (fm.name !== entry.name) errors.push(`${rel}: name "${fm.name}" does not match directory "${entry.name}"`);
      if (seen.has(fm.name)) errors.push(`${rel}: duplicate name "${fm.name}" (also ${seen.get(fm.name)})`);
      else seen.set(fm.name, rel);
    }
    if (!fm.description || !fm.description.trim()) errors.push(`${rel}: frontmatter description (trigger) is empty`);
    const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
    for (const ref of referencedPaths(body)) {
      // Leaf skills may cite another skill's `references/x.md` ("see its references/..."): accept a
      // bare references/ path when exactly the cited file exists in some skill directory.
      const local = path.resolve(skillsDir, entry.name, ref);
      const elsewhere = /^(?:\.\/)?references\//.test(ref)
        && fs.readdirSync(skillsDir, { withFileTypes: true }).some((d) => d.isDirectory() && fs.existsSync(path.join(skillsDir, d.name, ref)));
      if (!fs.existsSync(local) && !elsewhere) errors.push(`${rel}: referenced file not found: ${ref}`);
    }
  }
  return { count, errors };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'template_project/.claude/skills');
  const { count, errors } = auditTemplateSkills(dir);
  if (errors.length) {
    for (const e of errors) console.error(`[skill-audit] ${e}`);
    console.error(`[skill-audit] FAILED: ${errors.length} problem(s) across ${count} skills`);
    process.exit(1);
  }
  console.log(`[skill-audit] ${count} skills OK`);
}
