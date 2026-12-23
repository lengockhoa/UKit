// What the text of one file says about itself: how it loads code, what outside state it touches, which environment names it reads.
// The index works this out once per content and keeps it in files.json; the test engine reads it there and calls the same function
// for a file the index does not know as it is now. Rules over text, not a parser: imports and symbols stay with index-core.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from './kit.mjs';

/** Kept facts count only while the rules that made them are these. */
export const FACT_RULES = (() => { try { return sha256(fs.readFileSync(fileURLToPath(import.meta.url))).slice(0, 16); } catch { return 'unreadable'; } })();

const DYN_RE = /\bimport\s*\(\s*(?!(['"])[^'"`$]*\1\s*\))/;
const REQ_RE = /(?<![.\w$])require\s*\(\s*(?!(['"])[^'"`$]*\1\s*\))/;
const PY_DYN_RE = /\b__import__\s*\(|\bimportlib\.import_module\s*\(/;
export const hasNonLiteralLoad = (text) => DYN_RE.test(text) || REQ_RE.test(text) || PY_DYN_RE.test(text);

// Code that only exists while the program runs or is built: names in it are in no source, so nothing says what it uses.
const JS_MADE_RE = /(?<![.\w$])eval\s*\(|\bnew\s+Function\s*\(|\bvm\.(?:runIn\w+|compileFunction)\s*\(|\bnew\s+(?:vm\.)?(?:Script|SourceTextModule)\s*\(/;
const JS_MACRO_RE = /(?:from\s*|require\s*\(\s*)['"][^'"\n]*[./]macros?(?:\.[cm]?[jt]sx?)?['"]|\b(?:with|assert)\s*\{\s*type\s*:\s*['"]macro['"]/;
const PY_MADE_RE = /(?<![.\w])(?:exec|eval)\s*\(|\bsys\.modules\s*\[|\bglobals\s*\(\s*\)\s*\[|\bentry_points\s*\(/;
const RS_MACRO_RE = /\binclude(?:_str|_bytes)?!\s*[([{]\s*(?!")/;
/** Why the relations of a file cannot be complete, or null: code made at run time, reflection over loaded modules, build-time macros. */
export function madeCode(file, text) {
  const ext = path.extname(file);
  if (ext === '.py') return PY_MADE_RE.test(text) ? 'runs code or looks up modules by a computed name' : null;
  if (ext === '.rs') return RS_MACRO_RE.test(text) ? 'a macro includes a file by a computed name' : null;
  return JS_MADE_RE.test(text) ? 'runs code made at run time' : JS_MACRO_RE.test(text) ? 'a macro runs while the file is compiled' : null;
}

// Code whose result depends on which files a directory holds. BUNDLED ones also load the files they find.
const BUNDLED_GLOB_RE = /\bimport\.meta\.glob(?:Eager)?\s*[(<]|\brequire\.context\s*\(/;
export const loadsByGlob = (text) => BUNDLED_GLOB_RE.test(text);
const LISTING_RE = /\b(?:readdir|opendir|glob)(?:Sync)?\s*\(|\bos\.(?:listdir|walk|scandir)\s*\(|\bi?glob\.i?glob\s*\(|\.rglob\s*\(/;

// The first lines of a file that a tool wrote.
const GENERATED_HEAD_RE = /^\s*(?:\/\/|\/?\*|#).*(?:@generated\b|\bDO NOT EDIT\b|\bauto-?generated\b)/im;

const TEXT_RULES = {
  js: [
    ['network', /\bfetch\s*\(|\bnew\s+(?:WebSocket|EventSource|XMLHttpRequest)\b/],
    ['clock', /\bDate\.now\b|\bnew\s+Date\s*(?:\(\s*\)|(?![\s\w(]))|\bperformance\.now\b|\bprocess\.(?:hrtime|uptime)\b/],
    ['randomness', /\bMath\.random\b|\brandom(?:UUID|Bytes|Int)\b|\bgetRandomValues\b/],
    ['host', /\bos\.(?:hostname|cpus|loadavg|freemem|totalmem|userInfo|homedir|networkInterfaces|uptime)\b|\bprocess\.(?:pid|ppid|memoryUsage|getuid)\b/],
  ],
  py: [
    ['process', /\b(?:subprocess|multiprocessing|os\.(?:system|popen|exec\w*|spawn\w*|fork))\b/],
    ['network', /^\s*(?:import|from)\s+(?:socket|ssl|http|urllib|requests|httpx|aiohttp|smtplib|ftplib|psycopg2?|pymysql|redis|pymongo|boto3)\b/m],
    ['filesystem', /\bopen\s*\(|\.(?:read_text|read_bytes|iterdir|glob|rglob)\s*\(|^\s*(?:import|from)\s+(?:sqlite3|shutil|glob)\b/m],
    ['clock', /\btime\.(?:time|monotonic|perf_counter)\w*\s*\(|\b(?:datetime|date)\.(?:now|today|utcnow)\s*\(/],
    ['randomness', /^\s*(?:import|from)\s+(?:random|secrets|uuid)\b|\bos\.urandom\b/m],
    ['environment', /\bos\.(?:environ|getenv)\b/],
  ],
  rs: [
    ['process', /\bstd::process\b|\bCommand::new\b/],
    ['network', /\bstd::net\b|\b(?:reqwest|hyper|tokio::net|ureq|sqlx|redis)::/],
    ['filesystem', /\bstd::fs\b|\bfs::|\bFile::open\b/],
    ['clock', /\b(?:SystemTime|Instant)::now\b/],
    ['randomness', /\brand::|\bUuid::new_v4\b/],
    ['environment', /\b(?:std::)?env::vars?\b/],
  ],
};
export const langOf = (f) => (/\.py$/.test(f) ? 'py' : /\.rs$/.test(f) ? 'rs' : /\.[cm]?[jt]sx?$/.test(f) ? 'js' : null);

// Process-global state a test file changes: such a file never shares a worker that stays alive.
const RISK_RE = /process\.chdir|vi\.stubGlobal|vi\.stubEnv|vi\.resetModules|vi\.mock\(|process\.on(?:ce)?\(|process\.env(?:\.[A-Za-z_]\w*|\[[^\]]+\])\s*=[^=]|globalThis\.[A-Za-z_]\w*\s*=[^=]|\.listen\(/;
const NAMED_READ_RE = /\b(?:readFileSync|existsSync)\(\s*new\s+URL\([^)]*import\.meta\.url\s*\)/g;
const URL_READ_RE = /\bimport\.meta\.glob\b|\bnew\s+URL\s*\([^)]*import\.meta\.url/;

/**
 * The facts of one text; only what is there is named, so most files have few. load: a computed module name; made: code that exists only
 * at run time (why); glob, list: depends on what a directory holds; gen: written by a tool; risk: changes process-global state; state:
 * outside state the text shows, [class, text]; names, dynamicEnv: environment it reads; url: reads files next to itself, 2 when all by a literal name.
 */
export function factsOf(file, text) {
  const out = {};
  if (hasNonLiteralLoad(text)) out.load = 1;
  const made = madeCode(file, text); if (made) out.made = made;
  if (loadsByGlob(text)) out.glob = 1;
  if (LISTING_RE.test(text)) out.list = 1;
  if (GENERATED_HEAD_RE.test(text.slice(0, 1000))) out.gen = 1;
  if (RISK_RE.test(text)) out.risk = 1;
  const lang = langOf(file); if (!lang) return out;
  const state = TEXT_RULES[lang].flatMap(([cls, re]) => { const m = text.match(re); return m ? [[cls, m[0].trim()]] : []; }); if (state.length) out.state = state;
  if (lang !== 'js') return out;
  // A literal environment read is an input like any other; anything else done with process.env cannot be enumerated.
  const names = new Set(); const rest = text.replace(/\b(?:process|import\.meta)\.env(?:\.([A-Za-z_]\w*)|\[\s*(['"])([^'"]+)\2\s*\])/g, (_m, a, _q, b) => { names.add(a ?? b); return ''; });
  if (names.size) out.names = [...names].sort();
  if (/\b(?:process|import\.meta)\.env\b/.test(rest)) out.dynamicEnv = 1;
  if (URL_READ_RE.test(text)) out.url = URL_READ_RE.test(text.replace(NAMED_READ_RE, '')) ? 1 : 2;
  return out;
}
