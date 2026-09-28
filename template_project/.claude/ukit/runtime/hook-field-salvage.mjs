// hook-field-salvage.mjs — recover a JSON string field from truncated payload
// text. Shared helper (SPEC C40 §FR-007): ports ukit_salvage_tool_field from
// hook-input.sh so in-proc module steps (sensitive-data-guard.mjs now,
// block-dangerous.mjs in TASK-003) can salvage a decision-relevant field without
// spawning the bash salvage path.
//
// Contract:
//   salvageField(text, dotPath) -> { complete: boolean, value: string|null }
//     complete:true  — the field's string value was fully present: its closing
//                      quote AND a following `,`/`}` boundary appear before the
//                      cut; `value` is the JSON-decoded string.
//     complete:false — unrecoverable: missing key, non-string leaf, cut inside
//                      the string, EOF right after the quote, malformed prefix.
//                      `value` is null. Callers map this to fail-closed — a
//                      partial field is never scanned (a truncated dangerous
//                      shape could parse benign = fail-open).
// Single string fields only — this is a salvage step, not a JSON repairer.

const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
const skipWs = (s, i) => {
  while (i < s.length && isWs(s[i])) i += 1;
  return i;
};

// End index of the string literal starting at `start` (which must be `"`), or -1
// when the string is cut before its closing quote.
const scanStringEnd = (s, start) => {
  for (let i = start + 1; i < s.length; i += 1) {
    const c = s[i];
    if (c === '\\') {
      i += 1;
      continue;
    }
    if (c === '"') return i;
  }
  return -1;
};

// Closing brace matching the `{` at `open` (string-aware), or -1 if unclosed.
const matchBrace = (s, open) => {
  let depth = 0;
  for (let i = open; i < s.length; i += 1) {
    const c = s[i];
    if (c === '"') {
      const end = scanStringEnd(s, i);
      if (end === -1) return -1;
      i = end;
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
};

// Index of the closer matching the `{`/`[` at `open` (string-aware, mixed
// brackets), or -1 when unclosed/mismatched. A strict mismatch also aborts:
// depth bookkeeping past it would be meaningless.
const matchEnclosure = (s, open) => {
  const stack = [];
  for (let i = open; i < s.length; i += 1) {
    const c = s[i];
    if (c === '"') {
      const end = scanStringEnd(s, i);
      if (end === -1) return -1;
      i = end;
      continue;
    }
    if (c === '{' || c === '[') { stack.push(c); continue; }
    if (c === '}' || c === ']') {
      const top = stack.pop();
      if ((c === '}' && top !== '{') || (c === ']' && top !== '[')) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
};

// BUG-C90-14 (FR-002): find `"key"` at THIS object's depth inside [lo, hi) —
// the region bounds are the parent object's braces, so every candidate here is
// top-level by construction. A same-named key inside a NESTED value (object or
// array) must be skipped structurally, never matched: the previous flat
// indexOf scan let `{"nested":{"command":"echo hi"},"command":"rm -rf /"}`
// salvage "echo hi" instead of the real outer field (fail-open on the deny
// gates). Returns the index of the key's `:` or -1.
const findKey = (s, key, lo, hi) => {
  const needle = `"${key}"`;
  for (let i = lo; i < hi; i += 1) {
    const c = s[i];
    if (c === '"') {
      if (s.startsWith(needle, i)) {
        const colon = skipWs(s, i + needle.length);
        if (colon < hi && s[colon] === ':') return colon;
      }
      const end = scanStringEnd(s, i);
      if (end === -1) return -1; // truncated string — nothing provable beyond
      i = end;
      continue;
    }
    if (c === '{' || c === '[') {
      const close = matchEnclosure(s, i);
      if (close === -1 || close >= hi) return -1;
      i = close;
    }
  }
  return -1;
};

const INCOMPLETE = { complete: false, value: null };

export function salvageField(text, dotPath) {
  const data = typeof text === 'string' ? text : '';
  const dotted = String(dotPath || '')
    .split('.')
    .filter(Boolean);
  if (!data || data[0] !== '{' || dotted.length === 0 || dotted.length > 4) return INCOMPLETE;

  // The scan region is INSIDE the current object: [lo, hi) bounds the braces,
  // so start after the opening `{` (data[0] === '{' is guaranteed above).
  let regionLo = 1;
  let regionHi = data.length;
  for (let k = 0; k < dotted.length; k += 1) {
    const colon = findKey(data, dotted[k], regionLo, regionHi);
    if (colon === -1) return INCOMPLETE;
    const vstart = skipWs(data, colon + 1);
    if (vstart >= data.length) return INCOMPLETE;
    const last = k === dotted.length - 1;
    const c = data[vstart];
    if (!last) {
      if (c !== '{') return INCOMPLETE;
      const close = matchBrace(data, vstart);
      // An unclosed parent object still bounds the search to what arrived; the
      // leaf's own boundary proof below decides completeness.
      regionLo = vstart + 1;
      regionHi = close === -1 ? data.length : close;
      continue;
    }
    if (c !== '"') return INCOMPLETE; // string fields only
    const end = scanStringEnd(data, vstart);
    if (end === -1) return INCOMPLETE; // cut inside the value — never trust a partial field
    const after = skipWs(data, end + 1);
    if (after >= data.length) return INCOMPLETE; // closed quote but no boundary proof — err closed
    const boundary = data[after];
    if (boundary !== ',' && boundary !== '}') return INCOMPLETE;
    try {
      return { complete: true, value: JSON.parse(data.slice(vstart, end + 1)) };
    } catch {
      return INCOMPLETE;
    }
  }
  return INCOMPLETE;
}
