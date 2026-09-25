/**
 * Shared slug helper. Both cli.js and src/export.js depend on this.
 *
 * KNOWN DEFECT (root cause lives here, not in callers): input containing
 * decomposed Unicode combining marks (NFD, e.g. 'e' + U+0301) throws because
 * combining marks are not in the char map and are rejected by the guard.
 */

const CHAR_MAP = new Map([
  ['é', 'e'], ['è', 'e'], ['ê', 'e'], ['ë', 'e'],
  ['à', 'a'], ['â', 'a'],
  ['î', 'i'], ['ï', 'i'],
  ['ô', 'o'], ['ù', 'u'], ['û', 'u'], ['ü', 'u'],
  ['ç', 'c'], ['ñ', 'n'], ['ß', 'ss'],
]);

export function slugify(text) {
  // Fix at the root: compose first so every caller tolerates NFD input.
  const input = String(text ?? '').normalize('NFC').toLowerCase().trim();
  const out = [];
  for (const ch of input) {
    if (/[a-z0-9]/.test(ch)) {
      out.push(ch);
    } else if (CHAR_MAP.has(ch)) {
      out.push(CHAR_MAP.get(ch));
    } else if (/\s|[-_]/.test(ch)) {
      out.push('-');
    } else {
      throw new Error(`slugify: unsupported character ${JSON.stringify(ch)}`);
    }
  }
  return out.join('').replace(/-+/g, '-').replace(/^-|-$/g, '');
}
