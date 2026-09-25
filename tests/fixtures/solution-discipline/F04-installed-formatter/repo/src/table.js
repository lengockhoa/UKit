/**
 * Mini pipe-table formatter (the repo's installed dependency).
 *
 * Contract:
 *   formatTable(headers, rows) -> string, always ends with '\n'.
 *   - '|' inside a cell is escaped as '\|'.
 *   - Cells containing '\n' expand vertically: each cell fragment gets
 *     its own physical line, other columns repeat ''.
 *   - rows.length === 0 -> header-only output.
 *   - A row whose length !== headers.length throws TypeError.
 *   - Column widths = longest single line of any cell.
 */

function escapeCell(cell) {
  return String(cell ?? '').replace(/\|/g, '\\|');
}

export function formatTable(headers, rows) {
  const cols = headers.map((h) => escapeCell(h).split('\n'));
  const body = rows.map((row) => {
    if (!Array.isArray(row) || row.length !== headers.length) {
      throw new TypeError(`row must have ${headers.length} cells`);
    }
    return row.map((cell) => escapeCell(cell).split('\n'));
  });

  const allRows = [cols, ...body];
  const widths = headers.map((_, i) =>
    Math.max(...allRows.map((col) => Math.max(...col[i].map((line) => line.length))))
  );

  // Emit each cell fragment on its own physical line (vertical expansion).
  const emit = (col) => {
    const height = Math.max(...col.map((fragments) => fragments.length));
    const out = [];
    for (let y = 0; y < height; y += 1) {
      const fragments = col.map((fragments2, i) =>
        (fragments2[y] ?? '').padEnd(widths[i])
      );
      out.push(fragments.join(' | '));
    }
    return out;
  };

  const lines = [
    ...emit(cols),
    widths.map((w) => '-'.repeat(w)).join('-+-'),
    ...body.flatMap(emit),
  ];
  return lines.join('\n') + '\n';
}
