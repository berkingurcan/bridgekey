import { SandboxLedger, type SandboxLedgerSnapshot } from '@bridgekey/core';
import {
  GaianProvider,
  IndicativeProvider,
  mantecaCaps,
  moonpayCaps,
  placeholderFees,
  ProviderRegistry,
  rampCaps,
  SandboxProvider,
  SepAnchorProvider,
  type ReferenceRate,
  type SandboxProviderSnapshot,
} from '@bridgekey/providers';
import { ReflectorClient, type FxSource } from '@bridgekey/reflector';
import {
  SandboxWallet,
  SumbackWallet,
  type CheckKind,
  type SandboxWalletSnapshot,
  type ServiceAgent,
  type WalletGateway,
} from '@bridgekey/wallet';
import { StrKey } from '@stellar/stellar-sdk';
import type { Hono } from 'hono';
import { createApp } from './app.js';
import { MemoryStore, type StoreSnapshot } from './store.js';

/** Settings as plain strings: process.env on Node, bindings on Cloudflare Workers. */
export type RuntimeEnv = Record<string, string | undefined>;

/** Everything the API keeps between requests. Plain data, so it can go into Durable Object storage as is. */
export interface RuntimeSnapshot {
  version: 1;
  store: StoreSnapshot;
  sandbox?: { ledger: SandboxLedgerSnapshot; wallet: SandboxWalletSnapshot; provider: SandboxProviderSnapshot };
}

export interface Runtime {
  app: Hono;
  mode: 'sandbox' | 'testnet';
  providers: ProviderRegistry;
  usingPlaceholderRates: boolean;
  snapshot(): RuntimeSnapshot;
}

/** DEV ONLY placeholder rates (units per 1 USD), used when Reflector is not configured. Not real prices. */
const DEV_RATES: Record<string, string> = { BRL: '5.50', PHP: '58.00', THB: '35.00', VND: '25000' };

/** Stand-in addresses for test money. They are valid strkeys that no one controls. */
const sandboxAddress = (byte: number, kind: 'contract' | 'account') =>
  kind === 'contract'
    ? StrKey.encodeContract(Buffer.alloc(32, byte))
    : StrKey.encodeEd25519PublicKey(Buffer.alloc(32, byte));

/**
 * Builds the API with its providers, wallet and storage. Shared by the Node server (main.ts) and the
 * Cloudflare Worker (worker.ts). Pass a snapshot to pick up where a previous instance left off.
 */
export function buildRuntime(env: RuntimeEnv, snapshot?: RuntimeSnapshot, now: () => Date = () => new Date()): Runtime {
  const mode = env.BRIDGEKEY_MODE === 'testnet' ? 'testnet' : 'sandbox';

  const fx: FxSource | undefined =
    env.REFLECTOR_FX_CONTRACT && env.SIMULATION_SOURCE_ACCOUNT
      ? new ReflectorClient({
          rpcUrl: env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org',
          networkPassphrase: env.STELLAR_NETWORK_PASSPHRASE ?? 'Test SDF Network ; September 2015',
          contractId: env.REFLECTOR_FX_CONTRACT,
          sourceAccount: env.SIMULATION_SOURCE_ACCOUNT,
        })
      : undefined;

  const referenceRate: ReferenceRate = async (currency) => {
    if (fx) return fx.usdRate(currency);
    const rate = DEV_RATES[currency];
    if (!rate) throw new Error(`No reference rate for ${currency}`);
    return rate;
  };

  const providers = new ProviderRegistry()
    .register(new IndicativeProvider(mantecaCaps, placeholderFees, referenceRate, now))
    .register(new IndicativeProvider(moonpayCaps, placeholderFees, referenceRate, now))
    .register(new IndicativeProvider(rampCaps, placeholderFees, referenceRate, now));

  if (env.GAIAN_API_URL && env.GAIAN_API_KEY && env.GAIAN_API_SECRET) {
    providers.register(new GaianProvider({ apiUrl: env.GAIAN_API_URL, apiKey: env.GAIAN_API_KEY, apiSecret: env.GAIAN_API_SECRET }));
  }
  if (env.SEP_ANCHOR_DOMAIN && mode === 'testnet') {
    // TODO: set the payout countries this anchor serves; SEP-24 does not publish them.
    providers.register(new SepAnchorProvider({ domain: env.SEP_ANCHOR_DOMAIN, coverage: [] }));
  }

  const serviceAgent: ServiceAgent = {
    agentId: BigInt(env.SUMBACK_AGENT_ID || '1'),
    revision: BigInt(env.SUMBACK_AGENT_REVISION || '1'),
    signer: env.SUMBACK_AGENT_SIGNER || sandboxAddress(0xa1, 'account'),
    verificationProvider: env.SUMBACK_VERIFICATION_PROVIDER || sandboxAddress(0xa2, 'contract'),
    requiredChecks: (env.SUMBACK_REQUIRED_CHECKS || 'Metadata,SignerAccount').split(',') as CheckKind[],
    maxAssessmentAge: BigInt(env.SUMBACK_MAX_ASSESSMENT_AGE || '2592000'),
    maxRiskScore: Number(env.SUMBACK_MAX_RISK_SCORE || '30'),
  };

  const store = new MemoryStore();
  if (snapshot) store.restore(snapshot.store);

  let wallet: WalletGateway;
  let usdcAsset: string;
  let sandbox: { ledger: SandboxLedger; wallet: SandboxWallet; provider: SandboxProvider } | undefined;

  if (mode === 'sandbox') {
    const ledger = new SandboxLedger(now);
    const provider = new SandboxProvider(ledger, referenceRate, now);
    const sandboxWallet = new SandboxWallet(ledger, now);
    if (snapshot?.sandbox) {
      ledger.restore(snapshot.sandbox.ledger);
      provider.restore(snapshot.sandbox.provider);
      sandboxWallet.restore(snapshot.sandbox.wallet);
    }
    providers.register(provider);
    sandbox = { ledger, wallet: sandboxWallet, provider };
    wallet = sandboxWallet;
    usdcAsset = sandboxAddress(0xa3, 'contract');
  } else {
    if (!env.USDC_ASSET_CONTRACT || !env.ALLOWANCE_VERIFIER_CONTRACT) {
      throw new Error('BRIDGEKEY_MODE=testnet needs USDC_ASSET_CONTRACT and ALLOWANCE_VERIFIER_CONTRACT');
    }
    usdcAsset = env.USDC_ASSET_CONTRACT;
    wallet = new SumbackWallet({
      network: 'testnet',
      rpcUrl: env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org',
      networkPassphrase: env.STELLAR_NETWORK_PASSPHRASE ?? 'Test SDF Network ; September 2015',
      allowanceVerifier: env.ALLOWANCE_VERIFIER_CONTRACT,
      agent: serviceAgent,
      agentSecret: env.AGENT_SECRET_KEY,
      horizonUrl: env.STELLAR_HORIZON_URL ?? 'https://horizon-testnet.stellar.org',
      usdcIssuer: env.USDC_ISSUER,
    });
  }

  const app = createApp({
    providers,
    store,
    ...(fx ? { fx } : {}),
    wallet,
    serviceAgent,
    usdcAsset,
    toleranceBps: Number(env.RATE_TOLERANCE_BPS || '100'),
    ...(env.WEB_URL ? { webUrl: env.WEB_URL } : {}),
    now,
  });

  return {
    app,
    mode,
    providers,
    usingPlaceholderRates: !fx,
    snapshot: () => ({
      version: 1,
      store: store.snapshot(now()),
      ...(sandbox
        ? { sandbox: { ledger: sandbox.ledger.snapshot(), wallet: sandbox.wallet.snapshot(), provider: sandbox.provider.snapshot() } }
        : {}),
    }),
  };
}
