/**
 * The owner's side of `.omp/config.yml`. UKit's merge rebuilds the file from its template, so the owner's comments
 * have to be carried over, and an uninstall after an owner edit has to rebuild the owner's file rather than pick
 * UKit's entries out of the template one section at a time.
 */
import fs from 'node:fs';
import YAML, { isMap, parseDocument } from 'yaml';

const BEGIN = '# --- your comments, kept by UKit ---';
const END = '# --- end of your comments ---';
// The merge's own heading over the owner's extra keys; nobody wants it back.
const MERGE_HEADING = '# Preserved by UKit';
const SHIPPED_URL = new URL('../../template_project/.omp/config.yml', import.meta.url);

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const stable = (value) => (Array.isArray(value)
  ? `[${value.map(stable).join(',')}]`
  : isObject(value)
    ? `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`
    : JSON.stringify(value) ?? 'undefined');
const same = (a, b) => stable(a) === stable(b);
const has = (list, item) => list.some((other) => same(other, item));

// Comment tokens only: a `#` inside a quoted or block scalar is not a comment.
function commentsOf(text) {
  const found = [];
  let scalarNext = false;
  for (const token of new YAML.Lexer().lex(String(text ?? ''))) {
    if (!scalarNext && token.startsWith('#')) found.push(token.trimEnd());
    scalarNext = token === YAML.CST.SCALAR;
  }
  return found;
}

function splitBlock(text) {
  const lines = String(text).split(/\r?\n/);
  const from = lines.indexOf(BEGIN);
  const to = lines.indexOf(END, from + 1);
  if (from === -1 || to === -1) return { kept: [], rest: lines.join('\n') };
  return { kept: lines.slice(from + 1, to), rest: [...lines.slice(0, from), ...lines.slice(to + 1)].join('\n') };
}

/** `mergedText` with the owner's comments from `existingText` that the merge left out, in one block at the top. */
export function keepOwnerComments(existingText, mergedText, ownership, renderedText) {
  const { kept, rest } = splitBlock(existingText);
  // Without a record of what UKit wrote, its old comments cannot be told from the owner's: keep only the block then.
  const header = commentsOf(renderedText)[0];
  const unknown = ownership?.legacyStub || (!ownership && header !== undefined && commentsOf(rest).includes(header));
  const known = new Set([...commentsOf(mergedText), ...commentsOf(ownership?.installedText), BEGIN, END]);
  const added = unknown ? [] : commentsOf(rest).filter((comment) => !known.has(comment));
  const all = [...new Set([...kept, ...added])];
  return all.length === 0 ? mergedText : [BEGIN, ...all, END, mergedText].join('\n');
}

function shippedConfig() {
  return YAML.parse(fs.readFileSync(SHIPPED_URL, 'utf8').replace(/\{\{[^}]*\}\}/g, 'x'));
}

/**
 * The owner's original with the owner's later changes (`installed` -> `current`) applied, so nothing UKit added stays.
 * Only entries the shipped template has count as UKit's: anything else in the record is the owner's and is kept.
 * null = nothing of the owner's is left; undefined = not applicable, or it cannot be done safely.
 */
export function restoreOwnerOmp(currentText, { originalText, installedText }) {
  try {
    const current = YAML.parse(currentText) ?? {};
    const installed = YAML.parse(installedText) ?? {};
    const original = typeof originalText === 'string' ? YAML.parse(originalText) ?? {} : {};
    if (![current, installed, original].every(isObject)) return undefined;
    // A record that only touched compaction and task overrides is reverted in place, byte for byte.
    const shippedAll = shippedConfig();
    if (!Object.keys(installed).some((key) => key in shippedAll && key !== 'compaction' && key !== 'task'
      && !same(installed[key], original[key]))) {
      return undefined;
    }
    const result = parseDocument(originalText ?? '');
    const source = parseDocument(currentText);
    if (!isMap(result.contents)) result.contents = result.createNode({});
    let changes = 0;
    const take = (path) => {
      const node = source.getIn(path, true);
      if (result.hasIn(path)) result.setIn(path, node);
      else {
        const parent = path.length > 1 ? result.getIn(path.slice(0, -1), true) : result.contents;
        parent.items.push(source.getIn(path.slice(0, -1), true)?.items?.find((pair) => String(pair.key) === path.at(-1))
          ?? source.contents.items.find((pair) => String(pair.key) === path.at(-1)));
      }
      changes += 1;
    };
    const walk = (path, inst, now, orig, shipped) => {
      for (const key of new Set([...Object.keys(inst), ...Object.keys(now)])) {
        const at = [...path, key];
        const ukits = isObject(shipped) && key in shipped;
        const owned = key in orig;
        if (!(key in now)) {
          if (result.hasIn(at)) { result.deleteIn(at); changes += 1; }
        } else if (!(key in inst)) {
          take(at);
        } else if (isObject(inst[key]) && isObject(now[key]) && (ukits || owned)) {
          if (!isMap(result.getIn(at, true))) result.setIn(at, result.createNode({}));
          walk(at, inst[key], now[key], isObject(orig[key]) ? orig[key] : {}, ukits ? shipped[key] : {});
          if (!owned && result.getIn(at, true).items.length === 0) result.deleteIn(at);
        } else if (Array.isArray(inst[key]) && Array.isArray(now[key])) {
          const before = Array.isArray(orig[key]) ? orig[key] : [];
          const theirs = ukits && Array.isArray(shipped[key]) ? shipped[key] : [];
          const isUkits = (item) => theirs.some((s) => same(s, item) || (isObject(s) && isObject(item) && s.match === item.match));
          const list = [
            ...before.filter((item) => !(has(inst[key], item) && !has(now[key], item))),
            ...now[key].filter((item) => !has(before, item) && !(has(inst[key], item) && isUkits(item))),
          ];
          if (same(list, before) && (owned || list.length === 0)) continue;
          result.setIn(at, result.createNode(list));
          changes += 1;
        } else if (!same(inst[key], now[key]) || (!ukits && !owned)) {
          take(at);
        }
      }
    };
    walk([], installed, current, original, shippedAll);

    let text = changes === 0 && typeof originalText === 'string'
      ? originalText
      : result.contents.items.length === 0 ? '' : result.toString({ lineWidth: 0 });
    // A moved entry brings the merge's heading with it.
    if (changes > 0) text = text.split('\n').filter((line) => !line.startsWith(MERGE_HEADING)).join('\n').replace(/^\n+/, '');
    // The kept block in the record holds the owner's comments, not UKit's.
    const known = new Set([...commentsOf(splitBlock(installedText).rest), ...commentsOf(text), BEGIN, END]);
    const added = commentsOf(currentText).filter((comment) => !known.has(comment) && !comment.startsWith(MERGE_HEADING));
    if (added.length > 0) text = [text && !text.endsWith('\n') ? `${text}\n` : text, ...added.map((c) => `${c}\n`)].join('');
    if (text === '') return typeof originalText === 'string' ? originalText : null;
    return currentText.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
  } catch {
    return undefined;
  }
}
