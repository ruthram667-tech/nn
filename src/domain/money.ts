import type { BasisPoints, Paise } from './types';

/**
 * Convert rupees string/number safely into integer paise without floating-point drift.
 * Examples: "8" -> 800, "9.5" -> 950, "1402.25" -> 140225.
 */
export function rupeesToPaise(input: string | number): Paise {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 0;
    return Math.round(input * 100);
  }
  const cleaned = input.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return 0;
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const match = unsigned.match(/^(\d+)(?:\.(\d{0,2}))?/);
  if (!match) return 0;
  const whole = parseInt(match[1], 10);
  const fracRaw = match[2] ?? '';
  const frac = parseInt(fracRaw.padEnd(2, '0'), 10);
  const paise = whole * 100 + frac;
  return negative ? -paise : paise;
}

/** Convert integer paise into a plain decimal rupees string (e.g. "1241" or "1241.50"). */
export function paiseToRupeesInput(paise: Paise): string {
  const safe = Math.trunc(paise || 0);
  if (safe % 100 === 0) return String(safe / 100);
  return (safe / 100).toFixed(2);
}

/**
 * Format integer paise as Indian currency string (₹1,241 or ₹1,241.50).
 * Shows paise only when non-zero unless alwaysShowPaise is true.
 */
export function formatINR(paise: Paise, alwaysShowPaise = false): string {
  const safe = Math.trunc(paise || 0);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');
  const suffix = alwaysShowPaise || rem !== 0 ? `.${String(rem).padStart(2, '0')}` : '';
  return `${negative ? '-' : ''}₹${formattedRupees}${suffix}`;
}

/** Format quantity with Indian grouping. */
export function formatQty(qty: number): string {
  return Math.trunc(qty || 0).toLocaleString('en-IN');
}

/**
 * Multiply integer paise by basis points (1000 bps = 10%, 10000 bps = 100%).
 * Rounded half-away-from-zero to nearest integer paise.
 */
export function mulBps(amountPaise: Paise, bps: BasisPoints): Paise {
  const safeAmount = Math.trunc(amountPaise || 0);
  const safeBps = Math.trunc(bps || 0);
  const product = safeAmount * safeBps;
  if (product === 0) return 0;
  const sign = product < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(product) + 5000) / 10000);
}

/** Convert percentage input (e.g. "10" or "7.5") into integer basis points (1000, 750). */
export function percentToBps(input: string | number): BasisPoints {
  const num = typeof input === 'number' ? input : parseFloat(String(input).replace(/[%\s]/g, ''));
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(10000, Math.round(num * 100)));
}

/** Convert integer basis points to display string (e.g. 1000 -> "10", 750 -> "7.5"). */
export function bpsToPercentLabel(bps: BasisPoints): string {
  const safe = Math.trunc(bps || 0);
  if (safe % 100 === 0) return String(safe / 100);
  return (safe / 100).toFixed(safe % 10 === 0 ? 1 : 2);
}

/** Multiply quantity by unit rate (paise), returning integer paise. */
export function lineTotalPaise(qty: number, unitRatePaise: Paise): Paise {
  return Math.trunc(qty || 0) * Math.trunc(unitRatePaise || 0);
}
