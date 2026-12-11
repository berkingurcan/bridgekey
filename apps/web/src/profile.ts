import type { IdType, PayoutMethod, QuoteRequest } from '@bridgekey/core';
import { encodeStrKey } from '@bridgekey/pq/lite';

export interface MethodInfo {
  method: PayoutMethod;
  label: string;
  /** Key the provider expects in the beneficiary details. */
  field: string;
  fieldLabel: string;
  placeholder: string;
  inputMode?: 'text' | 'tel' | 'numeric' | 'email';
}

export interface Destination {
  country: string;
  currency: string;
  flag: string;
  methods: MethodInfo[];
}

const bank: MethodInfo = {
  method: 'bank_transfer',
  label: 'Bank account',
  field: 'accountNumber',
  fieldLabel: 'Account number',
  placeholder: 'Bank account number',
  inputMode: 'numeric',
};

/** Where BridgeKey can pay out today. Order is the order shown. */
export const DESTINATIONS: Destination[] = [
  {
    country: 'BR',
    currency: 'BRL',
    flag: '🇧🇷',
    methods: [{ method: 'pix', label: 'Pix', field: 'pixKey', fieldLabel: 'Pix key', placeholder: 'Email, phone, CPF or random key' }],
  },
  {
    country: 'PH',
    currency: 'PHP',
    flag: '🇵🇭',
    methods: [
      { method: 'local_wallet', label: 'GCash', field: 'walletNumber', fieldLabel: 'GCash number', placeholder: '09XX XXX XXXX', inputMode: 'tel' },
      bank,
    ],
  },
  {
    country: 'TH',
    currency: 'THB',
    flag: '🇹🇭',
    methods: [
      { method: 'qr', label: 'PromptPay', field: 'promptPayId', fieldLabel: 'PromptPay ID', placeholder: 'Phone or national ID number', inputMode: 'tel' },
      bank,
    ],
  },
  { country: 'VN', currency: 'VND', flag: '🇻🇳', methods: [bank] },
];

/** Countries offered for "Where do you live?" and citizenship. Names come from the browser, in the user's language. */
export const COUNTRIES = ['AR', 'BR', 'CL', 'CO', 'DE', 'ES', 'FR', 'GB', 'ID', 'IN', 'KE', 'MX', 'NG', 'PE', 'PH', 'PT', 'TH', 'TR', 'US', 'VN'];

const TIMEZONE_COUNTRY: Record<string, string> = {
  'America/Sao_Paulo': 'BR', 'America/Fortaleza': 'BR', 'America/Recife': 'BR', 'America/Bahia': 'BR',
  'America/Belem': 'BR', 'America/Manaus': 'BR', 'America/Cuiaba': 'BR', 'America/Porto_Velho': 'BR',
  'Asia/Manila': 'PH', 'Asia/Bangkok': 'TH', 'Asia/Ho_Chi_Minh': 'VN', 'Asia/Saigon': 'VN',
  'Europe/Istanbul': 'TR', 'America/Argentina/Buenos_Aires': 'AR', 'America/Buenos_Aires': 'AR',
  'America/Santiago': 'CL', 'America/Bogota': 'CO', 'America/Mexico_City': 'MX', 'America/Lima': 'PE',
  'Africa/Lagos': 'NG', 'Africa/Nairobi': 'KE', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Jakarta': 'ID',
  'Europe/Berlin': 'DE', 'Europe/Madrid': 'ES', 'Europe/Paris': 'FR', 'Europe/Lisbon': 'PT', 'Europe/London': 'GB',
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Los_Angeles': 'US',
};

export interface Profile {
  /** Where the user lives. */
  residence: string;
  citizenship: string;
  /** Payout country and method. */
  country: string;
  method: PayoutMethod;
}

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(undefined, { type: 'region' });
  } catch {
    return undefined;
  }
})();

export const countryName = (code: string) => regionNames?.of(code) ?? code;

export function destinationFor(country: string): Destination {
  return DESTINATIONS.find((d) => d.country === country) ?? DESTINATIONS[0]!;
}

export function methodFor(profile: Profile): MethodInfo {
  const destination = destinationFor(profile.country);
  return destination.methods.find((m) => m.method === profile.method) ?? destination.methods[0]!;
}

/** First guess from the device: time zone, then the language's region. No questions asked. */
export function guessProfile(): Profile {
  let residence: string | undefined;
  try {
    residence = TIMEZONE_COUNTRY[Intl.DateTimeFormat().resolvedOptions().timeZone];
  } catch {
    // no time zone available
  }
  residence ??= /-([A-Z]{2})$/.exec(navigator.language)?.[1];
  residence ??= 'BR';
  const destination = destinationFor(residence);
  return { residence, citizenship: residence, country: destination.country, method: destination.methods[0]!.method };
}

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage full or disabled: the app still works for this visit
  }
};

export function loadProfile(): Profile {
  const saved = read('bk.profile');
  if (saved) {
    try {
      return JSON.parse(saved) as Profile;
    } catch {
      // fall through to a fresh guess
    }
  }
  return guessProfile();
}

export const saveProfile = (profile: Profile) => write('bk.profile', JSON.stringify(profile));

export const loadPayee = (profile: Profile) => read(`bk.payee.${profile.country}.${profile.method}`) ?? '';
export const savePayee = (profile: Profile, value: string) => write(`bk.payee.${profile.country}.${profile.method}`, value);

export const loadAmount = () => read('bk.amount') ?? '100';
export const saveAmount = (amount: string) => write('bk.amount', amount);

/**
 * Test-money wallet address for this device. On a network, the wallet comes from the passkey
 * smart account created at sign-in instead.
 */
export function sandboxWallet(): string {
  const saved = read('bk.wallet');
  if (saved) return saved;
  const wallet = encodeStrKey('contract', crypto.getRandomValues(new Uint8Array(32)));
  write('bk.wallet', wallet);
  return wallet;
}

export const isKeyRegistered = (wallet: string) => read(`bk.pqRegistered.${wallet}`) === '1';
export const markKeyRegistered = (wallet: string) => write(`bk.pqRegistered.${wallet}`, '1');

export function toQuoteRequest(profile: Profile, amount: string): QuoteRequest {
  const idTypes: IdType[] = profile.residence === profile.citizenship ? ['national_id', 'passport'] : ['passport', 'residence_permit'];
  const destination = destinationFor(profile.country);
  return {
    user: {
      residenceCountry: profile.residence,
      citizenship: profile.citizenship,
      idTypes,
      hasLocalBankAccount: profile.residence === profile.country,
    },
    destination: { country: destination.country, currency: destination.currency, method: methodFor(profile).method },
    inputAsset: 'USDC',
    inputNetwork: 'stellar',
    inputAmount: amount,
  };
}
