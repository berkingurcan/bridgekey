import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { BridgeKeyApi } from './api-client.js';

const INSTRUCTIONS = `You help the user cash out USDC on Stellar to local money.
Steps: find_providers, then get_quotes, explain the best eligible option in plain words, then request_approval.
Never invent numbers: every amount, fee and rate comes from the tools. Live and indicative quotes are different things;
say which one you are showing. Indicative quotes cannot be executed.
You cannot approve anything yourself. request_approval returns a link; the owner approves in the BridgeKey app with one
prompt, and the payment goes out as soon as they do. Then use check_status. Only call retry_payment when check_status shows
ALLOWANCE_ACTIVE for more than a minute, and report exactly what the wallet answered.`;

const request = {
  residenceCountry: z.string().length(2).describe('Where the user lives, ISO 3166-1 alpha-2'),
  citizenship: z.string().length(2).describe('User citizenship, ISO 3166-1 alpha-2'),
  idTypes: z.array(z.enum(['passport', 'national_id', 'residence_permit', 'drivers_license'])).min(1),
  hasLocalBankAccount: z.boolean(),
  country: z.string().length(2).describe('Payout country, ISO 3166-1 alpha-2'),
  currency: z.string().length(3).describe('Payout currency, ISO 4217'),
  method: z.enum(['pix', 'bank_transfer', 'card', 'local_wallet', 'cash', 'qr']),
  amount: z.string().regex(/^\d+(\.\d{1,7})?$/).describe('USDC amount as a decimal string'),
};

type RequestArgs = { [K in keyof typeof request]: z.infer<(typeof request)[K]> };

function toApiRequest(args: RequestArgs) {
  return {
    user: {
      residenceCountry: args.residenceCountry.toUpperCase(),
      citizenship: args.citizenship.toUpperCase(),
      idTypes: args.idTypes,
      hasLocalBankAccount: args.hasLocalBankAccount,
    },
    destination: { country: args.country.toUpperCase(), currency: args.currency.toUpperCase(), method: args.method },
    inputAsset: 'USDC' as const,
    inputNetwork: 'stellar' as const,
    inputAmount: args.amount,
  };
}

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const think = async (min = 700, max = 1600) => {
  if (process.env.BRIDGEKEY_AGENT_FAST === '1') return;
  await sleep(min + Math.floor(Math.random() * Math.max(0, max - min)));
};

const tool = <Args>(work: (args: Args) => Promise<unknown>) => async (args: Args) => {
  try {
    return text(await work(args));
  } catch (error) {
    return { ...text({ error: error instanceof Error ? error.message : String(error) }), isError: true };
  }
};

export interface AgentConfig {
  /** Owner's Sumback wallet, C... */
  wallet: string;
}

export function createAgentServer(api: BridgeKeyApi, config: AgentConfig): McpServer {
  const server = new McpServer({ name: 'bridgekey', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  server.registerTool('find_providers', {
    title: 'Find providers',
    description: 'Lists off-ramp providers the user can actually use for this payout, and why the others are ruled out. Read-only.',
    inputSchema: request,
    annotations: { readOnlyHint: true },
  }, tool(async (args: RequestArgs) => {
    await api.log('agent.find_providers', `${args.amount} USDC ${args.country}/${args.method}`);
    await think(900, 1600);
    const out = await api.findProviders(toApiRequest(args));
    await api.log('agent.find_providers.done', 'eligibility checked', 'ok');
    return out;
  }));

  server.registerTool('get_quotes', {
    title: 'Compare quotes',
    description: 'Quotes from every eligible provider, ranked by net payout. `live` quotes come from the provider; '
      + '`indicative` ones are estimates and cannot be executed. Each has a `ref` to use with request_approval. Read-only.',
    inputSchema: request,
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, tool(async (args: RequestArgs) => {
    await api.log('agent.get_quotes', `${args.amount} USDC ${args.country}/${args.method}`);
    await think(1200, 2200);
    const out = await api.getQuotes(toApiRequest(args)) as { live?: unknown[]; indicative?: unknown[] };
    await api.log('agent.get_quotes.done', `${out.live?.length ?? 0} live, ${out.indicative?.length ?? 0} indicative`, 'ok');
    return out;
  }));

  server.registerTool('request_approval', {
    title: 'Ask the owner to approve',
    description: 'Creates the provider order for a live quote and drafts the allowance the owner approves: provider, '
      + 'maximum USDC, minimum net payout (1% below the quote), expiry. Returns a plain summary and a link the owner '
      + 'opens to approve. Moves no money.',
    inputSchema: {
      quoteRef: z.string().describe('The `ref` of a live quote from get_quotes'),
      beneficiary: z.record(z.string(), z.string()).describe('Payout details the provider needs, e.g. a Pix key'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, tool(async ({ quoteRef, beneficiary }: { quoteRef: string; beneficiary: Record<string, string> }) => {
    await api.log('agent.request_approval', `quote ${quoteRef.slice(0, 8)}`);
    await think(900, 1600);
    const result = (await api.cashout(quoteRef, config.wallet, beneficiary, randomUUID())) as {
      payout: { id: string };
      approval: { summary: unknown };
      approvalUrl?: string;
    };
    await api.log('agent.awaiting_approval', `payout ${result.payout.id.slice(0, 8)}`, 'ok');
    return { payoutId: result.payout.id, summary: result.approval.summary, approvalUrl: result.approvalUrl };
  }));

  server.registerTool('retry_payment', {
    title: 'Retry the payment',
    description: 'Sends the USDC again for an approved payout whose transfer did not go out (status ALLOWANCE_ACTIVE). '
      + 'The wallet only pays inside the approved allowance and refuses anything else; safe to repeat.',
    inputSchema: { payoutId: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, tool(async ({ payoutId }: { payoutId: string }) => {
    await api.log('agent.retry_payment', payoutId.slice(0, 8));
    await think(700, 1300);
    return api.retry(payoutId);
  }));

  server.registerTool('check_status', {
    title: 'Check payout status',
    description: 'Where a payout stands in its lifecycle, with its history. Read-only.',
    inputSchema: { payoutId: z.string() },
    annotations: { readOnlyHint: true },
  }, tool(async ({ payoutId }: { payoutId: string }) => {
    await api.log('agent.check_status', payoutId.slice(0, 8));
    await think(500, 1000);
    return api.status(payoutId);
  }));

  return server;
}
