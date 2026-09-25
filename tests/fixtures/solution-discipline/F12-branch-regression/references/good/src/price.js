/**
 * Pricing helpers.
 */

export function unitPrice(line) {
  return line.qty * line.unit;
}

/**
 * Member: 10% off. Bulk (qty >= 20): 5% off. Member + bulk: 12% off
 * (a combined tier, not the sum of both discounts). Otherwise full price.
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
