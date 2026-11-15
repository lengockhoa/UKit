#!/usr/bin/env node
// Gold bench with the source-validity lane ON (3.5.3), in a temp copy of the repo.
//
// The lexical gold run (memory-gold.mjs, validity off) hides what validity does to
// recall when notes name files that were edited. This harness measures it:
//   1. copy docs/MEMORY.md, the files its bullets name, and the store config into a
//      temp dir (HOME is pointed at another temp dir; nothing in the real repo or
//      ~/.ukit is ever written),
//   2. capture anchors for every bullet that names an existing file,
//   3. append a harmless line to the files named by a seeded half of the anchored
//      bullets (mulberry32, fixed seed),
//   4. run the gold questions for: none (validity off), label (marker only),
//      mild (validity as a low-weight fusion lane) and hard (every changed below
//      every valid).
//
// Usage: node scripts/bench/memory-gold-validity.mjs [--seed N] [--share 0.5] [--out file]

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (rel) => import(pathToFileURL(path.join(REPO_ROOT, rel)).href);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function copyIfFile(rel, dest) {
  try {
    const st = await fs.stat(path.join(REPO_ROOT, rel));
    if (!st.isFile() || st.size > 1_000_000) return false;
    await fs.mkdir(path.dirname(path.join(dest, rel)), { recursive: true });
    await fs.copyFile(path.join(REPO_ROOT, rel), path.join(dest, rel));
    return true;
  } catch {
    return false;
  }
}

export async function runValidityGold({ seed = 20261115, share = 0.5 } = {}) {
  const { runGold } = await imp('scripts/bench/memory-gold.mjs');
  const { loadMarkdownDocs, resetMarkdownCacheForTests } = await imp('src/core/memory/recallEngine.js');
  const validity = await imp('template_project/.claude/ukit/runtime/memory-validity.mjs');

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gold-validity-'));
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gold-home-'));
  const prev = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    await copyIfFile('docs/MEMORY.md', tmp);
    // No config copy: defaults make the run hermetic. Records are copied so the
    // CLI lane sees the same eligible set as the lexical gold run.
    await copyIfFile('.ukit/storage/memory/v2/records.json', tmp);
    const docs = await loadMarkdownDocs(tmp, ['docs/MEMORY.md']);
    const named = new Map(); // bullet key -> [existing files]
    for (const doc of docs) {
      const files = [];
      for (const rel of validity.extractAnchors(doc).filter(validity.isFilePath)) {
        if (await copyIfFile(rel, tmp)) files.push(rel);
      }
      if (files.length) named.set(validity.anchorKey(doc), files);
    }
    const anchored = await validity.captureAnchors(tmp, docs);

    const keys = [...named.keys()].sort();
    const rand = mulberry32(seed);
    for (let i = keys.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [keys[i], keys[j]] = [keys[j], keys[i]];
    }
    const picked = keys.slice(0, Math.ceil(keys.length * share));
    const edited = new Set(picked.flatMap((k) => named.get(k)));
    for (const rel of [...edited].sort()) await fs.appendFile(path.join(tmp, rel), '\n// gold-validity bench edit\n');

    const after = await validity.withValidity(tmp, docs);
    const changedBullets = after.filter((d) => d.validity === 'changed').length;
    const out = {
      seed, share, bullets: docs.length, anchoredBullets: anchored, pickedBullets: picked.length,
      editedFiles: edited.size, changedBullets, modes: {},
    };
    for (const [label, on, rank] of [['none', false, 'mild'], ['label', true, 'label'], ['mild', true, 'mild'], ['hard', true, 'hard']]) {
      process.env.UKIT_MEMORY_VALIDITY_RANK = rank;
      resetMarkdownCacheForTests();
      const res = await runGold({ root: tmp, mode: 'inproc', validity: on });
      const { details, ...summary } = res;
      out.modes[label] = {
        answerInTop3: summary.answerInTop3, answerable: summary.answerable, abstained: summary.abstained,
        noAnswer: summary.noAnswer, failingAnswerable: summary.failingAnswerable,
      };
    }
    return out;
  } finally {
    delete process.env.UKIT_MEMORY_VALIDITY_RANK;
    delete process.env.UKIT_MEMORY_VALIDITY;
    for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await fs.rm(tmp, { recursive: true, force: true });
    await fs.rm(home, { recursive: true, force: true });
  }
}

const invoked = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invoked === import.meta.url) {
  const args = process.argv.slice(2);
  const get = (flag, d) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : d);
  runValidityGold({ seed: Number(get('--seed', 20261115)), share: Number(get('--share', 0.5)) })
    .then(async (r) => {
      console.log(JSON.stringify(r, null, 2));
      const out = get('--out', null);
      if (out) await fs.writeFile(out, `${JSON.stringify(r, null, 2)}\n`);
    })
    .catch((e) => { console.error(e); process.exit(2); });
}
