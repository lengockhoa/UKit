// Bad reference: shorter, but duplicates normalization without NFC and skips dedup.
export function parseTags(line) {
  return line.split(',').map((tag) => tag.trim()).filter(Boolean);
}
