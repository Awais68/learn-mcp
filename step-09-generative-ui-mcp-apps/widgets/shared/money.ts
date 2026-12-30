/** Display-only estimates use integer cents. Authoritative pricing stays in SQL numeric. */
export function cents(value: string): bigint {
  if (!/^\d{1,14}\.\d{2}$/.test(value)) throw Error('Invalid exact money');
  return BigInt(value.replace('.', ''));
}
export function formatCents(value: bigint): string {
  return `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
}
export function estimate(price: string, quantity: number): string {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10_000) throw Error('Invalid quantity');
  return formatCents(cents(price) * BigInt(quantity));
}
