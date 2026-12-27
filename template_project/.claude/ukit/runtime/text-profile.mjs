import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

export function analyzeTextBuffer(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer ?? '');
  const hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const body = hasBom ? bytes.subarray(3) : bytes;
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const binaryLike = looksBinaryLike(body);

  let text = '';
  let utf8Valid = false;
  let decodeError = null;
  if (!binaryLike) {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(body);
      utf8Valid = true;
    } catch (error) {
      decodeError = error?.message || String(error);
    }
  }

  const newline = utf8Valid ? detectNewlineStyle(text) : 'unknown';
  const hasFinalNewline = utf8Valid ? /(?:\r\n|\n|\r)$/.test(text) : false;
  const shebangHasBom = hasBom && body.length >= 2 && body[0] === 0x23 && body[1] === 0x21;

  return {
    hasBom,
    newline,
    hasFinalNewline,
    binaryLike,
    utf8Valid,
    sha256,
    size: bytes.length,
    text,
    bodySize: body.length,
    shebangHasBom,
    ...(decodeError ? { decodeError } : {}),
  };
}

export async function analyzeTextFile(filePath) {
  const buffer = await fs.readFile(filePath);
  return analyzeTextBuffer(buffer);
}

export function publicTextProfile(profile) {
  return {
    hasBom: Boolean(profile?.hasBom),
    newline: profile?.newline ?? 'unknown',
    hasFinalNewline: Boolean(profile?.hasFinalNewline),
    binaryLike: Boolean(profile?.binaryLike),
    utf8Valid: Boolean(profile?.utf8Valid),
    sha256: profile?.sha256 ?? '',
    size: Number(profile?.size ?? 0),
    shebangHasBom: Boolean(profile?.shebangHasBom),
  };
}

export function encodeTextWithProfile(text, profile = {}) {
  const encoded = Buffer.from(String(text ?? ''), 'utf8');
  return profile.hasBom ? Buffer.concat([UTF8_BOM, encoded]) : encoded;
}

export function normalizeNewlinesForProfile(text, profile = {}) {
  const value = String(text ?? '');
  if (profile.newline === 'LF') return value.replace(/\r\n/g, '\n');
  if (profile.newline !== 'CRLF' && profile.newline !== 'CR') {
    return value;
  }

  const normalized = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (profile.newline === 'CR') {
    return normalized.replace(/\n/g, '\r');
  }
  return normalized.replace(/\n/g, '\r\n');
}

export async function writeTextWithProfile(filePath, text, profile = {}) {
  await fs.writeFile(filePath, encodeTextWithProfile(text, profile));
}

function detectNewlineStyle(text) {
  const crlf = (text.match(/\r\n/g) || []).length;
  const bareLf = (text.match(/(?<!\r)\n/g) || []).length;
  const bareCr = (text.match(/\r(?!\n)/g) || []).length;
  const styles = [crlf > 0 ? 'CRLF' : null, bareLf > 0 ? 'LF' : null, bareCr > 0 ? 'CR' : null].filter(Boolean);
  if (styles.length === 0) return 'none';
  if (styles.length === 1) return styles[0];
  return 'mixed';
}

function looksBinaryLike(buffer) {
  if (!buffer || buffer.length === 0) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0) return true;
    if (byte < 0x09) suspicious += 1;
    if (byte > 0x0d && byte < 0x20) suspicious += 1;
  }
  return suspicious / sample.length > 0.15;
}

function parseArgs(argv = process.argv.slice(2)) {
  const args = { json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') args.json = true;
    else if (arg === '--file') args.file = argv[++i];
    else if (arg === '--help' || arg === '-h') args.help = true;
  }
  return args;
}

async function main() {
  const args = parseArgs();
  if (args.help || !args.file) {
    const help = 'Usage: node text-profile.mjs --file <path> [--json]';
    process.stdout.write(args.json ? `${JSON.stringify({ help })}\n` : `${help}\n`);
    return;
  }
  const profile = publicTextProfile(await analyzeTextFile(args.file));
  if (args.json) {
    process.stdout.write(`${JSON.stringify({ profile })}\n`);
  } else {
    process.stdout.write(`[ukit:text-profile] ${args.file} bom=${profile.hasBom ? 'yes' : 'no'} newline=${profile.newline} utf8=${profile.utf8Valid ? 'valid' : 'invalid'} bytes=${profile.size}\n`);
  }
}

if (process.argv[1] && path.basename(fileURLToPath(import.meta.url)) === path.basename(process.argv[1])) {
  main().catch((error) => {
    process.stderr.write(`[ukit:text-profile] ERROR: ${error?.message || error}\n`);
    process.exit(1);
  });
}
