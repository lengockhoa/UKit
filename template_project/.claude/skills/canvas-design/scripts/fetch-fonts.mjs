#!/usr/bin/env node
// Fetch optional canvas-design fonts on demand (dependency-free, OFL fonts only).
// Usage: node fetch-fonts.mjs --list | --all | <Family> [<Family> ...]
// Source: google/fonts at a pinned commit (immutable raw URLs). Every file is
// SHA-256 verified before it is written into ../canvas-fonts/.
import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, rename, writeFile, access, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PINNED_SHA = 'cc39c4c2c304bc368c9b7c311ea2bcc6013299fe';
export const REQUEST_TIMEOUT_MS = 30_000;
const RAW = `https://raw.githubusercontent.com/google/fonts/${PINNED_SHA}/ofl`;

const url = (dir, file) =>
  `${RAW}/${dir}/${file.replace(/\[/g, '%5B').replace(/\]/g, '%5D').replace(/,/g, '%2C')}`;

// local = file name written into canvas-fonts/. Variable fonts cover all weights.
const FAMILIES = {
  BricolageGrotesque: {
    dir: 'bricolagegrotesque',
    licenseSha256: '4b5a7d8f37f5602621c8a8d7358a6a2e71317e6c231c661e15aef0275d3e07ba',
    files: [{ local: 'BricolageGrotesque-Variable.ttf', remote: 'BricolageGrotesque[opsz,wdth,wght].ttf', sha256: '413e7357809ddd12fd80a96a8a396de0e401638d4acd3cb3e37532f0472ac682' }],
  },
  InstrumentSans: {
    dir: 'instrumentsans',
    licenseSha256: '9e27a72ed30eb49a08678f6a5d6ed98ec7ba5368f541637ee0683ec9134ef966',
    files: [
      { local: 'InstrumentSans-Variable.ttf', remote: 'InstrumentSans[wdth,wght].ttf', sha256: 'b24f1812584816958afcf22e22d08e44318c5e51651e25d2438efdde389b33b1' },
      { local: 'InstrumentSans-Italic-Variable.ttf', remote: 'InstrumentSans-Italic[wdth,wght].ttf', sha256: 'a74203cc5066a3b2f8de1a7b0887ef897773c2319dc86c911f8e85350cde0d07' },
    ],
  },
  InstrumentSerif: {
    dir: 'instrumentserif',
    licenseSha256: '129ed7618959716959f2941fdd5b49e0ad6e6c1d78726761786a00253d865521',
    files: [{ local: 'InstrumentSerif-Italic.ttf', remote: 'InstrumentSerif-Italic.ttf', sha256: '08939b8bdf534afec24ae0ef5e03f948940cd9a8fe08e7fecbad040e62327385' }],
  },
  JetBrainsMono: {
    dir: 'jetbrainsmono',
    licenseSha256: 'b2fe5e8987594e9ffd1d2ca52a2f5d73eb8335243893c5d6254b5ad69269591d',
    files: [
      { local: 'JetBrainsMono-Variable.ttf', remote: 'JetBrainsMono[wght].ttf', sha256: '48715a42ec242c21e9f02692891e147d022299a52e48d5e413e1a942193ffeda' },
      { local: 'JetBrainsMono-Italic-Variable.ttf', remote: 'JetBrainsMono-Italic[wght].ttf', sha256: '85ae2a5cd3f56baf1ce1c21a851322c58e3d8fbe8e8ad4a4d090a820dd7fe558' },
    ],
  },
  Lora: {
    dir: 'lora',
    licenseSha256: '1d9a970809ac804b582a6ce7f0ebc4e7fefcbfd7ff6299cad35ee656a21be716',
    files: [
      { local: 'Lora-Variable.ttf', remote: 'Lora[wght].ttf', sha256: '822a6621ccbe8d97d20ac88c1c41f5615c9c2c202eaa75f272cd452aac6475a7' },
      { local: 'Lora-Italic-Variable.ttf', remote: 'Lora-Italic[wght].ttf', sha256: '22d8d8854b53807aa664ca34f2031a9ed57a1d0dea296b8b96cdd3aad937a2b3' },
    ],
  },
  Outfit: {
    dir: 'outfit',
    licenseSha256: 'c676351bf8576b9aba743cd5eaa8c0e7ee0d51f805d720447b4df4ddb6a2e416',
    files: [{ local: 'Outfit-Variable.ttf', remote: 'Outfit[wght].ttf', sha256: 'fc7287273e66929776e2ba54f144fe699080bec29f61bf649d70d871468aeade' }],
  },
  Tektur: {
    dir: 'tektur',
    licenseSha256: 'ff4bb37f716836feb5038e1bf5c47e5a1946717fcfabb175086ed49f85ea47fd',
    files: [{ local: 'Tektur-Variable.ttf', remote: 'Tektur[wdth,wght].ttf', sha256: 'a4c451e5336874811267c2a514efa09bca7bc8cabf32a310f0b44e111eacb933' }],
  },
  YoungSerif: {
    dir: 'youngserif',
    licenseSha256: '737d8d343b674c6894f373de71a044b6782c130f2aebf180933d63ddf7a3dc19',
    files: [{ local: 'YoungSerif-Regular.ttf', remote: 'YoungSerif-Regular.ttf', sha256: '42bb2602364b28569fdce5eeb6ab3d81cf8090ba81b211f1229ed69f33155523' }],
  },
};

/** Flat manifest: [{ family, local, url, sha256, license }] */
export function buildManifest() {
  const out = [];
  for (const [family, def] of Object.entries(FAMILIES)) {
    for (const f of def.files) {
      out.push({ family, local: f.local, url: url(def.dir, f.remote), sha256: f.sha256, license: false });
    }
    out.push({ family, local: `${family}-OFL.txt`, url: url(def.dir, 'OFL.txt'), sha256: def.licenseSha256, license: true });
  }
  return out;
}

export function familyNames() {
  return Object.keys(FAMILIES);
}

/** Resolve a local name inside fontsDir; throws if it would escape. */
export function safeTarget(fontsDir, local) {
  const root = path.resolve(fontsDir);
  const target = path.resolve(root, local);
  if (path.dirname(target) !== root || local !== path.basename(local)) {
    throw new Error(`refusing to write outside canvas-fonts: ${local}`);
  }
  return target;
}

async function download(u) {
  const res = await fetch(u, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${u}`);
  return Buffer.from(await res.arrayBuffer());
}

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function main(argv) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const fontsDir = path.resolve(here, '..', 'canvas-fonts');
  const names = familyNames();
  if (argv.includes('--list') || argv.length === 0) {
    console.log('Available families (OFL, google/fonts @ ' + PINNED_SHA.slice(0, 12) + '):\n  ' + names.join('\n  '));
    console.log('\nUsage: node fetch-fonts.mjs <Family...> | --all');
    return 0;
  }
  const wanted = argv.includes('--all') ? names : argv;
  const unknown = wanted.filter((n) => !names.includes(n));
  if (unknown.length) {
    console.error(`Unknown family: ${unknown.join(', ')}. Use --list.`);
    return 1;
  }
  await mkdir(fontsDir, { recursive: true });
  for (const entry of buildManifest().filter((e) => wanted.includes(e.family))) {
    const target = safeTarget(fontsDir, entry.local);
    // Keep an already bundled licence file; it is the same OFL family text.
    if (entry.license && (await exists(target))) continue;
    const data = await download(entry.url);
    const got = createHash('sha256').update(data).digest('hex');
    if (got !== entry.sha256) throw new Error(`SHA-256 mismatch for ${entry.local}: expected ${entry.sha256}, got ${got}`);
    const tmp = `${target}.${process.pid}.tmp`;
    try {
      await writeFile(tmp, data);
      await rename(tmp, target);
    } catch (err) {
      await unlink(tmp).catch(() => {});
      throw err;
    }
    console.log(`fetched ${entry.local}`);
  }
  return 0;
}

// Both sides resolved: the skills folder is reached through a link (.codex/skills), and a path
// that only differs by that link must still run main().
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => { console.error(`fetch-fonts failed: ${err.message}`); process.exit(1); },
  );
}
