// Amounts are integers in minor units (cents), so sums never pick up float error.

/**
 * Reads what a person typed into an amount box.
 * Accepts "12", "12.5", "12,50" and "1,234.56". Returns cents, or null if it is not a positive amount.
 */
export function parseAmount(input: string): number | null {
  let text = input.trim().replace(/\s/g, '');
  if (!text) return null;

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    // Both present: the later one is the decimal separator.
    const thousands = lastComma > lastDot ? '.' : ',';
    text = text.split(thousands).join('');
    text = text.replace(',', '.');
  } else if (lastComma !== -1) {
    // Only commas: "1,234" groups thousands, "12,5" is a decimal comma.
    text = /^\d{1,3}(,\d{3})+$/.test(text) ? text.split(',').join('') : text.replace(',', '.');
  }

  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return cents > 0 ? cents : null;
}

export const toDecimal = (minor: number) => minor / 100;

/** Decimal text for an edit box, for example 1250 becomes "12.50". */
export const toInputValue = (minor: number) => (minor / 100).toFixed(2);

export function isValidCurrency(code: string): boolean {
  if (!/^[A-Za-z]{3}$/.test(code)) return false;
  try {
    new Intl.NumberFormat(undefined, { style: 'currency', currency: code });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(undefined, options);
    formatters.set(key, f);
  }
  return f;
}

/**
 * Full amount with currency, for example "$12.50". Pass a negative number for money out.
 * Negative amounts carry a real minus sign (U+2212), which is as wide as the plus sign.
 */
export function formatMoney(minor: number, currency: string, sign: 'auto' | 'always' = 'auto'): string {
  const signDisplay = sign === 'always' ? 'exceptZero' : 'auto';
  return formatter(`${currency}:${signDisplay}`, { style: 'currency', currency, signDisplay })
    .format(minor / 100)
    .replace('-', '\u2212');
}

/** Short amount without currency for tight places such as calendar cells. */
export function formatCompact(minor: number): string {
  const value = Math.abs(minor) / 100;
  if (value < 100) {
    return formatter('compact:small', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  }
  if (value < 10000) {
    return formatter('compact:mid', { maximumFractionDigits: 0 }).format(value);
  }
  return formatter('compact:large', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}
