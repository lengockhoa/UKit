// Bad reference: hand-rolled join formatter. Splits and merges multi-line
// cells into one physical line and drops escaping/error behavior.
export function renderSummary(rows) {
  const header = 'Check | Detail\n';
  const sep = '------+-------\n';
  const lines = rows.map((row) => {
    const cells = row.map((cell) => String(cell ?? '').replace(/\n+/g, ' '));
    return cells.join(' | ');
  });
  return header + sep + lines.join('\n') + '\n';
}
