// sensitive-data-guard.mjs — C40 TASK-002 port of sensitive-data-guard.sh's
// inline-node scan + salvage glue into a dual-mode module (SPEC §FR-005, §8):
//
//   * `runHook(ctx)` — in-proc chain step. ctx = { payload, payloadText,
//     projectRoot, env, deadlineMs, signal } -> { code, stdout, stderr }.
//     Byte-identical verdicts to the .sh: detection -> code 2 + same stderr
//     BLOCKED lines + same systemMessage JSON; clean -> code 0 empty; crash or
//     deadline -> the same fail-closed refusals (BUG-C21-03 parity).
//   * `isDirectRun()` CLI mode — the .sh thin wrapper execs
//     `node sensitive-data-guard.mjs` with the exact env contract the heredoc
//     consumed (INPUT_FILE PROJECT_ROOT SCRIPT_PATH UKIT_HOOK_DEADLINE_MS
//     UKIT_SALVAGE_ACTIVE UKIT_SALVAGED_EVENT UKIT_SALVAGED_TOOL_NAME
//     UKIT_SALVAGED_FIELD_NAME UKIT_SALVAGED_FIELD_VALUE).
//
// FAIL-CLOSED on detection (code 2). Never echoes the detected value — labels
// only, values withheld (leak-safe scanner contract). Fails open only when
// there is nothing to scan (malformed stdin with no degraded flag, no channel).
// Truncated input is NEVER scanned partial: the degraded path salvages only
// provably-complete fields via ukit/runtime/hook-field-salvage.mjs and refuses
// fail-closed otherwise.
//
// User escape hatches (explicit human action only):
//   - security.sensitiveDataGate=false in .ukit/storage/config.json
//   - .ukit/storage/security/allowlist.json { values:[sha256...], paths:[...] }

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { salvageField } from '../ukit/runtime/hook-field-salvage.mjs';

export const hookFailClosed = true;

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SCANNER_PATH = path.join(MODULE_DIR, '..', 'ukit', 'runtime', 'sensitive-value-scanner.mjs');

// --- byte-pinned verdicts (parity with the .sh) -----------------------------
const SALVAGE_REFUSAL = {
  code: 2,
  stdout:
    '{"systemMessage":"UKit sensitive-data gate blocked this call: the tool-call payload was truncated or stalled during stdin staging and its scanned field could not be recovered intact, so it was never scanned. Fail-closed — reduce the payload or check for a stalled producer."}\n',
  stderr:
    'BLOCKED (sensitive data gate): truncated/stalled payload; scanned field unrecoverable — refused fail-closed.\n',
};
const TIMEOUT_REFUSAL = {
  code: 2,
  stdout:
    '{"systemMessage":"UKit sensitive-data gate timed out before finishing its scan; blocked fail-closed rather than pass an uninspected payload."}\n',
  stderr:
    'BLOCKED (sensitive data gate): scan timed out; blocked fail-closed rather than pass an uninspected payload.\n',
};
const crashRefusal = (detail) => ({
  code: 2,
  stdout:
    '{"systemMessage":"UKit sensitive-data gate crashed before finishing its scan; blocked fail-closed rather than pass an uninspected payload. Run `ukit install` if this repeats."}\n',
  stderr: `BLOCKED (sensitive data gate): scanner process ${detail}; payload never inspected (fail-closed).\n`,
});
const SCANNER_UNAVAILABLE = {
  code: 2,
  stdout:
    '{"systemMessage":"UKit blocked this call: the sensitive-data scanner module is unavailable (fail-closed). Run `ukit install`."}\n',
  stderr:
    'BLOCKED (sensitive data gate unavailable): the shared scanner module ' +
    'ukit/runtime/sensitive-value-scanner.mjs is missing or failed to load, ' +
    'so this payload cannot be proven clean. Run `ukit install` to restore it.\n',
};

// Inner early-verdict propagation (the heredoc called process.exit; the module
// returns a verdict instead).
class VerdictSignal extends Error {
  constructor(verdict) {
    super('verdict');
    this.verdict = verdict;
  }
}

// TASK-003 degraded-path salvage: reconstruct just enough payload from the
// provably-COMPLETE salvaged fields. In-proc mode salvages straight from the
// truncated payloadText via salvageField; CLI mode consumes the bash-salvaged
// UKIT_SALVAGED_* env (identical semantics). Any salvage gap refuses fail-closed
// — a partial field is never scanned.
function salvageValue(env, text, dotPath) {
  if (env.UKIT_SALVAGE_ACTIVE === '1') {
    const v = env[dotPath.env];
    return v === undefined ? null : v;
  }
  const r = salvageField(text, dotPath.field);
  return r.complete ? r.value : null;
}

function reconstructSalvagedPayload(payload, { env, rawText }) {
  const event = salvageValue(env, rawText, { env: 'UKIT_SALVAGED_EVENT', field: 'hook_event_name' });
  if (!event) return false;
  payload.hook_event_name = event;
  if (event === 'PreToolUse') {
    const toolName = salvageValue(env, rawText, { env: 'UKIT_SALVAGED_TOOL_NAME', field: 'tool_name' });
    if (!toolName) return false;
    const fieldName = { Read: 'file_path', Grep: 'path', Bash: 'command' }[toolName];
    if (!fieldName) return false;
    const value = salvageValue(env, rawText, {
      env: 'UKIT_SALVAGED_FIELD_VALUE',
      field: `tool_input.${fieldName}`,
    });
    if (value === null) return false;
    payload.tool_name = toolName;
    payload.tool_input = { [fieldName]: value };
    return true;
  }
  if (event === 'UserPromptSubmit') {
    const value = salvageValue(env, rawText, { env: 'UKIT_SALVAGED_FIELD_VALUE', field: 'prompt' });
    if (value === null) return false;
    payload.prompt = value;
    return true;
  }
  return false;
}

// --- the scan itself (verbatim port of the .sh heredoc) ----------------------
async function evaluate({ rawInput, projectRoot, env }) {
  const payload = (() => {
    try {
      const parsed = JSON.parse(rawInput);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  })();

  // Degraded input: env salvage (bash wrapper recovered fields) applies on top
  // of a parsed payload exactly like the heredoc. In-proc truncated-payloadText
  // salvage happens in runHook before evaluate is called.
  if (env.UKIT_SALVAGE_ACTIVE === '1' && env.UKIT_SALVAGED_EVENT) {
    payload.hook_event_name = env.UKIT_SALVAGED_EVENT;
    if (env.UKIT_SALVAGED_EVENT === 'PreToolUse' && env.UKIT_SALVAGED_TOOL_NAME) {
      payload.tool_name = env.UKIT_SALVAGED_TOOL_NAME;
      payload.tool_input = {};
      if (env.UKIT_SALVAGED_FIELD_NAME) {
        payload.tool_input[env.UKIT_SALVAGED_FIELD_NAME] = env.UKIT_SALVAGED_FIELD_VALUE;
      }
    } else if (env.UKIT_SALVAGED_EVENT === 'UserPromptSubmit') {
      payload.prompt = env.UKIT_SALVAGED_FIELD_VALUE;
    }
  }

  const readJsonSafe = async (filePath, fallback) => {
    try {
      return JSON.parse((await fsp.readFile(filePath, 'utf8')).replace(/^\uFEFF/, ''));
    } catch {
      return fallback;
    }
  };

  const config = await readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'config.json'), null);
  if (config && config.security && config.security.sensitiveDataGate === false) {
    return { code: 0, stdout: '', stderr: '' };
  }

  const allowlist = (await readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'security', 'allowlist.json'), null)) || {};
  const allowedValueHashes = new Set(
    Array.isArray(allowlist.values)
      ? allowlist.values.filter((v) => typeof v === 'string').map((v) => v.trim().toLowerCase())
      : [],
  );
  const allowedPaths = Array.isArray(allowlist.paths) ? allowlist.paths.filter((p) => typeof p === 'string') : [];

  const sha256 = (value) => createHash('sha256').update(value).digest('hex');

  const pathAllowed = (filePath) => {
    const normalized = String(filePath).replace(/\\/g, '/').trim();
    let relative = normalized;
    try {
      relative = path.relative(projectRoot, normalized);
    } catch {
      // keep normalized
    }
    return allowedPaths.some((allowed) => allowed === normalized || allowed === relative);
  };

  // --- high-confidence secret value scan (shared runtime module) ---
  const SCANNER_PATH = env.SCRIPT_PATH || DEFAULT_SCANNER_PATH;
  let scannerModule = null;
  let scannerTried = false;
  const loadScanner = async () => {
    if (scannerTried) return scannerModule;
    scannerTried = true;
    try {
      scannerModule = await import(pathToFileURL(SCANNER_PATH).href);
    } catch {
      scannerModule = null;
    }
    return scannerModule;
  };

  const blockScannerUnavailable = () => {
    throw new VerdictSignal(SCANNER_UNAVAILABLE);
  };

  // --- secret file classification ---
  const classifySecretFile = (filePath) => {
    if (typeof filePath !== 'string' || !filePath.trim()) return null;
    const normalized = filePath.replace(/\\/g, '/').trim();
    const rawBase = normalized.split('/').pop();
    if (!rawBase) return null;
    const base = rawBase.toLowerCase();
    // .env* placeholders that carry no secrets by convention: any dotenv file
    // whose basename marks it a non-secret distributable — .env.example,
    // .env.example.local, .env.examples, .env.sample, .env.dist,
    // .env.template, .env.dev.example. The marker must appear after the
    // '.env' prefix so a real env file can never dodge by containing the word
    // earlier (there is nothing before '.env' in the basename anyway — the
    // check is anchored on the dotenv name itself).
    if (/^\.env[._-]?.*\b(example|examples|sample|template|dist)\b/i.test(base)) return null;
    if (base === '.env' || base.startsWith('.env.')) return 'dotenv/secret env file';
    if (base === 'environ' && /(^|\/)proc\/[^/]+\/environ$/.test(normalized)) return 'process environment dump';
    if (base.endsWith('.pub') || base.endsWith('.public')) return null;
    // `_sk` keys (security-key backed) are private keys too; protect-files.mjs KEY_NAMES / KEY_EXT list the same names.
    if (/^id_(rsa|dsa|ecdsa|ed25519)(_sk)?(\.|$)/.test(base)) return 'SSH private key';
    if (/\.(pem|key|p12|pfx|keystore|jks|ppk)$/.test(base)) return 'key/certificate file';
    // the GnuPG 1.x secret keyring (2.x keeps `private-keys-v1.d/<grip>.key`, matched above)
    if (base === 'secring.gpg') return 'GnuPG secret key';
    if (/^credentials\.(json|ya?ml|txt|ini)$/.test(base)) return 'credentials file';
    if (/^service[_-]?account.*\.json$/.test(base)) return 'service-account key file';
    // protect-files.mjs refuses writes to the same stores (STORE_NAMES / STORE_DIRS): reading one leaks the same tokens.
    if (base === '.npmrc' || base === '.netrc' || base === '_netrc' || base === '.pypirc' || base === '.htpasswd' || base === '.git-credentials' || base === '.pgpass') return 'credentials file';
    if (/(^|\/)\.docker\/config\.json$/i.test(normalized) || /(^|\/)\.kube\/config$/i.test(normalized)) return 'credentials file';
    if (/^secrets?\.(json|ya?ml|txt|ini|env)$/.test(base)) return 'secrets file';
    if (/(^|\/)\.aws\/credentials$/i.test(normalized)) return 'AWS credentials file';
    return null;
  };

  // `cat .env*`, `cat .e?v` and `cat {.env,x}` name the file as surely as `cat .env`: the shell
  // expands them before the verb runs. Quoted words are not expanded, so they are left alone.
  const DOTENV_NAMES = ['.env', '.env.local', '.env.production'];
  const expandedSecret = (rawToken) => {
    if (/["'\\]/.test(rawToken) || !/[*?[{]/.test(rawToken)) return null;
    let words = [rawToken];
    for (let round = 0; round < 4; round += 1) {
      words = words.flatMap((w) => {
        const m = /^(.*?)(?<!\$)\{([^{}]*,[^{}]*)\}(.*)$/.exec(w);
        return m ? m[2].split(',').map((alt) => m[1] + alt + m[3]) : [w];
      }).slice(0, 32);
    }
    for (const word of words) {
      const cut = word.lastIndexOf('/') + 1;
      const dir = word.slice(0, cut);
      const base = word.slice(cut);
      let names = [base];
      // a leading `*` or `?` never matches a dotfile
      if (/[*?[]/.test(base) && base.startsWith('.')) {
        // a run of `*` is one `*`: each extra `.*` multiplies the backtracking
        const re = base.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.');
        try { names = DOTENV_NAMES.filter((n) => new RegExp(`^${re}$`, 'i').test(n)); } catch { names = []; }
      }
      for (const name of names) {
        const kind = classifySecretFile(dir + name);
        if (kind && !pathAllowed(dir + name)) return { kind, value: dir + name };
      }
    }
    return null;
  };

  // --- bash command shapes that dump secrets ---
  const DUMP_VERBS = new Set([
    'cat', 'head', 'tail', 'less', 'more', 'zless', 'zcat', 'xxd', 'strings',
    'base64', 'od', 'hexdump', 'bat', 'grep', 'egrep', 'fgrep', 'rg', 'awk', 'sed',
    // Other plain content printers: they echo the file just like cat does.
    'nl', 'tac', 'rev', 'sort', 'cut', 'uniq', 'fold', 'paste', 'column', 'diff', 'comm',
    'pr', 'fmt', 'expand', 'unexpand', 'iconv',
    // Debian/Ubuntu install bat as `batcat`
    'batcat',
    // Homebrew installs the GNU tools under a `g` name
    'zgrep', 'gcat', 'ghead', 'gtail', 'ggrep', 'gsed', 'gawk', 'gbase64', 'gnl', 'gtac', 'gsort', 'gcut', 'guniq', 'gfold', 'gpaste', 'god', 'gcomm',
    'gpr', 'gfmt', 'gexpand', 'gunexpand',
  ]);

  // W2-D03: token normalisation must mirror what the shell does to a word
  // before the dump verb sees it. Quote modes are tracked so a QUOTED
  // backslash stays literal — bash keeps `\` inside quotes, so `'C:\x\.env'`
  // (Windows/git-bash path) must still classify to `.env` — while an unquoted
  // `.e\nv` still folds to `.env`. Backticks survive dequoting: they delimit
  // substitutions, which removeSubstSpans below cuts out of the class view.
  const DQ_ESCAPABLE = '"$`\\\n';
  const stripQuotes = (token) => {
    const src = String(token ?? '');
    if (!/['"\\]/.test(src)) return src;
    let out = '';
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === "'") {
        // Single quotes: fully literal to the next '. Unterminated consumes
        // the rest (bash would reject; classify the pessimistic view).
        const end = src.indexOf("'", i + 1);
        out += src.slice(i + 1, end === -1 ? src.length : end);
        i = end === -1 ? src.length : end + 1;
        continue;
      }
      if (ch === '"') {
        // Double quotes: `\` escapes only before " $ ` \ newline; it is
        // literal otherwise — `"C:\x"` must keep its backslash.
        i += 1;
        while (i < src.length && src[i] !== '"') {
          if (src[i] === '\\' && i + 1 < src.length && DQ_ESCAPABLE.includes(src[i + 1])) {
            out += src[i + 1];
            i += 2;
            continue;
          }
          out += src[i];
          i += 1;
        }
        i += 1;
        continue;
      }
      if (ch === '\\') {
        // Unquoted escape: drops the backslash, keeps the next char.
        i += 1;
        if (i < src.length) {
          out += src[i];
          i += 1;
        }
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  };
  // Substitution spans contribute their EXPANSION, which the scanner cannot
  // know — classify the word with the span removed (fail-closed: `.env$(:)`,
  // `.env$()` and `.env`:` splice onto a protected name exactly like the
  // shell's empty expansion). `$(`/`${` spans are balanced so an inner `)`/`}`
  // cannot truncate early; an unterminated span consumes the rest. The span's
  // own body was already scanned by extractSubstBodies, so nothing hides in
  // the removed text. Unbraced `$name`/`$1`/`$$` refs drop the same way —
  // `$f.env` is `${f}.env` to the shell.
  const removeSubstSpans = (token) => {
    const src = String(token ?? '');
    if (!/[$`]/.test(src)) return src;
    let out = '';
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '$' && (src[i + 1] === '(' || src[i + 1] === '{')) {
        const open = src[i + 1];
        const close = open === '(' ? ')' : '}';
        let depth = 1;
        let j = i + 2;
        while (j < src.length && depth > 0) {
          const b = src[j];
          if (b === '\\') { j += 2; continue; }
          if (b === open) depth += 1;
          if (b === close) depth -= 1;
          j += 1;
        }
        i = j; // unterminated: j === src.length consumes the rest
        continue;
      }
      if (ch === '`') {
        const end = src.indexOf('`', i + 1);
        i = end === -1 ? src.length : end + 1;
        continue;
      }
      if (ch === '$') {
        const name = /^\$[A-Za-z_][A-Za-z0-9_]*|^\$[?@$*#!0-9-]/.exec(src.slice(i));
        if (name) {
          i += name[0].length;
          continue;
        }
      }
      out += ch;
      i += 1;
    }
    return out;
  };
  // Classification view of a token: real shell dequote, substitution spans
  // gone, plus the edge punctuation a protected name can hide behind —
  // redirects are already split out, list separators trimmed at the edges.
  const cleanPathToken = (token) =>
    removeSubstSpans(stripQuotes(token)).replace(/^[(${]+/, '').replace(/[)},:;]+$/, '');
  // Unquoted ${IFS}/$IFS expansions word-split exactly like whitespace —
  // `cat${IFS}.env` IS `cat .env` to the shell. Quoted ${IFS} stays inside the
  // word (a quoted expansion does not split).
  const IFS_PREFIX = /^\$\{IFS[^}]*\}|^\$IFS(?![A-Za-z0-9_])/;
  // Quote/IFS/substitution-aware word split. Tokens come back RAW (quotes and
  // backslashes kept): `X="a b" cat .env` must not hand `"b"` the head slot,
  // and keeping the quote chars lets stripQuotes re-parse modes correctly.
  // Substitution spans are appended verbatim so interior spaces cannot split
  // a word mid-span — extractSubstBodies already scanned their content.
  const splitShellWords = (segment) => {
    const src = String(segment ?? '');
    const tokens = [];
    let cur = '';
    let has = false;
    const flush = () => {
      if (has) tokens.push(cur);
      cur = '';
      has = false;
    };
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === "'") {
        const end = src.indexOf("'", i + 1);
        cur += src.slice(i, end === -1 ? src.length : end + 1);
        i = end === -1 ? src.length : end + 1;
        has = true;
        continue;
      }
      if (ch === '"') {
        const start = i;
        i += 1;
        while (i < src.length && src[i] !== '"') {
          if (src[i] === '\\' && i + 1 < src.length && DQ_ESCAPABLE.includes(src[i + 1])) {
            i += 2;
            continue;
          }
          i += 1;
        }
        i += 1;
        cur += src.slice(start, i);
        has = true;
        continue;
      }
      if (ch === '\\') {
        cur += src.slice(i, Math.min(i + 2, src.length));
        i = Math.min(i + 2, src.length);
        has = true;
        continue;
      }
      if (ch === '<' || ch === '>' || /\s/.test(ch)) {
        flush();
        i += 1;
        continue;
      }
      if (ch === '$') {
        const ifs = IFS_PREFIX.exec(src.slice(i));
        if (ifs) {
          // ${IFS}/$IFS is a separator itself — flush, skip the expansion,
          // keep scanning (it never contributes literal text to a word).
          flush();
          i += ifs[0].length;
          continue;
        }
        if (src[i + 1] === '(' || src[i + 1] === '{') {
          const open = src[i + 1];
          const close = open === '(' ? ')' : '}';
          const start = i;
          let depth = 1;
          let j = i + 2;
          while (j < src.length && depth > 0) {
            const b = src[j];
            if (b === '\\') { j += 2; continue; }
            if (b === open) depth += 1;
            if (b === close) depth -= 1;
            j += 1;
          }
          cur += src.slice(start, j);
          i = j;
          has = true;
          continue;
        }
      }
      if (ch === '`') {
        const end = src.indexOf('`', i + 1);
        cur += src.slice(i, end === -1 ? src.length : end + 1);
        i = end === -1 ? src.length : end + 1;
        has = true;
        continue;
      }
      cur += ch;
      i += 1;
      has = true;
    }
    flush();
    return tokens;
  };

  // W2-D03: `$(…)` and backtick bodies are scanned recursively (bounded by
  // MAX_SUBST_DEPTH so a hostile nest cannot eat the hook deadline). The
  // extractor is quote-mode aware: '$(…)' is literal text in bash and must
  // NOT expand here, while "$(…)" still expands like the real shell.
  const MAX_SUBST_DEPTH = 8;
  const extractSubstBodies = (text) => {
    const bodies = [];
    // Scan src[pos..] under a quote mode: null = unquoted, '"' = inside
    // double quotes (substitutions still expand). Single quotes freeze
    // everything to the next '. Returns the index after the terminator
    // (or src.length). An unterminated quote consumes the rest — the shell
    // would reject the command anyway.
    const scan = (src, pos, mode) => {
      let i = pos;
      while (i < src.length) {
        const ch = src[i];
        if (ch === '\\') { i += 2; continue; }
        if (mode === '"') {
          if (ch === '"') return i + 1;
        } else if (ch === "'") {
          const end = src.indexOf("'", i + 1);
          i = end === -1 ? src.length : end + 1;
          continue;
        } else if (ch === '"') {
          i = scan(src, i + 1, '"');
          continue;
        }
        if (ch === '`') {
          const end = src.indexOf('`', i + 1);
          if (end === -1) return src.length;
          bodies.push(src.slice(i + 1, end));
          i = end + 1;
          continue;
        }
        if (ch === '$' && src[i + 1] === '(') {
          let d = 1;
          let j = i + 2;
          while (j < src.length && d > 0) {
            const b = src[j];
            if (b === '\\') { j += 2; continue; }
            if (b === "'") {
              const e = src.indexOf("'", j + 1);
              j = e === -1 ? src.length : e + 1;
              continue;
            }
            if (b === '"') { j = scan(src, j + 1, '"'); continue; }
            if (b === '`') {
              const e = src.indexOf('`', j + 1);
              if (e === -1) { j = src.length; break; }
              bodies.push(src.slice(j + 1, e));
              j = e + 1;
              continue;
            }
            if (b === '$' && src[j + 1] === '(') { d += 1; j += 2; continue; }
            if (b === '(') { d += 1; j += 1; continue; }
            if (b === ')') { d -= 1; j += 1; continue; }
            j += 1;
          }
          bodies.push(src.slice(i + 2, d === 0 ? j - 1 : src.length));
          i = j;
          continue;
        }
        i += 1;
      }
      return i;
    };
    scan(text, 0, null);
    return bodies;
  };

  // Field-telemetry #4 (2026-11-20): quote/substitution/heredoc-aware split of
  // a command into its top-level list segments. The old
  // `command.split(/\|\||&&|;|\||\n/)` cut INSIDE quotes, so `grep -E
  // "release|history"` produced a bare `history` segment, and heredoc body
  // lines were parsed as commands. Returns the segments, the command text with
  // heredoc bodies removed, and the bodies of UNQUOTED heredocs (where `$(…)`
  // still expands); quoted-delimiter heredoc bodies (`<<'EOF'`) are literal
  // data and dropped. Unbalanced input consumes the rest of the text (bash
  // would reject it; the scan stays pessimistic, never skips content).
  const skipBalancedSubst = (src, i) => {
    // src[i] === '$' && src[i+1] === '('  -> index after the matching ')'.
    let d = 1;
    let j = i + 2;
    while (j < src.length && d > 0) {
      const b = src[j];
      if (b === '\\') { j += 2; continue; }
      if (b === "'") { const e = src.indexOf("'", j + 1); j = e === -1 ? src.length : e + 1; continue; }
      if (b === '"') {
        j += 1;
        while (j < src.length && src[j] !== '"') {
          if (src[j] === '\\') { j += 2; continue; }
          if (src[j] === '$' && src[j + 1] === '(') { j = skipBalancedSubst(src, j); continue; }
          j += 1;
        }
        j += 1;
        continue;
      }
      if (b === '`') { const e = src.indexOf('`', j + 1); j = e === -1 ? src.length : e + 1; continue; }
      if (b === '(') d += 1;
      else if (b === ')') d -= 1;
      j += 1;
    }
    return Math.min(j, src.length);
  };
  const splitTopLevel = (command) => {
    const src = String(command ?? '');
    const segments = [];
    const heredocBodies = [];
    let stripped = '';
    let cur = '';
    const seps = []; // separator FOLLOWING each segment ('|', '||', ';', '&&', '&', '\n', '')
    const pending = []; // { delim, quoted, stripTabs }
    const push = (sep = '') => { segments.push(cur); seps.push(sep); cur = ''; };
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\') { const s = src.slice(i, i + 2); cur += s; stripped += s; i += 2; continue; }
      if (ch === "'") {
        const e = src.indexOf("'", i + 1);
        const end = e === -1 ? src.length : e + 1;
        cur += src.slice(i, end); stripped += src.slice(i, end); i = end; continue;
      }
      if (ch === '"') {
        let j = i + 1;
        while (j < src.length && src[j] !== '"') {
          if (src[j] === '\\') { j += 2; continue; }
          if (src[j] === '$' && src[j + 1] === '(') { j = skipBalancedSubst(src, j); continue; }
          if (src[j] === '`') { const e = src.indexOf('`', j + 1); j = e === -1 ? src.length : e + 1; continue; }
          j += 1;
        }
        const end = Math.min(j + 1, src.length);
        cur += src.slice(i, end); stripped += src.slice(i, end); i = end; continue;
      }
      if (ch === '`') {
        const e = src.indexOf('`', i + 1);
        const end = e === -1 ? src.length : e + 1;
        cur += src.slice(i, end); stripped += src.slice(i, end); i = end; continue;
      }
      if (ch === '$' && src[i + 1] === '(') {
        const end = skipBalancedSubst(src, i);
        cur += src.slice(i, end); stripped += src.slice(i, end); i = end; continue;
      }
      if (ch === '<' && src[i + 1] === '<' && src[i + 2] !== '<') {
        // Heredoc operator: record the delimiter; the body starts after the
        // next unquoted newline.
        let j = i + 2;
        const stripTabs = src[j] === '-';
        if (stripTabs) j += 1;
        while (src[j] === ' ' || src[j] === '\t') j += 1;
        const wordStart = j;
        while (j < src.length && !/[\s;&|<>()]/.test(src[j])) {
          if (src[j] === "'") { const e = src.indexOf("'", j + 1); j = e === -1 ? src.length : e + 1; continue; }
          if (src[j] === '"') { const e = src.indexOf('"', j + 1); j = e === -1 ? src.length : e + 1; continue; }
          if (src[j] === '\\') { j += 2; continue; }
          j += 1;
        }
        const word = src.slice(wordStart, j);
        if (word) {
          pending.push({ delim: stripQuotes(word), quoted: /["'\\]/.test(word), stripTabs });
        }
        cur += src.slice(i, j); stripped += src.slice(i, j); i = j; continue;
      }
      if (ch === '\n') {
        push('\n');
        stripped += '\n';
        i += 1;
        // Consume heredoc bodies, in operator order, line by line.
        while (pending.length) {
          const doc = pending.shift();
          const bodyLines = [];
          let closed = false;
          while (i < src.length) {
            const nl = src.indexOf('\n', i);
            const lineEnd = nl === -1 ? src.length : nl;
            const line = src.slice(i, lineEnd);
            i = nl === -1 ? src.length : nl + 1;
            const cmp = doc.stripTabs ? line.replace(/^\t+/, '') : line;
            if (cmp === doc.delim) { closed = true; break; }
            bodyLines.push(line);
          }
          if (!doc.quoted) heredocBodies.push(bodyLines.join('\n'));
          if (!closed) break;
        }
        continue;
      }
      if (ch === ';' || ch === '|') {
        const two = src[i + 1] === ch || (ch === '|' && src[i + 1] === '&');
        push(two ? ch + src[i + 1] : ch);
        stripped += ch;
        i += two ? 2 : 1;
        continue;
      }
      if (ch === '&') {
        const prev = src[i - 1];
        if (src[i + 1] === '&') { push('&&'); stripped += '&&'; i += 2; continue; }
        // `2>&1`, `&>file`, `>&2` are redirects, not list separators.
        if (prev !== '>' && prev !== '<' && src[i + 1] !== '>') { push('&'); stripped += '&'; i += 1; continue; }
      }
      cur += ch; stripped += ch; i += 1;
    }
    push();
    return { segments, seps, stripped, heredocBodies };
  };

  // grep-family verbs: the first positional operand is the PATTERN (unless
  // -e/-f/--regexp/--file supplied it), never a file. `grep -v "^./\.env"`
  // reads stdin. `-f FILE` / `--file=FILE` does read FILE, so it stays
  // classified like any file operand.
  const PATTERN_VERBS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'zgrep', 'ggrep']);
  const PATTERN_FLAG_OPERANDS = new Set([
    '-A', '-B', '-C', '-m', '-d', '-D', '-g', '-t', '-T', '-M', '-j',
    '--include', '--exclude', '--exclude-dir', '--glob', '--type', '--type-not',
    '--max-count', '--context', '--after-context', '--before-context',
  ]);
  const patternOperandIndex = (tokens, verbIdx) => {
    let explicit = false;
    let firstPositional = -1;
    let endOfFlags = false;
    for (let k = verbIdx + 1; k < tokens.length; k += 1) {
      const t = stripQuotes(tokens[k]);
      if (!endOfFlags && t === '--') { endOfFlags = true; continue; }
      if (!endOfFlags && t.startsWith('-') && t.length > 1) {
        if (/^--(regexp|file)(=|$)/.test(t) || /^-[^-]*[ef]/.test(t)) explicit = true;
        // -e PATTERN as a separate word: that word is a pattern, skip it.
        // Flags whose operand is a separate word (`-A 3`, `rg -g '*.ts'`)
        // also consume it, so the operand is never mistaken for the pattern.
        if (/^(-[^-]*e|--regexp)$/.test(t) || PATTERN_FLAG_OPERANDS.has(t)) k += 1;
        continue;
      }
      if (firstPositional === -1) firstPositional = k;
    }
    return explicit ? -1 : firstPositional;
  };
  const regexpOperandIndexes = (tokens, verbIdx) => {
    const idx = new Set();
    for (let k = verbIdx + 1; k < tokens.length; k += 1) {
      const t = stripQuotes(tokens[k]);
      if (t === '--') break;
      if (/^(-[^-]*e|--regexp)$/.test(t)) { idx.add(k + 1); k += 1; }
    }
    return idx;
  };

  // A segment as the program sees it: redirects are not arguments. Returns the
  // raw words without them, plus the files fed in by `<`.
  const REDIRECT_AT_WORD_RE = /(?:\d+|&)?(<<<|<<-?|<>|<&|<|>>|>\||>&|>)/y;
  const REDIRECT_RE = /&?(<<<|<<-?|<>|<&|<|>>|>\||>&|>)/y;
  const splitRedirects = (segment) => {
    const src = String(segment ?? '');
    let marked = '';
    let quote = '';
    // no redirect character, nothing to take out
    if (!/[<>]/.test(src)) return { words: splitShellWords(src).filter((t) => stripQuotes(t) !== ''), inputs: [] };
    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (ch === '\\' && quote !== "'") { marked += src.slice(i, i + 2); i += 1; continue; }
      if (quote) { if (ch === quote) quote = ''; marked += ch; continue; }
      if (ch === "'" || ch === '"') { quote = ch; marked += ch; continue; }
      // `2>` is a descriptor only at the start of a word. The digits are tried
      // there alone, and in place: trying them at every position is quadratic.
      const digit = ch >= '0' && ch <= '9';
      if (!digit && ch !== '<' && ch !== '>' && ch !== '&') { marked += ch; continue; }
      const redirect = i === 0 || /\s/.test(src[i - 1]) ? REDIRECT_AT_WORD_RE : REDIRECT_RE;
      redirect.lastIndex = i;
      const op = redirect.exec(src);
      if (!op) { marked += ch; continue; }
      marked += op[1] === '<' || op[1] === '<>' ? ' \x01in ' : ' \x01out ';
      i += op[0].length - 1;
    }
    const words = [];
    const inputs = [];
    const raw = splitShellWords(marked).filter((t) => stripQuotes(t) !== '');
    for (let k = 0; k < raw.length; k += 1) {
      if (raw[k] === '\x01in') { if (raw[k + 1] !== undefined) inputs.push(raw[k += 1]); continue; }
      if (raw[k] === '\x01out') { k += 1; continue; }
      words.push(raw[k]);
    }
    return { words, inputs };
  };

  // jq/yq print what their FILE operands hold; the filter is a program, not a
  // path (`jq .key config.json`). Returns the indexes of the words that name a
  // file whose content reaches the output.
  const jsonQueryFileIndexes = (tool, words) => {
    const files = [];
    const positionals = [];
    let filterGiven = false;
    let stringsFrom = Infinity;
    let endOfFlags = false;
    let inPlace = false;
    const yqValueFlag = /^-[A-Za-z]*[opIsf]$|^--(output-format|input-format|indent|split-exp|front-matter)$/;
    for (let k = 0; k < words.length; k += 1) {
      const w = stripQuotes(words[k]);
      if (!endOfFlags && w === '--') { endOfFlags = true; continue; }
      if (!endOfFlags && w.startsWith('-') && w.length > 1) {
        if (/^--(slurpfile|rawfile|argfile)$/.test(w)) { files.push(k + 2); k += 2; }
        else if (/^--(arg|argjson)$/.test(w)) k += 2;
        else if (/^--(args|jsonargs)$/.test(w)) stringsFrom = Math.min(stringsFrom, k);
        else if (w === '-L') k += 1;
        else if (tool === 'jq') { if (w === '--indent') k += 1; }
        else if (/^--(from-file|expression)$/.test(w)) { filterGiven = true; k += 1; }
        else if (yqValueFlag.test(w)) k += 1;
        else if (w === '--inplace' || /^-[A-Za-z]*i$/.test(w)) inPlace = true;
        continue;
      }
      if (tool === 'yq' && !positionals.length && /^(eval|e|eval-all|ea)$/.test(w)) continue;
      positionals.push(k);
    }
    // yq may omit the expression: a lone plain path is then the file.
    const lone = positionals.length === 1 ? stripQuotes(words[positionals[0]]) : '';
    const loneFile = tool === 'yq' && lone && !/[\s(){}\[\]|=]/.test(lone) && (!lone.startsWith('.') || /^\.\.?\//.test(lone));
    const operands = filterGiven || loneFile ? positionals : positionals.slice(1);
    // yq -i writes the result back to the file instead of printing it
    if (!inPlace) files.push(...operands.filter((k) => k < stringsFrom));
    return files;
  };

  // `REV:path`, `:path`, `:0:path`; not `:(magic)`, `:!x`, `:/message`
  const REV_PATH_RE = /^(?:[^-:][^:]*:|:(?![(!^/])(?:[0-3]:)?)(.+)$/;
  const JQ_SECRET_FIELD_RE = /(token|secret|password|passwd|api[_-]?key|auth|credential|private)/i;
  // `.env.X`, `.env["X"]`, `.env | .X` naming a credential field. `has("X")` only asks whether it is there, and a
  // name such as MAX_OUTPUT_TOKENS is a count.
  const jqPullsSecret = (filter) => /^\(?\s*\.env\b/.test(filter)
    && JQ_SECRET_FIELD_RE.test(filter.replace(/\b(?:has|in)\(\s*"[^"]*"\s*\)/g, '').replace(/\b\w+\b/g, (w) => (/^[A-Za-z_]+$/.test(w) && w.endsWith('_TOKENS') && w.slice(0, -7).includes('MAX') ? '' : w)));
  // the whole block, as `.env`, `(.env)` or `.env | .`: every token in it
  const jqDumpsEnv = (filter) => /^[\s(]*\.env\??[\s)]*(\|[\s(]*\.[\s)]*)*$/.test(filter);
  const isSettingsFile = (f) => /(^|\/)settings(\.local)?\.json$/.test(f) && !pathAllowed(f);
  // Literal paths a `python -c` / `node -e` one-liner opens for reading
  const CODE_READS = [
    /\bopen(?:Sync)?\(\s*(['"])([^'"\n]{1,300})\1(?!\s{0,20},\s{0,20}(?:mode\s{0,20}=\s{0,20})?['"][wax])/g,
    /\b(?:readFile(?:Sync)?|createReadStream)\(\s*(['"`])([^'"`\n]{1,300})\1/g,
    /\bPath\(\s*(['"])([^'"\n]{1,300})\1\s*\)\s*\.(?:read_text|read_bytes|open\((?!\s*['"][wax]))/g,
    /\brequire\(\s*(['"])([^'"\n]{1,300}\.json)\1/g,
  ];
  // `os.system('cat .env')`, `execSync("cat .env")`, `subprocess.run(['cat', '.env'])`: the command such code runs.
  // `/x/.exec('text')` only searches the text.
  const CODE_RUNS = /(?:\bos(?:['"]\))?\.(?:system|popen)|\bsubprocess(?:['"]\))?\.(?:run|call)|\b(?:check_call|check_output|Popen|getoutput|getstatusoutput)|\b(?:execSync|execFile(?:Sync)?|spawn(?:Sync)?)|(?:^|[^\w.$]|child_process['"]\)\.)exec|(?:^|[^\w.$])system)\(/g;
  // `import subprocess as s`, `from subprocess import run`: then `s.run(…)` and `run(…)` are meant too
  const CODE_RUNS_NAMED = new RegExp(`${CODE_RUNS.source.slice(0, -3)}|\\b(?:run|call))\\(`, 'g');
  const codeRuns = (code, counts) => {
    const commands = [];
    for (const m of code.matchAll(/\bsubprocess\s+(?:as|import)\b/.test(code) ? CODE_RUNS_NAMED : CODE_RUNS)) {
      if (commands.length >= 20) break;
      if (!counts(m.index + m[0].length - 1)) continue;
      let rest = code.slice(m.index + m[0].length, m.index + m[0].length + 4000);
      const words = [];
      while (words.length < 30 && !/\s/.test(words[0] ?? '')) {
        const next = /^\s*,?\s*(?:args\s*=\s*)?\[?\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\])*)`)/.exec(rest);
        if (!next) break;
        words.push((next[1] ?? next[2] ?? next[3]).replace(/\\(['"`])/g, '$1'));
        rest = rest.slice(next[0].length);
      }
      if (words.length) commands.push(words.length === 1 ? words[0] : words.map((w) => (/^[\w./:=@%+,~-]+$/.test(w) ? w : `'${w.replaceAll("'", "'\\''")}'`)).join(' '));
    }
    return commands;
  };
  // The words of a `git <sub>` call whose file content it prints. A summary
  // (--stat and friends) hides it only when no patch is asked for as well.
  const gitPrintedWords = (sub, rest) => {
    const end = rest.indexOf('--');
    const flags = end === -1 ? rest : rest.slice(0, end);
    const has = (re) => flags.some((t, i) => re.test(t) && !/^-[SG]$/.test(flags[i - 1] ?? '')); // `-S -s` searches for "-s"
    const operands = (from, valueFlag) => from.filter((t, i) => !t.startsWith('-') && !valueFlag.test(from[i - 1] ?? ''));
    const patch = has(/^(-\d*[pu]|-p\d+|-U\d*|--unified(=.*)?|--patch(-with-(stat|raw))?|--binary|-c|--cc)$/);
    const silent = has(/^(--(no-patch|quiet|name-only|name-status))$/)
      || (!patch && has(/^(-s$|--(stat|numstat|shortstat|summary)(=|$))/));
    const LOG_VALUE = /^(-[SGn]|--(grep|author|committer|since|until|after|before|max-count|skip|date))$/;
    if (sub === 'diff') return silent ? [] : operands(rest, /^-[SG]$/);
    if (sub === 'log' || sub === 'whatchanged') {
      // `-L 1,5:.env`, `-L1,5:.env`, `-L:fn:.env` print those lines of the file
      const ranged = flags.flatMap((t, i) => {
        if (!t.startsWith('-L')) return [];
        const spec = t === '-L' ? flags[i + 1] ?? '' : t.slice(2);
        return spec.includes(':') ? [spec.slice(spec.lastIndexOf(':') + 1)] : [];
      });
      if (silent || (!patch && !ranged.length)) return [];
      return [...ranged, ...(patch ? operands(rest, LOG_VALUE) : [])];
    }
    if (sub === 'format-patch') return has(/^--stdout$/) ? operands(rest, /^(-o|--(output-directory|subject-prefix))$/) : [];
    if (sub === 'stash') return rest[0] === 'show' && patch && !silent ? operands(rest.slice(1), LOG_VALUE) : [];
    if (sub === 'show') {
      const summaryOnly = has(/^(-s|--(no-patch|quiet|name-only|name-status))$/)
        || (!patch && has(/^--(stat|numstat|shortstat|summary)(=|$)/));
      // `REV:path` words are judged by the caller
      return summaryOnly ? [] : operands(rest, LOG_VALUE).filter((t) => !t.includes(':'));
    }
    if (sub === 'blame' || sub === 'annotate') return operands(rest, /^(-[LS]|--(contents|ignore-rev|ignore-revs-file|since|date))$/);
    if (sub === 'grep') {
      // names or counts only
      if (has(/^(-[A-Za-z]*[lLcq][A-Za-z]*|--(name-only|files-with(out)?-match(es)?|count|quiet))$/)) return [];
      // in a cluster such as `-ne` the next word is the value when the first letter that takes one comes last
      const words = operands(rest, /^(-(?![A-Za-z]*[efABCm][A-Za-z])[A-Za-z]*[efABCm]|--(max-depth|threads|max-count|context|after-context|before-context))$/);
      return has(/^-[A-Za-z]*[ef]/) ? words : words.slice(1);
    }
    if (sub === 'archive') return operands(rest, /^(-o|--(output|format|prefix|remote|exec))$/).slice(1);
    return [];
  };
  // Count-only / list-only grep flags (-c, -q, -l, -L, --count, --quiet,
  // --files-with-matches) print a number or file names, never matched text.
  // `-o`/`-n`/`-h` and friends are NOT in this set, so `grep -oE '^KEY_' .env`
  // stays blocked (it prints key names/values).
  // Only REAL flag words count: the operand of -e/--regexp and of operand-taking
  // flags (-A/-m/...) is skipped, so `grep -e -c -e . .env` is not count-only.
  // Any value-printing flag (-o/-n/-b/-A/-B/-C/-f, --only-matching, ...) next to
  // -c/-l/-q disqualifies the call: the guard stays conservative.
  const VALUE_PRINT_LONG_RE = /^--(only-matching|line-number|byte-offset|context|after-context|before-context|file|replace|passthru|json|vimgrep)(=|$)/;
  const isCountOnlyGrep = (tokens, verbIdx) => {
    let countOnly = false;
    for (let k = verbIdx + 1; k < tokens.length; k += 1) {
      const t = stripQuotes(tokens[k]);
      if (t === '--') break;
      if (!t.startsWith('-') || t.length < 2) continue;
      if (/^(-[^-]*e|--regexp)$/.test(t) || PATTERN_FLAG_OPERANDS.has(t)) { k += 1; }
      if (t.startsWith('--')) {
        if (VALUE_PRINT_LONG_RE.test(t)) return false;
        if (/^--(count|quiet|silent|files-with-matches|files-without-match)$/.test(t)) countOnly = true;
        continue;
      }
      // Short cluster: letters up to the first operand-taking letter are flags;
      // the rest of the word is that flag's attached operand.
      const flags = t.slice(1).replace(/([efmABCdDgtTMj]).*$/, '$1');
      if (/[onbABCf]/.test(flags)) return false;
      if (/[cqlL]/.test(flags)) countOnly = true;
    }
    return countOnly;
  };
  // `env | grep -c X` / `printenv | grep -q X`: decided per segment — only an
  // env/printenv segment whose OWN pipe feeds a count-only grep is exempt.
  const segmentWords = (segments, i) => (i < segments.length
    ? splitShellWords(String(segments[i]).trim()).filter((t) => stripQuotes(t) !== '')
    : []);
  // `grep -o 'KEY=' .env`: with -o the output is only the matched text, and a
  // LITERAL pattern can only ever print itself. No regexp/class form and no
  // downstream "stripper" (`cut -s -d= -f1`, `sed -n 's/=.*//p'`) is exempt:
  // continuation lines of a multi-line value (PEM/base64 body) contain `=` as
  // padding, so any `…=` match or pre-`=` prefix can print value text
  // (independent review of the 3.5.19 candidate, three rounds).
  const isKeyNameOnlyGrep = (tokens, verbIdx) => {
    const words = tokens.slice(verbIdx + 1).map((w) => stripQuotes(w));
    let sawO = false;
    let pattern = null;
    // GNU grep permutes options after operands (`grep -o 'K=' .env -e '.*'`),
    // so EVERY dash word is validated, not only those before the pattern.
    for (const w of words) {
      if (w.startsWith('-')) {
        if (!/^-[oEFirnHhsIw]+$/.test(w)) return false;
        if (w.includes('o')) sawO = true;
      } else if (pattern === null) pattern = w;
    }
    return sawO && pattern !== null && /^\^?[A-Za-z0-9_]+=$/.test(pattern);
  };
  const envPipedToCountGrep = (segments, seps, si) => {
    if (seps[si] !== '|' || si + 1 >= segments.length) return false;
    const next = segmentWords(segments, si + 1);
    if (!next.length) return false;
    const nextHead = cleanPathToken(next[0]).replace(/^.*\//, '');
    if (!PATTERN_VERBS.has(nextHead)) return false;
    return isCountOnlyGrep(next, 0);
  };

  // The scan below reads a command the way it is written. The shell reads it after joining `\`-newline,
  // dropping comments, opening groups and filling in variables, and it runs text that is piped or fed to
  // another shell. `shellReadings` returns those further texts; each is scanned as well as the original, so
  // it can add a finding and never remove one. Every step is one pass over the text.
  const PLAIN_RUN = /[^\\'"`$<>(){}#;|&\s]+/y;
  const BLANK_RUN = /[^\S\n]+/y;
  const GROUP_OPEN = /(?:\{|coproc)(?=\s)/y;
  const GROUP_CLOSE = /\}(?=[\s;|&)]|$)/y;
  const FUNCTION_HEAD = /(?:function[^\S\n]+[\w:.-]+(?:[^\S\n]*\([^\S\n]*\))?|[\w:.-]+[^\S\n]*\([^\S\n]*\))/y;
  const KEYWORD = /(?:if|then|else|elif|while|until|do|time|!)(?=\s)/y;
  const LIST_END = /[^\S\n]*(?:[|&;<>)\n]|$)/y;
  const stickyMatch = (re, src, at) => { re.lastIndex = at; return re.exec(src)?.[0] ?? null; };
  const ANSI_C = { n: '\n', t: '\t', r: '\r', a: '', b: '', e: '', E: '', f: '\f', v: '\v' };
  const decodeAnsiC = (text) => text.replace(/\\(?:x([0-9a-fA-F]{1,2})|u([0-9a-fA-F]{1,4})|U([0-9a-fA-F]{1,6})|([0-7]{1,3})|([\s\S]))/g,
    (whole, hex, u4, u8, octal, ch) => (ch !== undefined ? ANSI_C[ch] ?? ch
      : String.fromCodePoint(Math.min(0x10ffff, parseInt(hex ?? u4 ?? u8 ?? octal, octal === undefined ? 16 : 8)))));
  // Simple commands in order: { text, sep, docs: heredoc bodies, procs: `<(…)` / `>(…)` bodies }
  const parseShell = (src) => {
    const list = [];
    const pending = [];
    const groups = [];
    let cur = { text: '', sep: '', docs: [], procs: [] };
    let start = true; // a command word is expected here
    let wordStart = true;
    const push = (sep) => { cur.sep = sep; list.push(cur); cur = { text: '', sep: '', docs: [], procs: [] }; start = true; wordStart = true; };
    let i = 0;
    const take = (end) => { cur.text += src.slice(i, end); i = end; start = false; wordStart = false; };
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\') {
        if (src[i + 1] === '\n') { i += 2; continue; }
        take(Math.min(i + 2, src.length));
        continue;
      }
      if (ch === '\n') {
        // `a |` goes on in the next line
        if (cur.text.trim() || !/^(\||&&|\|\|)$/.test(list.at(-1)?.sep ?? '')) push('\n');
        i += 1;
        while (pending.length) {
          const doc = pending.shift();
          const from = i;
          let end = src.length;
          for (;;) {
            if (i >= src.length) break;
            const nl = src.indexOf('\n', i);
            const lineEnd = nl === -1 ? src.length : nl;
            const line = src.slice(i, lineEnd);
            const at = i;
            i = nl === -1 ? src.length : nl + 1;
            if ((doc.stripTabs ? line.replace(/^\t+/, '') : line) === doc.delim) { end = at; break; }
          }
          const body = src.slice(from, end);
          doc.owner.docs.push(doc.quoted ? body : body.replace(/\\([$`\\])/g, '$1'));
        }
        continue;
      }
      const blank = stickyMatch(BLANK_RUN, src, i);
      if (blank) { cur.text += blank; i += blank.length; wordStart = true; continue; }
      if (ch === '#' && wordStart) { const nl = src.indexOf('\n', i); i = nl === -1 ? src.length : nl; continue; }
      if (start && wordStart) {
        const dropped = stickyMatch(GROUP_OPEN, src, i) ?? stickyMatch(FUNCTION_HEAD, src, i);
        if (dropped) { i += dropped.length; continue; }
        const closed = stickyMatch(GROUP_CLOSE, src, i);
        if (closed) { i += 1; continue; }
        const keyword = stickyMatch(KEYWORD, src, i);
        if (keyword) { cur.text += keyword; i += keyword.length; continue; }
      }
      if (ch === "'") { const e = src.indexOf("'", i + 1); take(e === -1 ? src.length : e + 1); continue; }
      if (ch === '"') {
        let j = i + 1;
        while (j < src.length && src[j] !== '"') {
          if (src[j] === '\\') j += 2;
          else if (src[j] === '$' && src[j + 1] === '(') j = skipBalancedSubst(src, j);
          else if (src[j] === '`') { const e = src.indexOf('`', j + 1); j = e === -1 ? src.length : e + 1; }
          else j += 1;
        }
        const end = Math.min(j + 1, src.length);
        cur.text += src.slice(i, end).replace(/\\([\s\S])/g, (pair, c) => (c === '\n' ? '' : pair));
        i = end; start = false; wordStart = false;
        continue;
      }
      if (ch === '`') { const e = src.indexOf('`', i + 1); take(e === -1 ? src.length : e + 1); continue; }
      if (ch === '$') {
        if (src[i + 1] === "'") {
          let j = i + 2;
          while (j < src.length && src[j] !== "'") j += src[j] === '\\' ? 2 : 1;
          cur.text += `'${decodeAnsiC(src.slice(i + 2, j)).replace(/'/g, "'\\''")}'`;
          i = Math.min(j + 1, src.length); start = false; wordStart = false;
          continue;
        }
        if (src[i + 1] === '"') { i += 1; continue; }
        take(src[i + 1] === '(' ? skipBalancedSubst(src, i) : src[i + 1] === '{' ? i + 2 : i + 1);
        continue;
      }
      if (ch === '<' || ch === '>') {
        if (src[i + 1] === '(') {
          const end = skipBalancedSubst(src, i);
          cur.procs.push(src.slice(i + 2, src[end - 1] === ')' ? end - 1 : end));
          take(end);
          continue;
        }
        if (ch === '<' && src[i + 1] === '<' && src[i + 2] !== '<') {
          let j = i + 2;
          const stripTabs = src[j] === '-';
          if (stripTabs) j += 1;
          while (src[j] === ' ' || src[j] === '\t') j += 1;
          const from = j;
          while (j < src.length && !/[\s;&|<>()]/.test(src[j])) {
            const q = src[j];
            if (q === "'" || q === '"') { const e = src.indexOf(q, j + 1); j = e === -1 ? src.length : e + 1; } else j += q === '\\' ? 2 : 1;
          }
          const word = src.slice(from, j);
          if (word) pending.push({ owner: cur, delim: stripQuotes(word), quoted: /["'\\]/.test(word), stripTabs });
          cur.text += ' '; i = j; wordStart = true;
          continue;
        }
        const op = stickyMatch(/<<<|<>|<&|>>|>\||>&|<|>/y, src, i);
        take(i + op.length);
        wordStart = true;
        continue;
      }
      if (ch === '(') {
        // a group where a command is expected, otherwise part of a word (`a=(x y)`, `[[ x =~ (a|b) ]]`)
        groups.push(start && wordStart);
        if (groups.at(-1)) { i += 1; continue; }
        take(i + 1);
        continue;
      }
      if (ch === ')') {
        const group = groups.length ? groups.pop() : true;
        if (!group) { take(i + 1); continue; }
        // `)` before a command ends a case label
        i += 1;
        if (stickyMatch(LIST_END, src, i) === null) push(';');
        else { cur.text += ' '; start = false; wordStart = true; }
        continue;
      }
      if (ch === ';') { push(';'); i += src[i + 1] === ';' ? 2 : 1; continue; }
      if (ch === '|') { const two = src[i + 1] === '|'; push(two ? '||' : '|'); i += two || src[i + 1] === '&' ? 2 : 1; continue; }
      if (ch === '&') {
        if (src[i + 1] === '&') { push('&&'); i += 2; continue; }
        if (src[i - 1] !== '>' && src[i - 1] !== '<' && src[i + 1] !== '>') { push('&'); i += 1; continue; }
      }
      const run = stickyMatch(PLAIN_RUN, src, i);
      take(i + (run ? run.length : 1));
    }
    push('');
    return list;
  };

  const VARIABLE = /\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*|\d+)(?::?[-=]([^{}$`"'\n]{0,300}))?\})/y;
  // `$F`, `${F}` and `${F:-x}` replaced by the literal text assigned earlier. Substitutions are skipped
  // unless `deep`; the caller scans their bodies on their own. `room` bounds what one command can grow by.
  const room = { left: 0 };
  const fillVariables = (text, vars, deep = false) => {
    if (!text.includes('$')) return text;
    let out = '';
    let quoted = false;
    let from = 0;
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '"') { quoted = !quoted; i += 1; continue; }
      if (ch === "'" && !quoted) { const e = text.indexOf("'", i + 1); i = e === -1 ? text.length : e + 1; continue; }
      if (ch === '`' && !deep) { const e = text.indexOf('`', i + 1); i = e === -1 ? text.length : e + 1; continue; }
      if (ch !== '$') { i += 1; continue; }
      if (text[i + 1] === '(' && !deep) { i = skipBalancedSubst(text, i); continue; }
      VARIABLE.lastIndex = i;
      const m = VARIABLE.exec(text);
      const value = m && (vars.get(m[1] ?? m[2]) ?? m[3]);
      if (!value || value.length > room.left) { i += m ? m[0].length : 1; continue; }
      room.left -= value.length;
      out += text.slice(from, i) + (quoted ? value.replace(/["\\$`]/g, '\\$&') : value.replace(/\n/g, ' ').replace(/["'\\$`|&;<>()#!]/g, '\\$&'));
      i += m[0].length;
      from = i;
    }
    return from ? out + text.slice(from) : text;
  };
  const SHELL_KEYWORDS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', 'time']);
  const wordsOf = (text) => splitRedirects(text).words;
  // Remember `F=…`, `export F=…`; forget a name whose new value the text does not show.
  const trackAssignments = (text, vars) => {
    if (!/=|\b(?:for|select|read|unset)\b/.test(text)) return;
    let words = wordsOf(text);
    while (words.length && SHELL_KEYWORDS.has(words[0])) words = words.slice(1);
    const head = words[0];
    if (/^(for|select|read|unset)$/.test(head ?? '')) {
      for (const w of words.slice(1)) { if (w === 'in') break; vars.delete(stripQuotes(w)); }
      return;
    }
    if (/^(export|local|readonly|declare|typeset)$/.test(head ?? '')) words = words.slice(1).filter((w) => !w.startsWith('-'));
    else if (!words.every((w) => /^[A-Za-z_]\w*\+?=/.test(w))) return;
    for (const w of words) {
      const m = /^([A-Za-z_]\w*)(\+?)=([\s\S]*)$/.exec(w);
      if (!m) continue;
      const value = m[2] || m[3].startsWith('(') || m[3].length > 4096 ? '' : removeSubstSpans(stripQuotes(m[3]));
      if (value && (vars.size < 256 || vars.has(m[1]))) vars.set(m[1], value);
      else vars.delete(m[1]);
    }
  };

  const RUN_PREFIX_VALUE = /^(-[ugpCDhrtn]|-u|-S|--(user|group|prompt|unset|chdir|adjustment|signal|kill-after))$/;
  const STDIN_SHELLS = /^(bash|sh|zsh|dash|ksh)$/;
  // What a command does with its standard input: 'shell' runs it, 'python' / 'node' runs it as code.
  const stdinRunner = (words, depth = 0) => {
    const w = words.map(stripQuotes);
    const base = (word) => String(word ?? '').replace(/^.*[/\\]/, '').replace(/\.exe$/i, '');
    let k = 0;
    for (;;) {
      if (/^[A-Za-z_]\w*=/.test(w[k] ?? '') || SHELL_KEYWORDS.has(w[k])) { k += 1; continue; }
      if (!/^(sudo|doas|env|command|nohup|exec|nice|stdbuf|builtin|timeout|gtimeout)$/.test(base(w[k]))) break;
      const timed = /timeout$/.test(base(w[k]));
      k += 1;
      while (w[k]?.startsWith('-')) k += RUN_PREFIX_VALUE.test(w[k]) ? 2 : 1;
      if (timed) k += 1;
    }
    const name = base(w[k]);
    const args = w.slice(k + 1);
    if (STDIN_SHELLS.test(name)) {
      for (let a = 0; a < args.length; a += 1) {
        const arg = args[a];
        if (arg === '-' || arg === '/dev/stdin' || /^-[a-zA-Z]*s[a-zA-Z]*$/.test(arg)) return 'shell';
        if (!/^[-+]/.test(arg)) return null;
        if (/^-[A-Za-z]*[cn][A-Za-z]*$/.test(arg)) return null;
        if (/^([-+][A-Za-z]*[oO]|--(rcfile|init-file))$/.test(arg)) a += 1;
      }
      return 'shell';
    }
    if (/^(python[\d.]*|py|node|nodejs)$/.test(name)) {
      const kind = /^py/.test(name) ? 'python' : 'node';
      const takesValue = kind === 'python' ? /^-[WX]$/ : /^(-r|-C|--(require|import|loader|conditions))$/;
      const other = kind === 'python' ? /^-[A-Za-z]*[cmVh]/ : /^(-[epcvh]+|--(eval|print|check|test|version|help))$/;
      for (let a = 0; a < args.length; a += 1) {
        if (args[a] === '-') return kind;
        if (!args[a].startsWith('-') || other.test(args[a])) return null;
        if (takesValue.test(args[a])) a += 1;
      }
      return kind;
    }
    if (depth > 3) return null;
    if (name === 'ssh') {
      let a = 0;
      while (args[a]?.startsWith('-')) a += /^-[A-Za-z]*[bcDEeFIiJLlmOopQRSWw]$/.test(args[a]) ? 2 : 1;
      const remote = args.slice(a + 1);
      return remote.length ? stdinRunner(splitShellWords(remote.join(' ')), depth + 1) : args[a] === undefined ? null : 'shell';
    }
    if (/^(docker|podman|nerdctl|kubectl)$/.test(name) && args.some((a) => a === 'exec' || a === 'run')) {
      const at = args.findIndex((a) => STDIN_SHELLS.test(base(a)));
      return at === -1 ? null : stdinRunner(args.slice(at), depth + 1);
    }
    return null;
  };
  // The text a command writes, when the command line shows it: echo, printf, `cat <<EOF`.
  const printedText = (command) => {
    const words = wordsOf(command.text).map(stripQuotes);
    while (words.length && SHELL_KEYWORDS.has(words[0])) words.shift();
    const lines = (text) => text.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    if (words[0] === 'echo') {
      let k = 1;
      while (/^-[neE]+$/.test(words[k] ?? '')) k += 1;
      return lines(words.slice(k).join(' '));
    }
    if (words[0] === 'printf') {
      const values = words.slice(words[1] === '--' ? 3 : 2);
      const filled = lines(words[words[1] === '--' ? 2 : 1] ?? '').replace(/%[-\d.]*[sbq]/g, () => values.shift() ?? '');
      return [filled, ...values].join('\n');
    }
    if (words[0] === 'cat' && command.docs.length && words.slice(1).every((w) => w === '-')) return command.docs.at(-1);
    return null;
  };
  // Names of secret files a command hands to the next one: `find -name .env`, `echo .env`, `ls .env`
  const listedSecrets = (words) => {
    const plain = words.map(stripQuotes);
    const secret = (name) => /^[\w.*?@[\]/~-]{1,300}$/.test(name) && (classifySecretFile(name) || expandedSecret(name));
    if (plain[0] === 'find' || plain[0] === 'gfind') {
      if (plain.includes('-prune')) return [];
      return plain.filter((w, k) => /^-i?(name|path|wholename)$/.test(plain[k - 1] ?? '')
        && !/^(!|-not)$/.test(plain[k - 2] ?? '')).map((w) => w.split('/').pop()).filter(secret);
    }
    if (/^(echo|printf|ls)$/.test(plain[0] ?? '')) return plain.slice(1).flatMap((w) => w.split(/\s|\\n|\\0/)).filter(secret);
    return [];
  };

  // texts that already are such a reading: reading them again finds nothing new
  const settled = new Set();
  const shellReadings = (command) => {
    const texts = new Set();
    const codes = [];
    if (settled.has(command) || !/[\\(){}$#<|]|\bcoproc\b|-exec|-ok/.test(command)) return { texts, codes };
    const vars = new Map();
    room.left = 65536;
    const list = parseShell(command);
    const feed = (runner, text) => {
      if (!runner || !text) return;
      if (runner === 'shell') texts.add(text);
      else codes.push({ runner, text });
    };
    let whole = '';
    list.forEach((item, at) => {
      for (const body of vars.size && item.text.includes('$(') ? extractSubstBodies(item.text) : []) {
        const filled = fillVariables(body, vars, true);
        // `$(<file)` prints the file
        if (filled !== body) texts.add(/^\s*</.test(filled) ? `cat ${filled}` : filled);
      }
      item.text = fillVariables(item.text, vars);
      trackAssignments(item.text, vars);
      // `<.env cat`: the redirect may come before the verb
      if (/^\s*\d*[<>]/.test(item.text) && !item.procs.length) {
        const { words, inputs } = splitRedirects(item.text);
        if (words.length) item.text = [...words, ...inputs.map((f) => `< ${f}`)].join(' ');
      }
      whole += item.text + item.sep;
      const before = at > 0 && list[at - 1].sep === '|' ? list[at - 1] : null;
      if (!before && !item.docs.length && !item.procs.length && !/-exec|-ok/.test(item.text)) return;
      const words = wordsOf(item.text);
      const runner = before || item.docs.length || item.procs.length ? stdinRunner(words) : null;
      feed(runner, item.docs.at(-1));
      if (before && runner) feed(runner, printedText(before));
      const sourced = /^\s*(?:source|\.|(?:sudo\s+)?(?:\S*\/)?(?:bash|sh|zsh|ksh|dash))\s/.test(item.text);
      for (const body of item.procs) {
        // `source <(grep -v '^#' .env)` runs what is printed and shows nothing
        if (sourced) for (const inner of parseShell(fillVariables(body, vars, true))) feed('shell', printedText(inner));
        else texts.add(fillVariables(body, vars, true));
      }
      if (before && words.some((w) => /^(?:\S*\/)?xargs$/.test(w))) {
        const names = listedSecrets(wordsOf(before.text));
        if (names.length) texts.add([...words, ...names.slice(0, 20)].join(' '));
      }
      // `-name .env -o -name '*.js' -exec …` runs only for what its own side of `-o` found
      const sides = [[]];
      for (const w of /-exec|-ok/.test(item.text) ? words : []) {
        if (/^-or?$/.test(w) && !words.some((x) => /^\\?\($|^["']\(["']$/.test(x))) sides.push(['find']);
        else sides.at(-1).push(w);
      }
      const names = sides.filter((side) => side.some((w) => /^-(exec|ok)(dir)?$/.test(w))).flatMap(listedSecrets);
      if (names.length) {
        let run = null;
        for (const w of words) {
          if (run && /^(\\;|';'|";"|\+)$/.test(w)) { texts.add(run.join(' ').replaceAll('{}', names[0])); run = null; }
          else if (run) run.push(w);
          else if (/^-(exec|ok)(dir)?$/.test(w)) run = [];
        }
      }
    });
    whole = whole.trim();
    if (whole !== command.trim()) { texts.add(whole); settled.add(whole); }
    return { texts, codes };
  };
  // Code text only: `s.replace("open('.env')", x)` names the call inside a string.
  const codeSpans = (code, runner, regexes = false) => {
    const strings = runner === 'python' ? /'''[\s\S]*?(?:'''|$)|"""[\s\S]*?(?:"""|$)|'(?:\\[\s\S]|[^'\\\n])*'?|"(?:\\[\s\S]|[^"\\\n])*"?|#[^\n]*/g
      : regexes ? /'(?:\\[\s\S]|[^'\\\n])*'?|"(?:\\[\s\S]|[^"\\\n])*"?|`(?:\\[\s\S]|[^`\\])*`?|\/\/[^\n]*|\/(?<=(?:^|[=(,:;!&|?{}[+*%<>~^]|\breturn)[ \t]{0,8}\/)(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n]){0,100}\]|[^/\\[\n]){1,300}\//g
        : /'(?:\\[\s\S]|[^'\\\n])*'?|"(?:\\[\s\S]|[^"\\\n])*"?|`(?:\\[\s\S]|[^`\\])*`?|\/\/[^\n]*/g;
    return [...code.matchAll(strings)].map((m) => [m.index, m.index + m[0].length]);
  };
  // JavaScript is read twice, without and with regular expressions, and what either reading finds counts: a `/` taken
  // for the start of one (the end of a comment, a division after `}` or `++`) must not hide a read.
  const spanReadings = (code, runner) => (runner === 'python' ? [codeSpans(code, runner)] : [codeSpans(code, runner), codeSpans(code, runner, true)]);
  // Whether a place in the code is code: not in a comment or a string, unless in the `${…}` or f-string `{…}` of one. Asked in order.
  const codeAt = (code, spans) => {
    let at = 0;
    return (index) => {
      while (at < spans.length && spans[at][1] <= index) at += 1;
      const from = spans[at]?.[0] ?? index;
      if (from >= index) return true;
      const inner = code.slice(Math.max(from, index - 1000), index);
      return (code[from] === '`' && inner.includes('${')) || (/['"]/.test(code[from]) && /[fF][rR]?$/.test(code.slice(Math.max(0, from - 2), from)) && inner.includes('{'));
    };
  };
  // `eval("…")`, python `exec("…")`: the string is code too
  const evaluated = (code, runner, depth = 0) => {
    const call = runner === 'python' ? /(?<![\w.$])(?:eval|exec)\(\s*[rRbBfFuU]{0,2}(?=['"])/g : /(?<![\w.$])eval\(\s*(?=['"`])/g;
    const texts = new Set();
    for (const spans of spanReadings(code, runner)) {
      const counts = codeAt(code, spans);
      for (const m of code.matchAll(call)) {
        if (depth >= 2 || texts.size >= 8) break;
        const at = m.index + m[0].length;
        const span = counts(m.index) && spans.find(([from]) => from === at);
        if (!span) continue;
        const quotes = code.startsWith(code[at].repeat(3), at) ? 3 : 1;
        const inner = code.slice(at + quotes, span[1] - quotes).replace(/\\([\\'"`])/g, '$1').replace(/\\n/g, '\n');
        for (const text of [inner, ...evaluated(inner, runner, depth + 1)]) texts.add(text);
      }
    }
    return [...texts];
  };
  const codeReads = (code, spans) => {
    const files = [];
    for (const read of CODE_READS) {
      let s = 0;
      for (const m of code.matchAll(read)) {
        while (s < spans.length && spans[s][1] <= m.index) s += 1;
        if (!(spans[s] && spans[s][0] <= m.index)) files.push(m[2]);
      }
    }
    return files;
  };

  // `sed -i s/a/b/ FILE` rewrites the file and prints nothing. Only that plain form counts: `-i` after nothing but
  // switches (macOS sed stops at the first operand, so a later `-i` is a file name), then one script made of
  // `s`, `d`, `p`, `=` and `D` commands, which cannot copy the file elsewhere (`w`), read another or run a command.
  // `added`: a text only this guard's extra readings produced; there `-i` before the first operand is enough, so
  // that `F=.env; sed -i -e "s/a/$B/" "$F"` stays allowed.
  const SED_ADDRESS = String.raw`(?:\d+|\$|/(?:\\.|[^/\\\n[])*/)`;
  const SED_COMMAND = String.raw`\s*(?:${SED_ADDRESS}(?:,${SED_ADDRESS})?)?\s*!?(?:[dDp=]|s([/|#,:@~%])(?:\\.|\[(?:(?!\1)[^\]\\\n])+\]|(?!\1)[^\\\n[])*\1(?:\\.|(?!\1)[^\\\n])*\1[gpIiMm\d]*)\s*`;
  const SED_HARMLESS = new RegExp(`^${SED_COMMAND}$`);
  const sedOnlyRewrites = (args, added) => {
    let k = 0;
    let inPlace = false;
    for (; k < args.length; k += 1) {
      const word = stripQuotes(args[k]);
      if (/^(?:-[nErsuz]*i|--in-place)$/.test(word) || (added && /^(?:-[nErsuz]*i|--in-place=)\.\w+$/.test(word))) {
        inPlace = true;
      } else if (!/^-[nErsuz]+$/.test(word)) break;
    }
    if (!inPlace) return false;
    if (added) return true;
    const script = args[k] ?? '';
    const expands = /\$'|`/.test(script) || /\$[\w({]/.test(script.includes('"') ? script : script.replace(/'[^']*'/g, ''));
    // GNU sed also reads options after the script; macOS sed takes the word after a bare `-i` as the backup
    // suffix, so the next one (`sed -i p 'w copy' FILE`) is the script there. A suffix (`-i.bak`, `-i p p FILE`)
    // leaves a second copy under a name this guard may not know (`secrets.json.bak`), so it is not exempt.
    return !expands && SED_HARMLESS.test(stripQuotes(script)) && !SED_HARMLESS.test(stripQuotes(args[k + 1] ?? '')) && !args.slice(k + 1).some((t) => /^-|\s/.test(stripQuotes(t)));
  };

  const SCREEN = /^\/(?:dev\/(?:std(?:out|err)|tty|fd\/\d+)|proc\/self\/fd\/\d+)$/;
  // stdout goes to a file: `openssl rsa -in a.key > b.key`
  const savesOutput = (segment) => /(?:^|[^0-9&>])1?>>?\s*(?![&>\s]|\/dev\/(?:std|tty|fd))/.test(segment);
  // An ex command that shows lines: `:p`, `%print`, `g/KEY/p`, `w !cat`, `w! /dev/stdout`; not `set paste`, `w!` or `%s/a/b/`
  const EX_RANGE = String.raw`(?:[\d.$%,+-]|'[a-z<>])*`;
  const EX_SHOWS = new RegExp(String.raw`(?:^|\|)[\s:]*${EX_RANGE}\s*(?:(?:g|v|global|vglobal)!?/(?:\\.|[^/\\])*/\s*)?(?:p|pr|pri|prin|print|P|Print|nu|num|numb|numbe|number|#|l|li|lis|list|w(?:rite)?(?:!?\s*/dev/(?:std|tty|fd)[^\s|]*|(?:!?\s+|!)!(?=\s*[^\s|]))|ec(?:h|ho|hom|homsg|hon)?\b.*\bgetline\b)\s*\d*\s*(?:$|\||(?<=[!/).]).*)`);
  // The files an editor prints because its command line says so; opening one shows nothing to the caller.
  const editorPrints = (args) => {
    const w = args.map(stripQuotes);
    const files = [];
    let shows = false;
    for (let k = 0; k < w.length; k += 1) {
      if (/^(?:-[A-Za-z]*c|--cmd)$/.test(w[k])) { shows ||= EX_SHOWS.test((w[k + 1] ?? '').slice(0, 1000)); k += 1; }
      else if (/^\+./.test(w[k])) shows ||= EX_SHOWS.test(w[k].slice(1, 1000));
      else if (/^-[SuUiTtwW]$/.test(w[k])) k += 1;
      else if (!/^[-+]/.test(w[k])) files.push(w[k]);
    }
    return shows ? files : [];
  };
  // The file `openssl base64 -in FILE`, `openssl rsa -in KEY` and the like write to the screen. A public half, a check,
  // a digest or an encrypted copy shows no secret, and neither does `-out FILE`.
  const opensslPrints = (args, inputs, segment) => {
    const w = args.map(stripQuotes);
    const sub = w[0] ?? '';
    const has = (...names) => names.some((n) => w.includes(n));
    const after = (name) => (w.includes(name) ? w[w.indexOf(name) + 1] ?? '' : null);
    if (!/^(?:base64|enc|rsa|dsa|ec|pkey|pkcs8|pkcs12)$/.test(sub)) return [];
    if ((after('-out') !== null && !SCREEN.test(after('-out'))) || savesOutput(segment)) return [];
    if (sub === 'enc') {
      const takesValue = /^-(?:in|out|pass|k|kfile|K|iv|S|md|iter|bufsize|saltlen|rand|writerand|engine|provider|propquery)$/;
      const cipher = w.slice(1).some((a, k) => a.startsWith('-') && !takesValue.test(a) && !takesValue.test(w[k]) && !/^-(?:e|d|a|A|base64|p|P|v|z|none|salt|nosalt|nopad|debug|pbkdf2)$/.test(a));
      if (cipher) return [];
    } else if (sub === 'pkcs12') {
      if (has('-export', '-nokeys', '-noout')) return [];
    } else if (sub !== 'base64' && (has('-pubout', '-pubin', '-text_pub', '-RSAPublicKey_out', '-RSAPublicKey_in') || (has('-noout') && !has('-text')))) return [];
    return after('-in') === null ? inputs : [after('-in')];
  };

  // What the words of one substitution body name. Every enclosing level meets the same inner bodies again, so each
  // body is read once.
  const bodyFound = new Map();
  const bodyFindings = (body) => {
    const known = bodyFound.get(body);
    if (known) return known;
    const found = [];
    // Per segment: a grep-family PATTERN operand (`grep -x id_rsa`,
    // `grep -E "^\.env"`) is a regexp, not a file; a `jq` path
    // (`.env.FOO`) is a JSON path, not a dotenv file.
    for (const bodySeg of splitTopLevel(body).segments) {
      const segTokens = splitShellWords(bodySeg.trim()).filter((t) => stripQuotes(t) !== '');
      if (!segTokens.length) continue;
      const segHead = cleanPathToken(segTokens[0]).replace(/^.*\//, '');
      const skip = new Set();
      if (segHead === 'jq' || segHead === 'yq') {
        const files = new Set(jsonQueryFileIndexes(segHead, segTokens.slice(1)).map((i) => i + 1));
        // a redirect operand is read too: `$(jq .a < secrets.json)`
        const fed = new Set(splitRedirects(bodySeg.trim()).inputs);
        segTokens.forEach((t, i) => { if (i > 0 && !files.has(i) && !fed.has(t)) skip.add(i); });
      }
      if (PATTERN_VERBS.has(segHead)) {
        const pi = patternOperandIndex(segTokens, 0);
        if (pi !== -1) skip.add(pi);
        for (const ri of regexpOperandIndexes(segTokens, 0)) skip.add(ri);
      }
      // No head is exempt here: digest/metadata verbs (shasum/stat/wc) and
      // `ssh -v -i KEY … 2>&1` all echo the filename, which an outer
      // `cat $(…)` or a later `cat $L` then reads (3.5.19 review rounds 4-5).
      segTokens.forEach((rawTok, ti) => {
        if (skip.has(ti)) {
          // a jq/yq filter is not a file, but it can pull a credential out
          // of a JSON document (`.env.API_TOKEN` in a settings file)
          const filter = segHead === 'jq' || segHead === 'yq' ? cleanPathToken(rawTok) : '';
          if (jqPullsSecret(filter) || (jqDumpsEnv(filter) && segTokens.some((t) => isSettingsFile(cleanPathToken(t))))) {
            found.push({ label: 'jq path reads a credential field of a JSON document referenced in command substitution', value: filter, isPath: true });
          }
          return;
        }
        const files0 = /^--files0-from=(.+)$/.exec(stripQuotes(rawTok));
        const cleaned = cleanPathToken(files0 ? files0[1] : rawTok);
        const kind = classifySecretFile(cleaned);
        if (!kind || pathAllowed(cleaned)) return;
        found.push({ label: `${kind} referenced in command substitution`, value: cleaned, isPath: true });
      });
    }
    bodyFound.set(body, found);
    return found;
  };

  // One text is reached by several routes (a substitution body, then the same
  // words as a command string). Scanning it each time doubles the work at every
  // level, so a scan from the same or a shallower depth is reused.
  const scanned = new Map();
  const scanBashShapes = (command, depth = 0) => {
    const cached = scanned.get(command);
    if (cached && cached.depth <= depth) return cached.result;
    const found = [];
    const { segments, seps, stripped, heredocBodies } = splitTopLevel(command);
    // Substitution bodies are extracted BEFORE segment splitting — a `;`
    // inside `$(…)` belongs to the substitution, not the top level. Each body
    // is scanned recursively AND its words are classified directly: `cat
    // $(echo .env)` produces the file via substitution, a route no segment
    // split can see. Quoted heredoc bodies are literal (already dropped);
    // unquoted heredoc bodies still expand `$(…)`/backticks, and quotes there
    // are literal characters, so they are neutralised before extraction.
    const substSources = [stripped, ...heredocBodies.map((b) => b.replace(/["']/g, ' '))];
    if (depth < MAX_SUBST_DEPTH) {
      for (const body of substSources.flatMap((s) => extractSubstBodies(s))) {
        for (const inner of scanBashShapes(body, depth + 1)) found.push(inner);
        for (const finding of bodyFindings(body)) found.push(finding);
      }
    }
    for (let si = 0; si < segments.length; si += 1) {
      const segment = segments[si].trim();
      if (!segment) continue;
      // Shell word semantics: whitespace AND `<`/`>` split words, quoted runs
      // (`"a b"`), escapes and `${IFS}` separators behave like the shell —
      // `cat<.env` splits on the redirect and `X="a b" cat .env` keeps the
      // quoted space inside the assignment word. Tokens stay RAW here —
      // cleanPathToken/unquote dequote once downstream; dequoting twice would
      // eat a legit quoted backslash (`'C:\x\.env'` -> `C:x.env` -> miss).
      // Words that dequote to nothing (`''`) drop so they never land in a
      // head/arg slot, matching the pre-split filter(Boolean) behavior.
      const tokens = splitShellWords(segment).filter((t) => stripQuotes(t) !== '');
      if (!tokens.length) continue;
      const head = cleanPathToken(tokens[0]);
      // Tokens are RAW — quote chars are still on them so downstream helpers
      // dequote once. Every literal comparison goes through unquote.
      const unquote = stripQuotes;

      // A flag-only `env -0` / `printenv -0` (and `env FOO=1`, which prints the
      // whole environment plus the assignment) dumps exactly like the bare form.
      const rest = tokens.slice(1).map((t) => unquote(t));
      const bareEnvDump = (head === 'env' || head === 'printenv')
        && rest.every((t) => /^-[A-Za-z0-9]*$/.test(t) || /^--[a-z-]+$/.test(t)
          || (head === 'env' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t)));
      if ((head === 'env' || head === 'printenv' || head === 'history') && (tokens.length === 1 || bareEnvDump)) {
        if (head !== 'history' && envPipedToCountGrep(segments, seps, si)) continue;
        found.push({ label: `bare \`${head}\` dumps environment/history (may contain tokens)`, value: segment });
        continue;
      }
      // Bare `set` / `declare` / `typeset` print every shell variable, the exported tokens included, like `env`.
      if ((head === 'set' || head === 'declare' || head === 'typeset') && tokens.length === 1) {
        if (envPipedToCountGrep(segments, seps, si)) continue;
        found.push({ label: `bare \`${head}\` dumps all shell and environment variables`, value: segment });
        continue;
      }
      // Bare `export` / `declare -x|-p` / `typeset -x|-p` list every exported variable.
      if ((head === 'export' && tokens.length === 1)
        || ((head === 'declare' || head === 'typeset') && tokens.length === 2 && /^-[xp]+$/.test(unquote(tokens[1])))) {
        found.push({ label: `bare \`${head}\` dumps all environment variables`, value: segment });
        continue;
      }
      if (head === 'export' && (unquote(tokens[1]) === '-p' || unquote(tokens[1]) === '--print')) {
        found.push({ label: 'bare `export -p` dumps all environment variables', value: segment });
        continue;
      }

      // Wrapper executables run the real command as their operand — `sudo cat
      // .env` dumps the file exactly like `cat .env`, so the dump-verb check
      // must resolve the EFFECTIVE head, not tokens[0]. Each wrapper maps to
      // the number of positional operands it takes BEFORE the command (sudo
      // takes none — `sudo curl` runs curl; `timeout` takes one — its
      // duration). Unknown flags consume their operand only when it cannot be
      // a command (not a verb/wrapper/assignment/flag), so a miss degrades to
      // the old tokens[0] behavior rather than a false positive.
      const WRAPPER_POSITIONALS = new Map([
        ['sudo', 0], ['doas', 0], ['pkexec', 0], ['unshare', 0], ['nsenter', 0],
        ['setpriv', 0], ['capsh', 0], ['systemd-run', 0], ['env', 0], ['nice', 0],
        ['ionice', 0], ['stdbuf', 0], ['chrt', 0], ['nohup', 0], ['watch', 0],
        ['xargs', 0], ['strace', 0], ['ltrace', 0], ['time', 0], ['command', 0],
        ['builtin', 0], ['exec', 0], ['eval', 0],
        ['bash', 0], ['sh', 0], ['zsh', 0], ['dash', 0], ['ksh', 0],
        ['runuser', 1], ['sg', 1], ['su', 1], ['ssh', 1], ['mosh', 1],
        ['timeout', 1], ['chroot', 1], ['setarch', 1], ['taskset', 1],
        ['flock', 1],
        ['docker', 2], ['podman', 2], ['nerdctl', 2], ['ctr', 2],
        ['kubectl', 2], ['machinectl', 2],
        // W2-D03: shell keywords are transparent to the verb check — `do cat
        // .env` or `then cat .env` runs cat exactly like a wrapper does. The
        // loop heads (for/select/read/done) are NOT here: they own their word
        // list and get the dedicated LOOP_HEADS check below.
        ['do', 0], ['then', 0], ['else', 0], ['elif', 0],
        ['if', 0], ['while', 0], ['until', 0], ['!', 0],
      ]);
      // Shells whose `-c` flag (also inside a cluster like `-lc`) introduces
      // a command STRING: `bash -c 'cat .env'` hands the whole inner command
      // to a child shell, so the operand's dequoted text is scanned as a
      // nested command rather than classified as a path. `eval` (and remote
      // wrappers such as `ssh`) carry the command string in the operand
      // slot instead — that lane is handled at head resolution below.
      const COMMAND_STRING_SHELLS = new Set([
        'bash', 'sh', 'zsh', 'dash', 'ksh', 'su', 'sg', 'runuser',
      ]);
      // Predicates dequote once: tokens are raw, and bash resolves `-n`/`X=v`
      // the same whether or not the word carried quotes.
      const isVerbToken = (t) => DUMP_VERBS.has(unquote(t).replace(/^.*\//, ''));
      const wrapperPositionals = (t) => WRAPPER_POSITIONALS.get(unquote(t).replace(/^.*\//, ''));
      const isAssignToken = (t) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(unquote(t));
      const isFlagToken = (t) => /^-[^-]?|--/.test(unquote(t));
      let headIdx = 0;
      let wrapperPositionalPending = 0;
      // The wrapper most recently entered in this chain — `bash -c` / `su -c`
      // tell their flag operand apart from e.g. `grep -c` (a count, not a
      // command string).
      let lastWrapperBase = null;
      // A shell `-c` flag operand and an `eval` operand ARE inner command
      // text no matter how compact: `bash -c 'cat<.env'` and `eval
      // 'cat${IFS}.env'` need no literal whitespace or quote marks, so the
      // operand's dequoted text is scanned as a nested command whenever it is
      // non-empty. Escaped whitespace is normalised to a plain separator
      // first — `cat\ .env` dequotes to the word `cat .env`, which can never
      // run as a command name anyway, so splitting it only denies a
      // construct bash itself rejects while catching the real bypass where
      // the OUTER shell consumed the escape (`bash -c cat\ .env`).
      // A head-position word outside a command-string slot keeps the old
      // gate: it only hides a nested command when its text carries
      // whitespace or the word was quoted — otherwise it is a plain
      // head/path token for the checks below.
      const scanCommandString = (rawToken, viaCommandStringSlot) => {
        if (rawToken === undefined || depth >= MAX_SUBST_DEPTH) return;
        const inner = unquote(rawToken).replace(/\\(?=\s)/g, '');
        if (!inner) return;
        if (!viaCommandStringSlot && !/\s/.test(inner) && !/["'`]/.test(rawToken)) return;
        for (const innerFinding of scanBashShapes(inner, depth + 1)) found.push(innerFinding);
      };
      for (;;) {
        const t = tokens[headIdx];
        if (t === undefined) break;
        if (unquote(t) === '--') { headIdx += 1; break; }
        if (isAssignToken(t)) { headIdx += 1; continue; }
        if (wrapperPositionalPending > 0 && !isVerbToken(t) && !isFlagToken(t)) {
          // The wrapper's own operand (user/host/duration/image/service), then
          // the next token is the real command. Consumed BEFORE the wrapper
          // branch so a 0-positional wrapper token sitting in an operand slot
          // (`exec` after `docker`/`kubectl`) cannot clobber the pending count.
          // Flags are never operands — they fall through to the flag branch.
          wrapperPositionalPending -= 1;
          headIdx += 1;
          continue;
        }
        const positionalCount = wrapperPositionals(t);
        if (positionalCount !== undefined) {
          wrapperPositionalPending = positionalCount;
          lastWrapperBase = unquote(t).replace(/^.*\//, '');
          // `docker compose <sub> <svc> <cmd>` carries one extra operand (the
          // service) beyond the flat two — `compose` is a sub-CLI, not a
          // subcommand like `exec`.
          if (positionalCount === 2 && unquote(tokens[headIdx + 1]) === 'compose') {
            wrapperPositionalPending += 1;
          }
          headIdx += 1;
          continue;
        }
        if (isFlagToken(t)) {
          headIdx += 1;
          const next = tokens[headIdx];
          // A flag's operand is consumed only when it cannot be the command:
          // verbs, wrappers, assignments and further flags are never operands.
          if (next !== undefined
            && !isFlagToken(next)
            && !isAssignToken(next)
            && !isVerbToken(next)
            && wrapperPositionals(next) === undefined) {
            // A shell `-c` operand IS a command string — classify its inner
            // text as a nested command so `bash -c 'cat .env'` cannot hide
            // the dump behind quoting. viaCommandStringSlot=true: compact
            // strings (`cat<.env`, `cat${IFS}.env`) bypassed the
            // whitespace/quote gate.
            if (COMMAND_STRING_SHELLS.has(lastWrapperBase) && /^-[^-]*c/.test(unquote(t))) {
              scanCommandString(next, true);
            }
            headIdx += 1;
          }
          continue;
        }
        // Head reached. When it is a quoted command string (`eval 'cat
        // .env'`, `ssh host 'cat .env'`) the real verb lives INSIDE the
        // token — classify the inner text instead of the literal words.
        // `eval` gets the unconditional lane: its operand is re-parsed as a
        // command string regardless of quoting or whitespace.
        scanCommandString(t, lastWrapperBase === 'eval');
        break;
      }
      const effectiveHead = cleanPathToken(tokens[headIdx] ?? '');
      const headBase = effectiveHead.replace(/^.*\//, '');

      const inPlaceSed = /^g?sed$/.test(headBase) && sedOnlyRewrites(tokens.slice(headIdx + 1), settled.has(command));
      if (DUMP_VERBS.has(headBase) && !inPlaceSed) {
        const isPatternVerb = PATTERN_VERBS.has(headBase);
        const patternIdx = isPatternVerb ? patternOperandIndex(tokens, headIdx) : -1;
        const regexpIdx = isPatternVerb ? regexpOperandIndexes(tokens, headIdx) : new Set();
        const countOnly = isPatternVerb && isCountOnlyGrep(tokens, headIdx);
        // Literal key-name output is exempt for dotenv files only:
        // key/credential files stay blocked regardless.
        const keyNamesOnly = !countOnly && isPatternVerb && isKeyNameOnlyGrep(tokens, headIdx);
        for (let k = headIdx + 1; k < tokens.length; k += 1) {
          if (k === patternIdx || regexpIdx.has(k) || countOnly) continue;
          if (keyNamesOnly && classifySecretFile(cleanPathToken(tokens[k])) === 'dotenv/secret env file') continue;
          const token = tokens[k];
          // Attached pattern-file operand (`--file=.env`, `-f.env`) reads that
          // file: classify the value, not the whole flag word.
          const attachedFile = isPatternVerb
            ? /^(?:--file=|-[^-]*f)(.+)$/.exec(stripQuotes(token))
            : null;
          const cleaned = cleanPathToken(attachedFile ? attachedFile[1] : token);
          const kind = classifySecretFile(cleaned);
          if (kind) {
            if (!pathAllowed(cleaned)) found.push({ label: `${effectiveHead} reads ${kind}`, value: cleaned, isPath: true });
          } else {
            const hit = expandedSecret(token);
            if (hit) found.push({ label: `${effectiveHead} reads ${hit.kind}`, value: hit.value, isPath: true });
          }
        }
      }

      const redirects = splitRedirects(segment);
      const headAt = redirects.words.indexOf(tokens[headIdx]);
      const args = headAt === -1 ? tokens.slice(headIdx + 1) : redirects.words.slice(headAt + 1);
      // `jq . credentials.json` prints the file like cat.
      if (headBase === 'jq' || headBase === 'yq') {
        const named = jsonQueryFileIndexes(headBase, args).map((i) => args[i]);
        for (const token of [...named, ...redirects.inputs]) {
          const cleaned = cleanPathToken(token ?? '');
          const kind = classifySecretFile(cleaned);
          if (kind && !pathAllowed(cleaned)) found.push({ label: `${effectiveHead} reads ${kind}`, value: cleaned, isPath: true });
        }
        // the env block of a settings file holds tokens
        const settings = [...named, ...redirects.inputs].map((t) => cleanPathToken(t ?? ''))
          .find(isSettingsFile);
        const filter = settings && args.map(stripQuotes).find((a) => jqPullsSecret(a) || jqDumpsEnv(a));
        if (filter) found.push({ label: 'jq path reads a credential field of a settings file', value: filter, isPath: true });
      }
      // filters that print what they are fed or the files they name
      // (a clipboard hands it to the next paste)
      const printed = /^(tee|tr|gtr|mapfile|readarray|pbcopy|xclip|xsel|wl-copy|clip(\.exe)?)$/i.test(headBase) ? [...redirects.inputs] : [];
      if (headBase === 'xclip') printed.push(...args.map(unquote).filter((a) => !a.startsWith('-')));
      // `exec < .env` and `{ cat; } < .env` feed what runs next; zsh prints the file of a bare `< .env`
      const onlyFeeds = redirects.inputs.length > 0 && redirects.words.every((t) => /^(exec|\})$/.test(t)) && !savesOutput(segment);
      if (onlyFeeds) printed.push(...redirects.inputs);
      if (/^(cp|gcp|install|ginstall)$/.test(headBase) && SCREEN.test(unquote(args.at(-1) ?? ''))) printed.push(...args.slice(0, -1).map(unquote).filter((a) => !a.startsWith('-')));
      if (/^(n?vim?|vim?diff|ex|view|rvim|gvim)$/.test(headBase)) printed.push(...editorPrints(args));
      if (/^openssl(\.exe)?$/.test(headBase)) printed.push(...opensslPrints(args, redirects.inputs, segment));
      if (headBase === 'dd') printed.push(...args.map(unquote).filter((a) => a.startsWith('if=')).map((a) => a.slice(3)), ...redirects.inputs);
      if (/^(perl|ruby)[\d.]*$/.test(headBase)) {
        const flags = args.map(unquote);
        // `-ne` / `-pe` loops over its files; -i writes them back instead
        if (flags.some((a) => /^-[A-Za-z0-9]*[np]/.test(a)) && !flags.some((a) => /^-[A-Za-z0-9]*i/.test(a))) {
          printed.push(...flags.filter((a, k) => !a.startsWith('-') && !/^-[A-Za-z0-9]*[eE]$/.test(flags[k - 1] ?? '')), ...redirects.inputs);
        }
      }
      for (const token of printed) {
        const cleaned = cleanPathToken(token);
        const kind = classifySecretFile(cleaned);
        if (kind && !pathAllowed(cleaned)) found.push({ label: `${onlyFeeds ? 'an input redirect' : headBase} reads ${kind}`, value: cleaned, isPath: true });
      }
      const codeFlag = /^(python[\d.]*|py)$/.test(headBase) ? /^-[A-Za-z]*c$/
        : /^(node|nodejs|bun)$/.test(headBase) ? /^(-[ep]{1,2}|--eval|--print)$/ : null;
      if (codeFlag) {
        const at = args.findIndex((t) => codeFlag.test(unquote(t)));
        const raw = at === -1 ? '' : unquote(args[at + 1] ?? '');
        const runner = headBase.startsWith('py') ? 'python' : 'node';
        // as written too: unescaping first would cut the string `exec('…\\'x\\'…')` is given
        for (const code of [raw.replace(/\\(['"])/g, '$1'), ...evaluated(raw, runner)]) {
          for (const read of CODE_READS) {
            for (const m of code.matchAll(read)) {
              const kind = classifySecretFile(m[2]);
              if (kind && !pathAllowed(m[2])) found.push({ label: `${headBase} code reads ${kind}`, value: m[2], isPath: true });
            }
          }
          const runs = depth < MAX_SUBST_DEPTH ? spanReadings(code, runner).flatMap((spans) => codeRuns(code, codeAt(code, spans))) : [];
          for (const run of new Set(runs)) found.push(...scanBashShapes(run, depth + 1).filter((f) => f.isPath));
        }
      }
      // `git show REV:path` / `git cat-file -p REV:path` print the committed file.
      if (headBase === 'git') {
        let k = 0;
        while (k < args.length && unquote(args[k]).startsWith('-')) k += /^(-[Cc]|--(git-dir|work-tree|namespace))$/.test(unquote(args[k])) ? 2 : 1;
        const sub = unquote(args[k] ?? '');
        const rest = args.slice(k + 1).map(unquote);
        // -e/-t/-s answer exists/type/size and print no content
        const metadataOnly = sub === 'cat-file' && rest.some((t) => /^-[ets]$/.test(t));
        // `git diff .env`, `git log -p .env`, `git blame .env`, `git grep X .env`
        // and the like print its lines too.
        for (const t of gitPrintedWords(sub, rest)) {
          const word = cleanPathToken(t);
          const file = REV_PATH_RE.exec(word)?.[1] ?? word;
          if (/^[-:]/.test(file)) continue;
          const kind = classifySecretFile(file);
          if (kind && !pathAllowed(file)) found.push({ label: `git ${sub} reads ${kind}`, value: file, isPath: true });
        }
        if (['show', 'cat-file'].includes(sub) && !metadataOnly) {
          const paths = [];
          const dashes = rest.indexOf('--');
          // `REV:path`, and the index forms `:path` / `:0:path` (`:(magic)`, `:!x`, `:/msg` are not files)
          for (const word of dashes === -1 ? rest : rest.slice(0, dashes)) {
            const spec = REV_PATH_RE.exec(cleanPathToken(word));
            if (spec) paths.push(spec[1]);
          }
          // `git show REV -- path` prints that file's diff unless only a summary was asked for
          const summaryOnly = rest.some((t) => /^(-s|--(no-patch|stat|numstat|shortstat|name-only|name-status|summary|quiet))(=|$)/.test(t))
            && !rest.some((t) => /^(-p|--patch)$/.test(t));
          if (sub === 'show' && dashes !== -1 && !summaryOnly) paths.push(...rest.slice(dashes + 1).map(cleanPathToken).filter((p) => !p.startsWith(':')));
          for (const file of paths) {
            const kind = classifySecretFile(file);
            if (kind && !pathAllowed(file)) found.push({ label: `git ${sub} reads ${kind}`, value: file, isPath: true });
          }
        }
      }
      const sent = [];
      if (headBase === 'curl' || headBase === 'wget') {
        const words = args.map(unquote);
        words.forEach((word, k) => {
          const m = /^(--(?:form|data|data-ascii|data-binary|data-urlencode|json|upload-file|post-file|body-file)(?![A-Za-z-])|-[A-Za-z]*?[FdT])=?/.exec(word);
          if (!m) return;
          const flag = m[1];
          const value = word.length > m[0].length ? word.slice(m[0].length) : words[k + 1] ?? '';
          const files = [];
          if (/^--(upload-file|post-file|body-file)$/.test(flag) || /^-[A-Za-z]*T$/.test(flag)) {
            // `-T "{a,b}"` uploads each
            files.push(...(/^\{.*\}$/.test(value) ? value.slice(1, -1).split(',') : [value]));
          } else if (/^(--form|-[A-Za-z]*F)$/.test(flag)) {
            // `name=@a,b;type=x` sends both a and b
            const list = /^[^=]*=[@<](.+)$/.exec(value)?.[1];
            if (list) files.push(...list.split(',').map((part) => part.split(';')[0]));
          } else files.push((flag === '--data-urlencode' ? /^[^=]*@(.+)$/ : /^@(.+)$/).exec(value)?.[1]);
          // `@-`, `-T -`: the body comes from the input redirect
          sent.push(...files.flatMap((file) => (file === '-' || file === '.' ? redirects.inputs : [file])));
        });
      }
      if (headBase === 'scp' || headBase === 'rsync') {
        const takesValue = headBase === 'scp' ? /^-[A-Za-z]*[ioPFJclSXD]$/
          : /^(-[A-Za-z]*[efTB]|--(rsh|exclude|include|exclude-from|include-from|exclude-if-present|filter|files-from|password-file|log-file|compare-dest|copy-dest|link-dest|backup-dir|temp-dir|partial-dir))$/;
        const operands = [];
        for (let k = 0; k < args.length; k += 1) {
          const word = unquote(args[k]);
          if (takesValue.test(word)) k += 1;
          else if (word && !word.startsWith('-')) operands.push(word);
        }
        // `host:path`, `[::1]:path`; a single letter is a drive on Windows and a host elsewhere
        const isRemote = (o) => /^(rsync|scp):\/\/|^([^/\\:[]+@)?\[[^\]]*\]:|^[^/\\:]{2,}:/.test(o)
          || (process.platform !== 'win32' && /^[A-Za-z]:/.test(o));
        if (isRemote(operands.at(-1) ?? '')) sent.push(...operands.slice(0, -1).filter((o) => !isRemote(o)));
      }
      for (const file of sent) {
        const cleaned = cleanPathToken(file ?? '');
        const kind = classifySecretFile(cleaned);
        if (kind && !pathAllowed(cleaned)) found.push({ label: `${headBase} sends ${kind}`, value: cleaned, isPath: true });
      }

      // W2-D03: loop/read indirection — `for f in .env; do cat "$f"; done`
      // reads the file even though no protected token sits in a dump-verb
      // arg slot. Flag a protected literal in the `in` list (or the words
      // after the loop head) instead of tracking variables; `read`/`done`
      // carry the redirect target `while read x < .env` / `done < .env`.
      const LOOP_HEADS = new Set(['for', 'select', 'read', 'done']);
      if (LOOP_HEADS.has(headBase)) {
        const inIdx = headBase === 'for' || headBase === 'select'
          ? tokens.findIndex((t, idx) => idx > headIdx && unquote(t) === 'in')
          : -1;
        const listStart = inIdx === -1 ? headIdx + 1 : inIdx + 1;
        for (const token of tokens.slice(listStart)) {
          const cleaned = cleanPathToken(token);
          const kind = classifySecretFile(cleaned);
          if (kind && !pathAllowed(cleaned)) {
            found.push({ label: `${headBase} list references ${kind}`, value: cleaned, isPath: true });
          }
        }
      }

      const CRED_USER_TOOLS = new Set(['curl', 'wget', 'ftp', 'lftp', 'aria2c', 'http', 'https']);
      // `-uuser:pass`, `-u user:pass`, `--user=user:pass`, `--user user:pass` —
      // the old `\s+` separator missed the joined and `=` forms entirely.
      const inlineUser = /(^|\s)(-u|--user)[\s=]*["']?([^\s"':]+):([^\s"']+)/.exec(segment);
      if (inlineUser && CRED_USER_TOOLS.has(headBase)) {
        const numericIds = /^\d+$/.test(inlineUser[3]) && /^\d+$/.test(inlineUser[4]);
        if (!numericIds) {
          found.push({ label: 'curl/wget inline credentials (-u user:password)', value: segment });
        }
      }
      if (/https?:\/\/[^\s/@'"]+:[^\s/@'"]+@/.test(segment)) {
        found.push({ label: 'URL with embedded credentials (user:pass@host)', value: segment });
      }
    }
    if (depth < MAX_SUBST_DEPTH) {
      const { texts, codes } = shellReadings(command);
      const known = new Set(found.filter((f) => !f.isPath).map((f) => f.label));
      for (const text of texts) {
        if (text === command) continue;
        // the same non-path finding in a second reading would carry another text, so an allowlisted value
        // would no longer match
        for (const finding of scanBashShapes(text, depth + 1)) if (finding.isPath || !known.has(finding.label)) found.push(finding);
      }
      for (const { runner, text } of codes.flatMap((c) => [c, ...evaluated(c.text, c.runner).map((inner) => ({ runner: c.runner, text: inner }))])) {
        const readings = spanReadings(text, runner);
        for (const run of new Set(readings.flatMap((spans) => codeRuns(text, codeAt(text, spans))))) found.push(...scanBashShapes(run, depth + 1).filter((f) => f.isPath));
        for (const file of new Set(readings.flatMap((spans) => codeReads(text, spans)))) {
          const kind = classifySecretFile(file);
          if (kind && !pathAllowed(file)) found.push({ label: `${runner} code reads ${kind}`, value: file, isPath: true });
        }
      }
    }
    // A protected file reachable through two routes (substitution body token
    // AND a dump-verb slot in the same command) reports once — same verdict,
    // less noise.
    const seenPathValues = new Set();
    const result = found.filter((finding) => {
      if (!finding.isPath) return true;
      if (seenPathValues.has(finding.value)) return false;
      seenPathValues.add(finding.value);
      return true;
    });
    scanned.set(command, { depth, result });
    return result;
  };

  // --- channel wiring ---
  const event = String(payload.hook_event_name || '');
  const toolName = String(payload.tool_name || '');
  const toolInput = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};

  const textChannels = [];
  const filePathChannels = [];
  let bashCommand = null;

  if (event === 'UserPromptSubmit') {
    const prompt = [payload.prompt, payload.user_prompt, payload.text].find(
      (candidate) => typeof candidate === 'string' && candidate.trim(),
    );
    if (prompt) textChannels.push({ channel: 'prompt', text: prompt });
  } else if (event === 'PreToolUse') {
    // Claude Code sends Read.file_path; omp sends `path` (or a `paths` array), with a line selector (`f:1-20`,
    // `f:L3`, `f:raw`, `f#L3`) and `a;b`, `a,b` or `a b` lists.
    // One `:selector` at a time from the end: a single repeated pattern over all of them backtracks without end.
    const unselect = (value) => {
      const text = value.trim().replace(/^(["'])(.*)\1$/, '$2');
      let end = text.length;
      for (;;) {
        const colon = text.lastIndexOf(':', end - 1);
        if (colon < 0 || !/^(?:raw|conflicts|img|-\d+|L?\d[L\d.,+-]*)$/i.test(text.slice(colon + 1, end))) break;
        end = colon;
      }
      return text.slice(0, end).replace(/#L\d+(?:(?:\.\.|-)L?\d+)?$/i, '');
    };
    const onDisk = (value) => fs.existsSync(path.resolve(typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : projectRoot, value));
    // omp reads a `,` or blank separated string as a list only when it is not itself a file: a comma list needs
    // one part that exists, a blank one needs them all. Outside those cases the string names one file.
    const members = (entry) => {
      const whole = unselect(entry);
      if (!/[\s,]/.test(whole) || onDisk(whole)) return [whole];
      // commas inside `{a,b}` do not separate; marked in one pass (a lookahead per comma is quadratic)
      const marked = entry.split(/([{}])/).map((part, i, all) => (all[i + 1] === '}' ? part : part.replaceAll(',', '\0'))).join('');
      const split = (separator) => marked.split(separator).map((part) => unselect(part.replaceAll('\0', ','))).filter(Boolean);
      const commas = split('\0');
      const blanks = split(/[\s\0]+/);
      return [whole, ...(commas.length > 1 && commas.some(onDisk) ? commas : []), ...(blanks.every(onDisk) ? blanks : [])];
    };
    const targets = (value) => [value].flat().flatMap((item) => (typeof item === 'string' && item.trim() && !/^https?:/i.test(item)
      ? item.split(';').filter((entry) => entry.trim()).flatMap(members) : []));
    // What a glob can select: the literal names inside it, and the dotenv files its dot patterns match.
    const globbed = (glob) => {
      // `!.env*` leaves those files out of the search (blanks and commas outside braces separate globs)
      const included = glob.replace(/\{[^{}]*\}/g, (group) => group.replace(/[\s,]+/g, '{'))
        .split(/[\s,]+/).filter((part) => !/^!(?!!)/.test(part));
      for (const piece of included.join(' ').split(/[\s{}]+/)) {
        const segments = piece.replace(/^!+/, '').split('/');
        const name = segments[segments.length - 1];
        // `*` never matches a leading dot: `*.env.ts` selects `x.env.ts`, not the dotfile `.env.ts`.
        const bare = name.replace(/^[*?]+(?=\.)/, 'x').replace(/[*?[\]]/g, '');
        if (bare) filePathChannels.push(bare);
        // Keep the literal directory tail (`**/.aws/credentials` -> `.aws/credentials`) for path-dependent secrets.
        let lit = segments.length;
        while (lit > 0 && !/[*?[\]]/.test(segments[lit - 1])) lit -= 1;
        const tail = segments.slice(lit).join('/');
        if (tail.includes('/')) filePathChannels.push(tail);
        const hit = name.startsWith('.') && /[*?[]/.test(name) ? expandedSecret(name) : null;
        if (hit) filePathChannels.push(hit.value);
      }
    };
    if (toolName === 'Read') {
      filePathChannels.push(...[toolInput.file_path, toolInput.path, toolInput.paths].flatMap(targets));
    } else if (toolName === 'Grep' || toolName === 'Glob') {
      const searched = [toolInput.path, toolInput.paths].flatMap(targets);
      filePathChannels.push(...searched);
      // omp's grep takes a glob as the path itself (`**/.env*`).
      for (const target of searched) if (/[*?{]/.test(target)) globbed(target);
      if (typeof toolInput.pattern === 'string') {
        // Glob's pattern is a file glob (`**/.env*`), Grep's is searched text.
        if (toolName === 'Glob') globbed(toolInput.pattern);
        else textChannels.push({ channel: 'grep pattern', text: toolInput.pattern });
      }
      // `Grep { path: <dir>, glob: '.env*' }` prints the matching lines of every
      // secret file the glob selects without naming one in `path`.
      if (typeof toolInput.glob === 'string' && toolInput.glob.trim()) globbed(toolInput.glob);
    } else if (toolName === 'Bash' && typeof toolInput.command === 'string') {
      bashCommand = toolInput.command;
    }
  } else {
    return { code: 0, stdout: '', stderr: '' };
  }

  // --- collect findings ---
  const findings = [];

  for (const filePath of filePathChannels) {
    const kind = classifySecretFile(filePath);
    if (kind && !pathAllowed(filePath)) {
      findings.push({ label: `Read of ${kind}`, preview: filePath, hashSource: filePath });
    }
  }

  // The value scan needs the shared scanner module only when a text/bash
  // channel exists to scan; a pure secret-file Read verdict never depends on it.
  const needsScanner = textChannels.length > 0 || bashCommand;
  let scanner = null;
  if (needsScanner) {
    scanner = await loadScanner();
    if (!scanner || typeof scanner.scanText !== 'function') {
      blockScannerUnavailable();
    }
  }
  const gateEnabled = scanner ? scanner.isSensitiveDataGateEnabled(config) !== false : true;
  const allowlistHashes = scanner ? scanner.loadSensitiveAllowlist({ security: { allowlist } }) : [];

  const scanTextLabels = (text) => {
    let verdict;
    try {
      verdict = scanner.scanText(text, { allowlistHashes, gateEnabled });
    } catch {
      blockScannerUnavailable();
    }
    return verdict && Array.isArray(verdict.labels) ? verdict.labels : [];
  };

  // Fixture/doc keys in a Bash command (heredoc test files, `memory propose`
  // examples) are not secrets: gitleaks/trufflehog ship the same kind of
  // stopword/placeholder allowlist. A vendor-shaped match whose body holds an
  // alphabet/digit run or an obvious placeholder word is neutralised before the
  // scan; random-looking keys are untouched. Bash channel only.
  const PLACEHOLDER_KEY_RE = /\b(?:sk-|gh[pousr]_)[A-Za-z0-9_-]{20,}/g;
  const PLACEHOLDER_WORD_RE = /(claude|secret|canary|example|sample|fake|dummy|placeholder|redacted|changeme|your[_-]?key|x{6,})/gi;
  // A placeholder word must be a real share of the body (>= 1/4), so a random
  // key that merely contains "secret" somewhere is not exempted.
  const placeholderShare = (body) => (body.match(PLACEHOLDER_WORD_RE) || []).join('').length / Math.max(1, body.length);
  // Longest ascending alphabet/digit run (a-b-c-d..., 1-2-3-4...) in a key body.
  const longestSequentialRun = (body) => {
    const lower = body.toLowerCase();
    let run = 1;
    let best = 1;
    for (let i = 1; i < lower.length; i += 1) {
      const sameClass = /[a-z]/.test(lower[i]) === /[a-z]/.test(lower[i - 1]);
      run = lower.charCodeAt(i) - lower.charCodeAt(i - 1) === 1 && sameClass && /[a-z0-9]/.test(lower[i]) ? run + 1 : 1;
      if (run > best) best = run;
    }
    return best;
  };
  const stripPlaceholderKeys = (text) => {
    const inHeredoc = text.includes('<<');
    return text.replace(PLACEHOLDER_KEY_RE, (m) => {
      // Anthropic-shaped keys are never treated as fixtures.
      if (/^sk-ant-/i.test(m)) return m;
      const body = m.replace(/^(?:sk-|gh[pousr]_)/, '');
      const run = longestSequentialRun(body);
      // Full-alphabet run (26) is never random; a shorter ascending run only
      // counts as a fixture inside a heredoc body (test file being written).
      return placeholderShare(body) >= 0.25 || run >= 26 || (inHeredoc && run >= 8) ? '<placeholder-key>' : m;
    });
  };

  const seenLabels = new Set();
  for (const { channel, text } of textChannels) {
    for (const label of scanTextLabels(text)) {
      const key = `${channel}:${label}`;
      if (seenLabels.has(key)) continue;
      seenLabels.add(key);
      findings.push({ label: `${label} in ${channel}` });
    }
  }

  if (bashCommand) {
    for (const finding of scanBashShapes(bashCommand)) {
      if (finding.isPath) {
        findings.push({ label: `bash command touches ${finding.label}`, preview: finding.value });
        continue;
      }
      if (allowedValueHashes.has(sha256(finding.value))) continue;
      findings.push({ label: `${finding.label} in bash command`, value: finding.value });
    }
    for (const label of scanTextLabels(stripPlaceholderKeys(bashCommand))) {
      const key = `bash:${label}`;
      if (seenLabels.has(key)) continue;
      seenLabels.add(key);
      findings.push({ label: `${label} in bash command` });
    }
  }

  if (findings.length === 0) {
    return { code: 0, stdout: '', stderr: '' };
  }

  // --- machine-generated envelope lane (UserPromptSubmit only) ---
  const MACHINE_ENVELOPE_RE = /^(?:task-notification|system-reminder|cross-session-message)$/i;
  const isCompleteMachineEnvelope = (text) => {
    const trimmed = String(text || '').trim();
    const opening = /^<([a-z-]+)(?:\s[^>]*)?>/i.exec(trimmed);
    if (!opening || !MACHINE_ENVELOPE_RE.test(opening[1])) return false;
    const tag = opening[1];
    const closing = new RegExp(`</${tag}>$`, 'i');
    return closing.test(trimmed);
  };
  const promptText = textChannels.length > 0 ? textChannels[0].text : null;
  if (event === 'UserPromptSubmit' && promptText && isCompleteMachineEnvelope(promptText)) {
    const labels = [...new Set(findings.map((f) => f.label))];
    return {
      code: 0,
      stdout: `${JSON.stringify({
        systemMessage: `UKit sensitive-data gate: ${findings.length} secret-shaped value(s) inside a machine-generated notification (${labels.slice(0, 3).join('; ')}${labels.length > 3 ? '; …' : ''}). Delivered without blocking — treat as fixture/log plumbing, not a typed secret. Never repeat the values in your reply.`,
      })}\n`,
      stderr: '',
    };
  }

  // --- block message: redacted previews only, never the secret itself ---
  const describeFinding = (finding) => {
    const where = finding.preview ? `${finding.preview}` : '(value withheld)';
    return `  - ${finding.label}: ${where}`;
  };

  const lines = [
    `BLOCKED (sensitive data): ${findings.length} potential secret(s) detected. Nothing was sent to the AI.`,
    ...findings.map(describeFinding),
    'Detection is format-true only: a match must itself be a vendor-formatted key,',
    'a private key block, a JWT, or a credentials file. Code, prose, hashes and',
    'encoded blobs are not blocked. To proceed, the USER can choose one of:',
    '  1. Redact the secret (placeholder like <API_KEY>) and retry.',
    '  2. Approve it explicitly: add the full sha256 (shasum -a 256 of the value) or the file path',
    '     to .ukit/storage/security/allowlist.json — that file is protected from AI edits.',
    '  3. Disable the gate: security.sensitiveDataGate=false in .ukit/storage/config.json (not recommended).',
    'Never repeat or guess the detected value in your reply. Ask the user instead.',
  ];
  return {
    code: 2,
    stdout: `${JSON.stringify({
      systemMessage: `UKit blocked this call: ${findings.length} potential secret(s) detected (${findings.map((f) => f.label).slice(0, 3).join('; ')}${findings.length > 3 ? '; …' : ''}). Redact the value, allowlist its sha256, or ask the user to decide.`,
    })}\n`,
    stderr: `${lines.join('\n')}\n`,
  };
}

// --- SPEC §8 chain-step entry ------------------------------------------------
export async function runHook(ctx) {
  const env = (ctx && ctx.env) || {};
  const projectRoot = (ctx && ctx.projectRoot) || env.PROJECT_ROOT || process.cwd();
  const deadlineMs =
    Number.parseInt((ctx && ctx.deadlineMs) ?? env.UKIT_HOOK_DEADLINE_MS ?? '', 10) || 3000;

  let rawInput;
  try {
    rawInput =
      typeof (ctx && ctx.payloadText) === 'string' && ctx.payloadText.length > 0
        ? ctx.payloadText
        : JSON.stringify((ctx && ctx.payload) ?? {});
  } catch {
    return crashRefusal('crashed');
  }

  // In-proc degraded path: a payloadText that does not parse is the chain's
  // equivalent of the .sh's truncated/stalled staging flag. Salvage the
  // decision-relevant field only when it is provably complete (salvageField);
  // anything else refuses fail-closed — a partial field is never scanned.
  const parsedOk = (() => {
    try {
      // A literal `null` payload parses fine — the .sh treated it like `{}`
      // (no fields to scan → pass), so normalize it to `{}` rather than routing
      // to the salvage/refusal path.
      if (JSON.parse(rawInput) === null) rawInput = '{}';
      return true;
    } catch {
      return false;
    }
  })();
  if (!parsedOk && rawInput && env.UKIT_SALVAGE_ACTIVE !== '1') {
    const salvaged = {};
    if (!reconstructSalvagedPayload(salvaged, { env, rawText: rawInput })) {
      return SALVAGE_REFUSAL;
    }
    rawInput = JSON.stringify(salvaged);
  }

  let deadline;
  const timeout = new Promise((resolve) => {
    deadline = setTimeout(() => resolve(TIMEOUT_REFUSAL), deadlineMs);
    if (deadline && typeof deadline.unref === 'function') deadline.unref();
  });
  try {
    const verdict = await Promise.race([evaluate({ rawInput, projectRoot, env }), timeout]);
    return verdict;
  } catch (error) {
    if (error instanceof VerdictSignal) return error.verdict;
    return crashRefusal('crashed');
  } finally {
    clearTimeout(deadline);
  }
}

// --- direct-run CLI mode (the .sh thin wrapper's target) ---------------------
export function isDirectRun() {
  try {
    const invoked = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    return invoked === self;
  } catch {
    return false;
  }
}

async function main() {
  const env = process.env;
  const HOOK_DEADLINE_MS = Number.parseInt(env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
  // BUG-C21-03 (FAIL-CLOSED, parity with the staging refusal): a wedged scan
  // must never pass an uninspected payload. The deadline emits the redacted §8
  // degrade reason and exits 2 — never a silent exit-0 pass.
  setTimeout(() => {
    try {
      process.stdout.write(TIMEOUT_REFUSAL.stdout);
    } catch {}
    try {
      // stderr mirror: piped stdout is async and process.exit() can truncate
      // the pending write — without this the block arrives with no reason.
      process.stderr.write(TIMEOUT_REFUSAL.stderr);
    } catch {}
    process.exit(2);
  }, HOOK_DEADLINE_MS).unref();

  let rawInput = '';
  try {
    rawInput = await fsp.readFile(env.INPUT_FILE || '', 'utf8');
  } catch {}
  const projectRoot = env.PROJECT_ROOT || process.cwd();

  try {
    const verdict = await evaluate({ rawInput, projectRoot, env });
    if (verdict.stdout) process.stdout.write(verdict.stdout);
    if (verdict.stderr) process.stderr.write(verdict.stderr);
    process.exit(verdict.code);
  } catch (error) {
    const refusal = error instanceof VerdictSignal ? error.verdict : crashRefusal('crashed');
    if (refusal.stdout) process.stdout.write(refusal.stdout);
    if (refusal.stderr) process.stderr.write(refusal.stderr);
    process.exit(refusal.code);
  }
}

if (isDirectRun()) {
  main();
}
