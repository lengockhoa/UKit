// The names of what a plan works with. A typed key says what an input is and which one: `module:src/pay.js` is a source loaded as
// code, `file:data/rates.json` the same kind of bytes only read. A computation is named by what it works out and for which key, and
// that name stays while its inputs change; its digest names one state of it. Whatever is kept or shared between runs (a pass, a list
// of cases, an answer of the native program) is stored under such a digest, so equal digests mean the same work on the same inputs.
import { sha256 } from './lib/kit.mjs';

// kind -> how an explanation calls it. An id is a project path unless the comment says otherwise.
export const KEY_KINDS = Object.freeze({
  file: 'file',                      // read, not loaded
  module: 'module',                  // loaded as code by a test or by the runner
  symbol: 'symbol',                  // <file>#<owner.name>
  package: 'package',                // name of an installed package
  contract: 'contract',              // name of an external contract, or the test whose declaration it is
  suite: 'suite',                    // the runner and how it is started: what the tests of one run have in common
  fixture: 'fixture',                // a fixture file, or the folder of many
  data: 'generated data',            // the same for generated files
  test: 'test',
  action: 'action',                  // what a program is asked to do
  config: 'config', manifest: 'dependency manifest', toolchain: 'toolchain', service: 'needed service', environment: 'environment',
  platform: 'platform', policy: 'verification policy',
});

export function keyOf(kind, id) {
  if (!Object.hasOwn(KEY_KINDS, kind)) throw new TypeError(`unknown kind of key: ${kind}`);
  if (typeof id !== 'string' || !id) throw new TypeError(`a ${kind} key needs an id`);
  return `${kind}:${id}`;
}
export const kindOf = (key) => { const kind = key.slice(0, key.indexOf(':')); return Object.hasOwn(KEY_KINDS, kind) ? kind : null; };
/** A key in words: "module src/pay.js". There is one platform and one policy, so those stand alone. */
export const sayKey = (key) => { const kind = kindOf(key); return kind ? `${KEY_KINDS[kind]}${kind === 'platform' || kind === 'policy' ? '' : ` ${key.slice(kind.length + 1)}`}` : key; };
/** { id: value } -> { "<kind>:<id>": value } */
export const keyed = (kind, map) => Object.fromEntries(Object.entries(map ?? {}).map(([id, v]) => [keyOf(kind, id), v]));

export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
export const digestOf = (v) => sha256(canonical(v ?? null));

/** The lasting name of one computation: what it works out, for which key, and with what else it was asked. A part that could be
 *  taken for two is quoted, so different questions never have the same name. */
export const nodeId = (what, subject, ...more) => `${what}(${[subject, ...more].map((p) => (/[,()"]/.test(p) ? JSON.stringify(String(p)) : p)).join(', ')})`;
/** One computation and its inputs (typed key -> digest or value). */
export function computation(what, subject, inputs) {
  const id = nodeId(what, subject);
  return { id, inputs, digest: digestOf({ id, inputs }) };
}

/** Many files as few keys: every file on its own, or, above `max`, the folders at the deepest level that keeps to it. */
export function grouped(files, max = 64) {
  const names = Object.keys(files).sort(); let depth = Math.max(0, ...names.map((f) => f.split('/').length));
  const cut = (f) => { const p = f.split('/'); return p.length > depth ? `${p.slice(0, depth).join('/')}/` : f; };
  while (depth > 1 && new Set(names.map(cut)).size > max) depth -= 1;
  const out = {}; for (const f of names) (out[cut(f)] ??= []).push([f, files[f]]);
  return Object.fromEntries(Object.entries(out).map(([k, list]) => [k, k.endsWith('/') ? digestOf(list) : list[0][1]]));
}
