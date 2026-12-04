// Prices in minor units (cents) to a display string, without floating-point surprises.
export function formatMinor(amount, currency, minorUnit = 2) {
  if (amount == null || amount === '') return null;
  const n = BigInt(Math.round(Number(amount)));
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const base = 10n ** BigInt(minorUnit);
  const whole = abs / base;
  const frac = minorUnit > 0 ? '.' + String(abs % base).padStart(minorUnit, '0') : '';
  return `${neg ? '-' : ''}${whole}${frac}${currency ? ' ' + currency : ''}`;
}

// Shopify predictive search returns decimal strings ("19.99"); keep them as they are.
export function formatDecimal(amount, currency) {
  if (amount == null || amount === '') return null;
  return `${amount}${currency ? ' ' + currency : ''}`;
}
