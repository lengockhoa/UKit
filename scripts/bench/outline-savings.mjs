#!/usr/bin/env node
/**
 * outline-savings.mjs — Signature Outline Layer (S8 measurement).
 *
 * Reports actual whole-file vs outline byte/line counts for this repo's top-3 suspects on a
 * representative query, so the CHANGELOG can quote a measured number instead of a guess.
 *
 * Usage:
 *   node scripts/bench/outline-savings.mjs ["<query>"] [--root <dir>] [--limit 3]
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { queryCodeIndex, getFileOutline } from '../../src/index/queryIndex.js';

const DEFAULT_QUERY = 'resolveContext';

async function main() {
  const args = process.argv.slice(2);
  const rootDir = path.resolve(readFlagValue(args, '--root') ?? process.cwd());
  const limitRaw = readFlagValue(args, '--limit');
  const limit = limitRaw === null ? 3 : Number.parseInt(limitRaw, 10);
  if (limitRaw !== null && (Number.isNaN(limit) || limit < 1)) {
    throw new Error(`invalid --limit value: "${limitRaw}" (expected a positive integer)`);
  }
  const query = collectPositionalArgs(args, ['--root', '--limit']) || DEFAULT_QUERY;

  await buildCodeIndex({ rootDir });
  const results = await queryCodeIndex({ rootDir, query, limit });

  if (results.length === 0) {
    console.log(`[bench:outline-savings] no matches for query "${query}"`);
    return;
  }

  let wholeFileBytes = 0;
  let wholeFileLines = 0;
  let outlineBytes = 0;
  let outlineLines = 0;

  for (const item of results) {
    const absolutePath = path.join(rootDir, item.filePath);
    const content = await fs.readFile(absolutePath, 'utf8');
    wholeFileBytes += Buffer.byteLength(content, 'utf8');
    wholeFileLines += content.split('\n').length;

    const outline = await getFileOutline({ rootDir, filePath: item.filePath, limit: Infinity });
    const rendered = renderOutline(outline);
    outlineBytes += Buffer.byteLength(rendered, 'utf8');
    outlineLines += rendered.length === 0 ? 0 : rendered.split('\n').length;
  }

  console.log(`[bench:outline-savings] query: "${query}", top-${results.length} suspects: ${results.map((r) => r.filePath).join(', ')}`);
  console.log(`whole-file read of top-${results.length} suspects : ${wholeFileBytes} bytes / ${wholeFileLines} lines`);
  console.log(`outline of top-${results.length} suspects         : ${outlineBytes} bytes / ${outlineLines} lines`);
}

function renderOutline(outline) {
  if (outline.length === 0) {
    return '';
  }
  const labels = outline.map((item) => String(item.line));
  const labelWidth = Math.max(...labels.map((label) => label.length)) + 1;
  const lines = ['   outline:'];
  for (const item of outline) {
    lines.push(`   ${String(item.line).padStart(labelWidth)}: ${item.signature ?? item.name}`);
  }
  return lines.join('\n');
}

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0) {
    const maybeValue = argv[exact + 1];
    if (!maybeValue || maybeValue.startsWith('--')) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return maybeValue;
  }
  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  return withEquals ? withEquals.slice(flag.length + 1) : null;
}

function collectPositionalArgs(argv, flagsWithValues = []) {
  return argv
    .filter((arg, index) => !isFlagOrValue(argv, index, flagsWithValues))
    .join(' ')
    .trim();
}

function isFlagOrValue(argv, index, flagsWithValues = []) {
  const arg = argv[index];
  if (!arg.startsWith('--')) {
    const prev = argv[index - 1];
    return Boolean(prev && flagsWithValues.includes(prev));
  }
  return true;
}

try {
  await main();
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}
