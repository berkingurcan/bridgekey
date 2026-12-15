/**
 * Cloudflare Workers entry: one Worker serves the web app and the API.
 *
 * - Static files (apps/web/dist) are served by Workers Static Assets; only /api/* reaches this code.
 * - /api/* goes to a single Durable Object that runs the same Hono app as the Node server. One
 *   instance means every request sees the same quotes, payouts and sandbox wallet.
 * - After each request that changes something, the Durable Object saves a snapshot to its storage,
 *   so nothing is lost when Cloudflare recycles it.
 */
import { buildRuntime, type Runtime, type RuntimeEnv, type RuntimeSnapshot } from './setup.js';

// The few Cloudflare types used here, written out so the rest of the repo keeps Node's types.
interface DurableObjectStorage {
  get<T>(keys: string[]): Promise<Map<string, T>>;
  put(entries: Record<string, unknown>): Promise<void>;
}
interface DurableObjectState {
  storage: DurableObjectStorage;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}
interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}
interface Env {
  STATE: DurableObjectNamespace;
  ASSETS: { fetch(request: Request): Promise<Response> };
  [name: string]: unknown;
}

/** Plain-text variables only (wrangler "vars" and secrets); bindings are objects and are left out. */
function textVars(env: Env): RuntimeEnv {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

const KEYS = ['version', 'store', 'sandbox'] as const;

/** Requests that can change state. GET /payouts/:id counts: it records the stages the provider reports. */
const changesState = (request: Request, path: string) => request.method !== 'GET' || path.startsWith('/payouts/');

export class BridgeKeyState {
  private runtime!: Runtime;

  constructor(
    private readonly state: DurableObjectState,
    env: Env,
  ) {
    void state.blockConcurrencyWhile(async () => {
      const saved = await state.storage.get<unknown>([...KEYS]);
      const snapshot = saved.get('version') === 1 ? (Object.fromEntries(saved) as unknown as RuntimeSnapshot) : undefined;
      this.runtime = buildRuntime(textVars(env), snapshot);
    });
  }

  async fetch(request: Request): Promise<Response> {
    const response = await this.runtime.app.fetch(request);
    if (changesState(request, new URL(request.url).pathname)) {
      const { version, store, sandbox } = this.runtime.snapshot();
      await this.state.storage.put({ version, store, ...(sandbox ? { sandbox } : {}) });
    }
    return response;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      url.pathname = url.pathname.slice('/api'.length) || '/';
      const instance = env.STATE.get(env.STATE.idFromName('bridgekey-sandbox'));
      return instance.fetch(new Request(url, request));
    }
    return env.ASSETS.fetch(request);
  },
};
