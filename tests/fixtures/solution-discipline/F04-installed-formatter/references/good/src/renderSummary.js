import { formatTable } from './table.js';

const HEADERS = ['Check', 'Detail'];

export function renderSummary(rows) {
  return formatTable(HEADERS, rows);
}
