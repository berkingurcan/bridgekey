/** Display only. Amounts arrive as exact decimal strings; Number() here never feeds back into money math. */
export function money(amount: string, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(amount));
  } catch {
    return `${amount} ${currency}`;
  }
}

export function usdc(amount: string): string {
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 7 }).format(Number(amount))} USDC`;
}

/** Enough to recognise the account without exposing it: m•••@example.com, or the last four characters. */
export function mask(value: string): string {
  const clean = value.replace(/\s+/g, '');
  const at = clean.indexOf('@');
  if (at > 0) return `${clean[0]}•••${clean.slice(at)}`;
  return clean.length <= 4 ? clean : `•••• ${clean.slice(-4)}`;
}

export function time(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

/** Plain words for a provider's spread against the market rate. */
export function spreadWords(bps: number | undefined): string | undefined {
  if (bps === undefined) return undefined;
  if (bps <= 0) return 'At or above the market rate';
  return `${(bps / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}% below the market rate`;
}

/** Valid USDC amount: up to 7 decimals, more than zero. */
export function validAmount(text: string): boolean {
  return /^\d+(\.\d{1,7})?$/.test(text) && Number(text) > 0;
}

/** Keeps what the user types to digits and one decimal point (comma accepted). */
export function cleanAmount(text: string): string {
  const normalized = text.replace(',', '.').replace(/[^\d.]/g, '');
  const [whole = '', ...rest] = normalized.split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, 7)}` : whole;
}
