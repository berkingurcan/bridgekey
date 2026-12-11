import { serve } from '@hono/node-server';
import { buildRuntime } from './setup.js';

/** Local Node server. On Cloudflare, worker.ts runs the same API. */
const runtime = buildRuntime({ WEB_URL: 'http://localhost:5173', ...process.env });
const port = Number(process.env.PORT ?? 8787);

serve({ fetch: runtime.app.fetch, port }, () => {
  const ids = runtime.providers.all().map((p) => p.id).join(', ');
  console.log(`BridgeKey API on http://localhost:${port} (${runtime.mode}; providers: ${ids})`);
  if (runtime.mode === 'sandbox') console.log('SANDBOX: test money only. Approvals are verified for real (ML-DSA-65); payments are simulated.');
  if (runtime.usingPlaceholderRates) console.log('Reflector not configured: using DEV ONLY placeholder rates.');
});
