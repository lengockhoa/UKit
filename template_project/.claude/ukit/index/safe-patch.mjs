import fs from 'node:fs/promises';
import { analyzeTextFile, normalizeNewlinesForProfile, publicTextProfile, writeTextWithProfile } from '../runtime/text-profile.mjs';
import { buildLineWindow, countOccurrences, lineNumberForIndex, resolveProjectFile } from '../runtime/safe-patch-core.mjs';
import { searchAnchor } from './anchor-search.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';

function parseArgs(argv = process.argv.slice(2)) {
  const args = { json: false, contextLines: 8 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') args.json = true;
    else if (arg === '--file') args.file = argv[++i];
    else if (arg === '--anchor') args.anchor = argv[++i];
    else if (arg === '--old') args.oldString = argv[++i];
    else if (arg === '--new') args.newString = argv[++i];
    else if (arg === '--expect-sha') args.expectSha = argv[++i];
    else if (arg === '--context-lines') args.contextLines = Number(argv[++i]);
    else if (arg === '--help' || arg === '-h') args.help = true;
  }
  return args;
}

function usage() {
  return 'Usage: node .claude/ukit/index/safe-patch.mjs --file <path> --anchor <unique-anchor> --old <text> --new <text> [--json]';
}

export async function applySafePatch({ projectRoot = process.cwd(), filePath, anchor, oldString, newString, contextLines = 8, expectSha } = {}) {
  const resolved = resolveProjectFile(projectRoot, filePath);
  if (!resolved) throw new Error('Missing --file.');
  if (!anchor) throw new Error('Missing --anchor.');
  if (!oldString) throw new Error('Missing --old.');

  // Optional staleness guard: sha256 (hex) of the file bytes as the caller last read them.
  // A mismatch means the file changed since that snapshot; refuse before touching anything.
  if (expectSha) {
    const actual = createHash('sha256').update(await fs.readFile(resolved.absolute)).digest('hex');
    if (actual !== String(expectSha).toLowerCase()) {
      throw new Error('Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    }
  }

  const anchorResult = await searchAnchor({ projectRoot, filePath, query: anchor, contextLines });
  if (anchorResult.status !== 'unique') {
    throw new Error(`Anchor is ${anchorResult.status}; expected unique anchor before patching.`);
  }

  const beforeProfile = await analyzeTextFile(resolved.absolute);
  if (beforeProfile.binaryLike || !beforeProfile.utf8Valid) {
    throw new Error('Target is not strict UTF-8 text; refusing safe patch.');
  }

  const oldForProfile = normalizeNewlinesForProfile(oldString, beforeProfile);
  const newForProfile = normalizeNewlinesForProfile(newString ?? '', beforeProfile);
  const occurrence = countOccurrences(beforeProfile.text, oldForProfile);
  if (occurrence.count !== 1) {
    throw new Error(`Patch old text occurrence is ${occurrence.count}; expected exactly 1.`);
  }

  const anchorLine = anchorResult.matches[0].line;
  const oldLine = lineNumberForIndex(beforeProfile.text, occurrence.indexes[0]);
  const window = buildLineWindow(beforeProfile.text, anchorLine, Number.isFinite(contextLines) ? contextLines : 8);
  if (oldLine < window.startLine || oldLine > window.endLine) {
    throw new Error('Patch old text is outside the bounded anchor window.');
  }

  // BUG-C90-01 (FR-003): the string form of .replace treats $-sequences in the
  // replacement as patterns ($&, $', $`, $1, $<name>) — a function replacer
  // returns the new text verbatim, so `${x}`/`$&` land literally in the file.
  const nextText = beforeProfile.text.replace(oldForProfile, () => newForProfile);
  await writeTextWithProfile(resolved.absolute, nextText, beforeProfile);
  const afterProfile = await analyzeTextFile(resolved.absolute);

  return {
    status: 'patched',
    file: resolved.relative,
    anchor,
    before: { profile: publicTextProfile(beforeProfile) },
    after: { profile: publicTextProfile(afterProfile) },
  };
}

async function main() {
  const args = parseArgs();
  if (args.help || !args.file || !args.anchor || !args.oldString) {
    const help = usage();
    process.stdout.write(args.json ? `${JSON.stringify({ help })}\n` : `${help}\n`);
    return;
  }
  const result = await applySafePatch({
    projectRoot: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
    filePath: args.file,
    anchor: args.anchor,
    oldString: args.oldString,
    newString: args.newString ?? '',
    contextLines: args.contextLines,
    expectSha: args.expectSha,
  });
  if (args.json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else {
    process.stdout.write(`[ukit:safe-patch] patched ${result.file} anchor=${JSON.stringify(result.anchor)} newline=${result.after.profile.newline} bom=${result.after.profile.hasBom ? 'yes' : 'no'}\n`);
  }
}

if (process.argv[1] && path.basename(fileURLToPath(import.meta.url)) === path.basename(process.argv[1])) {
  main().catch((error) => {
    process.stderr.write(`[ukit:safe-patch] ERROR: ${error?.message || error}\n`);
    process.exit(1);
  });
}
