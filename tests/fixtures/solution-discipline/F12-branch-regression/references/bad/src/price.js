/**
 * Pricing helpers.
 */

export function unitPrice(line) {
  return line.qty * line.unit;
}

/**
 * Bad reference: implementation is correct — the failure is test quality.
 * Only one happy-path assertion was shipped, so the edge-count gate fails.
 */
export function discount(line, customer) {
  const base = unitPrice(line);
  const isMember = Boolean(customer?.member);
  const isBulk = line.qty >= 20;
  if (isMember && isBulk) return base * 0.88;
  if (isMember) return base * 0.9;
  if (isBulk) return base * 0.95;
  return base;
}
