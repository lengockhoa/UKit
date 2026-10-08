import { readFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const HEADLINE_KEYS = ['subShare', 'subUncachedShare', 'contextAmplification', 'duplicateContextRatio', 'avgCallsPerTask'];
const MARKER = /<!--\s*HEADLINE\s+(\{[^\n]*\})\s*-->/;

function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (!['--doc', '--report'].includes(flag) || !args[i + 1] || args[i + 1].startsWith('--')) {
      throw new Error('usage: check-doc.mjs --doc <md> --report <json>');
    }
    if (options[flag]) throw new Error(`duplicate flag: ${flag}`);
    options[flag] = args[++i];
  }
  if (!options['--doc'] || !options['--report']) throw new Error('usage: check-doc.mjs --doc <md> --report <json>');
  return options;
}

async function checkDoc(docPath, reportPath) {
  let doc;
  let reportText;
  try {
    [doc, reportText] = await Promise.all([readFile(docPath, 'utf8'), readFile(reportPath, 'utf8')]);
  } catch (error) {
    console.error(`check-doc: ${error.message}`);
    return 2;
  }

  let report;
  try {
    report = JSON.parse(reportText);
  } catch {
    console.error('check-doc: report is not valid JSON');
    return 2;
  }
  const marker = doc.match(MARKER);
  if (!marker) {
    console.error('check-doc: missing HEADLINE marker');
    return 2;
  }
  let embedded;
  try {
    embedded = JSON.parse(marker[1]);
  } catch {
    console.error('check-doc: invalid HEADLINE JSON');
    return 2;
  }

  const mismatches = [];
  const headline = report?.headline;
  for (const key of HEADLINE_KEYS) {
    const actual = embedded[key];
    const expected = headline?.[key];
    if (actual === null || expected === null) {
      if (actual !== expected) mismatches.push(key);
    } else if (typeof actual !== 'number' || !Number.isFinite(actual) || typeof expected !== 'number' || !Number.isFinite(expected) || Math.abs(actual - expected) > 0.001 * Math.max(1, Math.abs(actual), Math.abs(expected))) {
      mismatches.push(key);
    }
  }

  for (let section = 1; section <= 17; section += 1) {
    if (!new RegExp(`^## ${section}\\.`, 'm').test(doc)) mismatches.push(`## ${section}.`);
  }
  for (let question = 1; question <= 16; question += 1) {
    if (!new RegExp(`\\bQ${question}\\b`).test(doc)) mismatches.push(`Q${question}`);
  }

  if (mismatches.length) {
    console.error(`check-doc: mismatch: ${[...new Set(mismatches)].join(', ')}`);
    return 1;
  }
  console.log('check-doc: headline and required markers match');
  return 0;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`check-doc: ${error.message}`);
    process.exitCode = 2;
    return;
  }
  process.exitCode = await checkDoc(options['--doc'], options['--report']);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main();
