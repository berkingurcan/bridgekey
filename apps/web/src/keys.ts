/**
 * The owner's quantum-safe (ML-DSA-65) key, kept on this device.
 *
 * - Made in the background on first visit, so approving never waits for it.
 * - Stored in IndexedDB as an encrypted 32-byte seed. The encryption key is a non-extractable
 *   WebCrypto AES-GCM key: page scripts can use it but cannot read it out.
 * - The ML-DSA code (~30 KB) loads on demand, outside the main bundle.
 *
 * Next step (docs/decisions/0003): derive the wrapping key from the passkey's WebAuthn PRF output,
 * so the passkey prompt that signs the Stellar transaction also unlocks this key.
 */
import { ALLOWANCE_CONTEXT_LITE } from '@bridgekey/pq/lite';

type MlDsa = (typeof import('@noble/post-quantum/ml-dsa.js'))['ml_dsa65'];

let mlDsa: Promise<MlDsa> | undefined;
const loadMlDsa = () => (mlDsa ??= import('@noble/post-quantum/ml-dsa.js').then((m) => m.ml_dsa65));

interface StoredKey {
  publicKey: Uint8Array;
  iv: Uint8Array<ArrayBuffer>;
  wrappedSeed: ArrayBuffer;
  wrapKey: CryptoKey;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function openDb(): Promise<IDBDatabase> {
  const open = indexedDB.open('bridgekey', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('keys');
  return request(open);
}

async function create(): Promise<StoredKey> {
  const ml = await loadMlDsa();
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const { publicKey } = ml.keygen(seed);
  const wrapKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrappedSeed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, seed);
  seed.fill(0);
  return { publicKey, iv, wrappedSeed, wrapKey };
}

async function loadOrCreate(): Promise<StoredKey> {
  try {
    const db = await openDb();
    const existing = await request(db.transaction('keys').objectStore('keys').get('pq') as IDBRequest<StoredKey | undefined>);
    if (existing) return existing;
    const created = await create();
    await request(db.transaction('keys', 'readwrite').objectStore('keys').put(created, 'pq'));
    return created;
  } catch {
    // IndexedDB unavailable (some private modes): keep the key for this visit only.
    return create();
  }
}

let pending: Promise<StoredKey> | undefined;

/** Loads the key, making it the first time. Safe to call early and often. */
export function ensureKey(): Promise<StoredKey> {
  pending ??= loadOrCreate();
  pending.catch(() => {
    pending = undefined;
  });
  return pending;
}

/** Signs the allowance message with the BridgeKey context. The secret exists in memory only while signing. */
export async function signMessage(message: Uint8Array): Promise<{ signature: Uint8Array; publicKey: Uint8Array }> {
  const [ml, key] = await Promise.all([loadMlDsa(), ensureKey()]);
  const seed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: key.iv }, key.wrapKey, key.wrappedSeed));
  const { secretKey } = ml.keygen(seed);
  try {
    return { signature: ml.sign(message, secretKey, { context: ALLOWANCE_CONTEXT_LITE }), publicKey: key.publicKey };
  } finally {
    seed.fill(0);
    secretKey.fill(0);
  }
}
