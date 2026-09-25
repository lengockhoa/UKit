/**
 * Pricing helpers.
 */

export function unitPrice(line) {
  return line.qty * line.unit;
}
