import { analyzeTextFile, normalizeNewlinesForProfile, publicTextProfile } from '../runtime/text-profile.mjs';
import { buildLineWindow, countOccurrences, lineNumberForIndex, resolveProjectFile, summarizeSnippet } from '../runtime/safe-patch-core.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

function parseArgs(argv = process.argv.slice(2)) {
  const args = { json: false, contextLines: 3 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') args.json = true;
    else if (arg === '--file') args.file = argv[++i];
    else if (arg === '--query' || arg === '--anchor') args.query = argv[++i];
    else if (arg === '--context-lines') args.contextLines = Number(argv[++i]);
    else if (arg === '--start-line') args.startLine = Number(argv[++i]);
    else if (arg === '--end-line') args.endLine = Number(argv[++i]);
    else if (arg === '--help' || arg === '-h') args.help = true;
  }
  return args;
}

function usage() {
  return 'Usage: node .claude/ukit/index/anchor-search.mjs --file <path> --query <anchor> [--json] [--context-lines N]';
}

export async function searchAnchor({ projectRoot = process.cwd(), filePath, query, contextLines = 3, startLine = null, endLine = null } = {}) {
  const resolved = resolveProjectFile(projectRoot, filePath);
  if (!resolved) throw new Error('Missing --file.');
  if (!query) throw new Error('Missing --query.');

  const profile = await analyzeTextFile(resolved.absolute);
  if (profile.binaryLike || !profile.utf8Valid) {
    return {
      status: 'non-text',
      file: resolved.relative,
      query,
      count: 0,
      matches: [],
      profile: publicTextProfile(profile),
    };
  }

  const occurrence = countOccurrences(profile.text, normalizeNewlinesForProfile(query, profile));
  let matches = occurrence.indexes.map((index) => {
    const line = lineNumberForIndex(profile.text, index);
    const window = buildLineWindow(profile.text, line, 0);
    return { index, line, snippet: summarizeSnippet(window.text, 160) };
  });

  if (Number.isFinite(startLine) || Number.isFinite(endLine)) {
    const minLine = Number.isFinite(startLine) ? startLine : 1;
    const maxLine = Number.isFinite(endLine) ? endLine : Number.MAX_SAFE_INTEGER;
    matches = matches.filter((match) => match.line >= minLine && match.line <= maxLine);
  }

  const count = matches.length;
  const status = count === 1 ? 'unique' : count === 0 ? 'not-found' : 'ambiguous';
  const firstLine = matches[0]?.line ?? 1;
  return {
    status,
    file: resolved.relative,
    query,
    count,
    matches,
    ...(count === 1 ? { window: buildLineWindow(profile.text, firstLine, Number.isFinite(contextLines) ? contextLines : 3) } : {}),
    profile: publicTextProfile(profile),
  };
}

async function main() {
  const args = parseArgs();
  if (args.help || !args.file || !args.query) {
    const help = usage();
    process.stdout.write(args.json ? `${JSON.stringify({ help })}\n` : `${help}\n`);
    return;
  }
  const result = await searchAnchor({
    projectRoot: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
    filePath: args.file,
    query: args.query,
    contextLines: args.contextLines,
    startLine: args.startLine,
    endLine: args.endLine,
  });
  if (args.json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else {
    process.stdout.write(`[ukit:anchor] status=${result.status} count=${result.count} file=${result.file} query=${JSON.stringify(result.query)}\n`);
    for (const match of result.matches.slice(0, 5)) {
      process.stdout.write(`- line ${match.line}: ${match.snippet}\n`);
    }
  }
}

if (process.argv[1] && path.basename(fileURLToPath(import.meta.url)) === path.basename(process.argv[1])) {
  // A reader that stops early (`| head`) closes the pipe: that ends the run, it is not a crash.
  process.stdout.on('error', (error) => {
    if (error.code !== 'EPIPE') throw error;
    process.exit(process.exitCode ?? 0);
  });
  main().catch((error) => {
    process.stderr.write(`[ukit:anchor] ERROR: ${error?.message || error}\n`);
    process.exit(1);
  });
}
