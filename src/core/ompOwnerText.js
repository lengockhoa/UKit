/**
 * The owner's side of `.omp/config.yml`. UKit's merge rebuilds the file from its template, so the owner's comments
 * have to be carried over, and an uninstall after an owner edit has to rebuild the owner's file rather than pick
 * UKit's entries out of the template one section at a time.
 */
import fs from 'node:fs';
import YAML, { isAlias, isMap, isScalar, Pair, parseDocument, visit } from 'yaml';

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
const own = Object.hasOwn;
const unBom = (text) => String(text ?? '').replace(/^\uFEFF/, '');
// The name a key has in the parsed data (`1:`, `true:` and `null:` are not strings in the document).
const keyOf = (pair) => String((isScalar(pair.key) ? pair.key.value : pair.key) ?? '');
const has = (list, item) => list.some((other) => same(other, item));

// Comment tokens only: a `#` inside a quoted or block scalar is not a comment.
function commentsOf(text) {
  const found = [];
  let scalarNext = false;
  for (const token of new YAML.Lexer().lex(unBom(text))) {
    if (!scalarNext && token.startsWith('#')) found.push(token.trimEnd());
    scalarNext = token === YAML.CST.SCALAR;
  }
  return found;
}

function splitBlock(text) {
  const lines = unBom(text).split(/\r?\n/);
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
  const known = new Set([...commentsOf(mergedText), ...commentsOf(splitBlock(ownership?.installedText).rest), BEGIN, END]);
  const added = unknown ? [] : commentsOf(rest).filter((comment) => !known.has(comment));
  const all = [...new Set([...kept, ...added])];
  return all.length === 0 ? mergedText : [BEGIN, ...all, END, unBom(mergedText)].join('\n');
}

function shippedConfig() {
  return YAML.parse(fs.readFileSync(SHIPPED_URL, 'utf8').replace(/\{\{[^}]*\}\}/g, 'x'));
}

// A list of rules, told apart by their `match`: the merge may have rewritten a rule of the owner, so its value alone
// does not say whether the owner still has it. A rule that did not change since the install goes back to the original.
function ownerList(before, inst, now, isUkits) {
  const nameOf = (item) => (isObject(item) && item.match !== undefined ? `match ${stable(item.match)}` : stable(item));
  const places = (list, name) => list.flatMap((item, at) => (nameOf(item) === name ? [at] : []));
  // The original rules behind each installed one; the merge keeps their order and makes one rule of what UKit ships too.
  const origins = inst.map((item, at) => {
    const [mine, theirs] = [places(inst, nameOf(item)), places(before, nameOf(item))];
    if (mine.length === theirs.length) return [theirs[mine.indexOf(at)]];
    return mine[0] === at ? theirs : [];
  });
  const free = new Set(inst.keys());
  const claim = (fits) => {
    const at = [...free].find((index) => fits(inst[index]));
    free.delete(at);
    return at;
  };
  const exact = now.map((item) => claim((other) => same(other, item)));
  const from = now.map((item, i) => exact[i] ?? claim((other) => nameOf(other) === nameOf(item)));
  // `at` is the place in the original list, none for a rule that came later.
  const left = now.flatMap((item, i) => {
    const old = origins[from[i]] ?? [];
    if (exact[i] === undefined) return [{ item, at: old[0] }];
    if (old.length > 0) return old.map((at) => ({ item: before[at], at }));
    return isUkits(item) ? [] : [{ item }];
  });
  // A rule the install itself left out is still the owner's.
  const reached = new Set(origins.flat());
  const all = [...left, ...before.flatMap((item, at) => (reached.has(at) ? [] : [{ item, at }]))];
  const known = from.filter((at) => at !== undefined);
  const moved = known.some((at, i) => i > 0 && at < known[i - 1]);
  // The original order, unless the owner put the rules in another one; what is missing in it follows its neighbour.
  const inPlace = (entry) => (moved ? left.includes(entry) : entry.at !== undefined);
  const list = moved ? [...left] : all.filter(inPlace).sort((a, b) => a.at - b.at);
  for (const entry of all) {
    if (inPlace(entry)) continue;
    const previous = moved ? list.findLast((other) => other.at < entry.at) : left[left.indexOf(entry) - 1];
    list.splice(list.indexOf(previous) + 1, 0, entry);
  }
  return list.map((entry) => entry.item);
}

// What the owner's data must be: the original with the owner's later changes, and nothing UKit added.
function ownerData(inst, now, orig, shipped) {
  const out = new Map(Object.entries(orig));
  for (const key of new Set([...Object.keys(inst), ...Object.keys(now)])) {
    const ukits = isObject(shipped) && own(shipped, key);
    const owned = own(orig, key);
    if (!own(now, key)) out.delete(key);
    else if (!own(inst, key)) out.set(key, now[key]);
    else if (isObject(inst[key]) && isObject(now[key]) && (ukits || owned)) {
      const base = owned && isObject(orig[key]) ? orig[key] : {};
      const child = ownerData(inst[key], now[key], base, ukits ? shipped[key] : {});
      if (Object.keys(child).length > 0 || (owned && isObject(orig[key]))) out.set(key, child);
      else if (!owned) out.delete(key);
    } else if (ukits && Array.isArray(inst[key]) && Array.isArray(now[key])) {
      const before = owned && Array.isArray(orig[key]) ? orig[key] : [];
      const theirs = Array.isArray(shipped[key]) ? shipped[key] : [];
      const isUkits = (item) => theirs.some((s) => same(s, item) || (isObject(s) && isObject(item) && s.match === item.match));
      const list = ownerList(before, inst[key], now[key], isUkits);
      if (!(same(list, before) && (owned || list.length === 0))) out.set(key, list);
    } else if (!same(inst[key], now[key]) || (!ukits && !owned)) out.set(key, now[key]);
  }
  return Object.fromEntries(out);
}

// An alias copied from the other document may point at an anchor that is not in this one.
function dangles(node, doc) {
  let found = false;
  visit(node, { Alias(_, alias) { found ||= !alias.resolve(doc); } });
  return found;
}

// Writes `value` into the owner's own document, leaving every entry that did not change as the owner wrote it.
function patch(doc, map, value, before, source, now = {}) {
  map.items = map.items.filter((pair) => own(value, keyOf(pair)));
  for (const [key, next] of Object.entries(value)) {
    const pair = map.items.find((item) => keyOf(item) === key);
    const theirs = source?.items.find((item) => keyOf(item) === key);
    if (pair && same(before[key], next)) continue;
    // An alias the owner still has follows its anchor.
    if (pair && isAlias(pair.value) && same(pair.value.resolve(doc)?.toJS(doc), next)) continue;
    if (pair && isMap(pair.value) && isObject(next)) {
      patch(doc, pair.value, next, isObject(before[key]) ? before[key] : {}, isMap(theirs?.value) ? theirs.value : undefined, now[key] ?? {});
      continue;
    }
    const asWritten = theirs && same(now[key], next) && !dangles(theirs.value, doc);
    // Not the key node itself: the comments on it may be UKit's.
    const newKey = () => doc.createNode(theirs ? theirs.key.value : key);
    if (!pair && !asWritten && isObject(next)) {
      const created = doc.createNode({});
      map.items.push(new Pair(newKey(), created));
      patch(doc, created, next, {}, isMap(theirs?.value) ? theirs.value : undefined, now[key] ?? {});
      continue;
    }
    const node = asWritten ? theirs.value : doc.createNode(next);
    if (pair) {
      // The merge drops anchor names and comments from what it regenerates: the owner's stay.
      if (node && !isAlias(node)) for (const field of ['anchor', 'comment', 'commentBefore']) if (pair.value?.[field]) node[field] ||= pair.value[field];
      if (node && pair.value?.anchor) node.anchor = pair.value.anchor;
      pair.value = node;
    } else map.items.push(asWritten ? theirs : new Pair(newKey(), node));
  }
}

// Keys that are lists or maps, or that read as the same name (`1` and `"1"`), cannot be compared as data.
export function namedKeys(text) {
  let fine = true;
  visit(parseDocument(text), {
    Map(_, map) {
      const names = map.items.map(keyOf);
      if (new Set(names).size !== names.length || map.items.some((pair) => pair.key && typeof pair.key === 'object' && !isScalar(pair.key))) fine = false;
    },
  });
  return fine;
}

// For a file YAML cannot read: its `key: value` lines, nested by indent.
function linesData(text) {
  const root = {};
  const stack = [[-1, root]];
  for (const line of unBom(text).split(/\r?\n/)) {
    const found = /^([ \t]*)([^\s#:-][^:#]*?):(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
    if (!found) continue;
    const [, pad, key, rest = ''] = found;
    while (stack.at(-1)[0] >= pad.length) stack.pop();
    let value = {};
    if (rest && !rest.startsWith('#')) {
      try {
        value = YAML.parse(rest);
      } catch {
        value = rest;
      }
    }
    stack.at(-1)[1][key] = value;
    if (isObject(value)) stack.push([pad.length, value]);
  }
  return root;
}

/** Names of the settings an install added that `text` still holds at UKit's own value, so never the owner's. */
export function ukitSettingsLeft(text, ownership) {
  try {
    const installed = YAML.parse(ownership.installedText);
    const original = typeof ownership.originalText === 'string' ? YAML.parse(ownership.originalText) : {};
    let left;
    let readable = true;
    try {
      left = YAML.parse(text);
    } catch {
      left = linesData(text);
      readable = false;
    }
    const names = [];
    const walk = (shipped, mine, before, now, prefix) => {
      for (const [key, value] of Object.entries(shipped)) {
        const [set, had, kept] = [mine?.[key], before?.[key], now?.[key]];
        const name = `${prefix}${key}`;
        if (isObject(value)) walk(value, set, had, kept, `${name}.`);
        else if (Array.isArray(value)) {
          const stays = (item) => (readable ? Array.isArray(kept) && has(kept, item) : text.includes(item.match));
          if (Array.isArray(set) && value.some((item) => has(set, item) && !has(Array.isArray(had) ? had : [], item) && stays(item))) names.push(name);
        } else if (set !== undefined && same(kept, set) && !same(had, set) && (value === 'x' || same(value, set))) {
          // 'x' stands for a value the install fills in.
          names.push(name === 'tools.approvalMode' ? `${name}: ${set}` : name);
        }
      }
    };
    walk(shippedConfig(), installed, original, left, '');
    return names;
  } catch {
    return [];
  }
}

/**
 * The owner's original with the owner's later changes (`installed` -> `current`) applied, so nothing UKit added stays.
 * Only entries the shipped template has count as UKit's: anything else in the record is the owner's and is kept.
 * The result is written only when it parses back to exactly that data.
 * null = nothing of the owner's is left; undefined = not applicable, or it cannot be done safely.
 */
export function restoreOwnerOmp(currentText, { originalText, installedText }) {
  try {
    const hadOriginal = typeof originalText === 'string';
    const current = YAML.parse(currentText) ?? {};
    const installed = YAML.parse(installedText) ?? {};
    const original = hadOriginal ? YAML.parse(originalText) ?? {} : {};
    if (![current, installed, original].every(isObject)) return undefined;
    // A record that only touched compaction and task overrides is reverted in place, byte for byte.
    const shippedAll = shippedConfig();
    if (!Object.keys(installed).some((key) => own(shippedAll, key) && key !== 'compaction' && key !== 'task'
      && !same(installed[key], original[key]))) {
      return undefined;
    }
    if (![currentText, installedText, originalText ?? ''].every(namedKeys)) return undefined;
    const expected = ownerData(installed, current, original, shippedAll);
    const eol = (text) => (currentText.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text);
    // The kept block in the record holds the owner's comments, not UKit's.
    const ukitComments = new Set(commentsOf(splitBlock(installedText).rest));
    const ownerComments = commentsOf(currentText).filter((c) => !ukitComments.has(c) && !c.startsWith(MERGE_HEADING) && c !== BEGIN && c !== END);
    const originalComments = new Set(commentsOf(originalText));
    const ukitLine = (line) => line.startsWith(MERGE_HEADING) || (ukitComments.has(line.trim()) && !originalComments.has(line.trim()));
    const finish = (body, comments) => {
      // A moved entry brings UKit's comments with it.
      let text = unBom(body).split(/\r?\n/).filter((line) => !ukitLine(line)).join('\n').replace(/^\n+/, '');
      const present = new Set(commentsOf(text));
      const added = [...new Set(comments)].filter((comment) => !present.has(comment));
      if (added.length > 0) text = [text && !text.endsWith('\n') ? `${text}\n` : text, ...added.map((c) => `${c}\n`)].join('');
      if (text === '') return hadOriginal ? '' : null;
      return eol(currentText.startsWith('\uFEFF') ? `\uFEFF${text}` : text);
    };
    const checked = (build) => {
      try {
        const text = build();
        return same(YAML.parse(text ?? '') ?? {}, expected) ? text : undefined;
      } catch {
        return undefined;
      }
    };
    if (hadOriginal && same(expected, original)) {
      const present = new Set(commentsOf(originalText));
      if (ownerComments.every((c) => present.has(c))) return originalText;
      return checked(() => finish(originalText, ownerComments));
    }
    const inPlace = checked(() => {
      const result = parseDocument(originalText ?? '');
      if (!isMap(result.contents)) result.contents = result.createNode({});
      patch(result, result.contents, expected, original, parseDocument(currentText).contents, current);
      if (result.contents.items.length > 0) return finish(result.toString({ lineWidth: 0 }), ownerComments);
      const still = new Set(commentsOf(currentText));
      return finish('', [...[...originalComments].filter((c) => still.has(c)), ...ownerComments]);
    });
    if (inPlace !== undefined) return inPlace;
    // The owner's document cannot take the change (an anchor went away, say): write the data plainly.
    return checked(() => finish(
      Object.keys(expected).length === 0 ? '' : YAML.stringify(expected, { lineWidth: 0, aliasDuplicateObjects: false }),
      [...originalComments, ...ownerComments],
    ));
  } catch {
    return undefined;
  }
}
