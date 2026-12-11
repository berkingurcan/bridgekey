import { Account, BASE_FEE, Contract, rpc, scValToNative, TransactionBuilder, xdr } from '@stellar/stellar-sdk';

export interface ReflectorConfig {
  rpcUrl: string;
  networkPassphrase: string;
  /** Reflector foreign-exchange oracle contract, C... (see https://reflector.network). */
  contractId: string;
  /** Any existing account. Used only as the source of a simulated, never-submitted transaction. */
  sourceAccount: string;
}

export interface PriceData {
  price: bigint;
  timestamp: bigint;
}

/** Something that can give a reference rate: units of `currency` per 1 USD. */
export interface FxSource {
  usdRate(currency: string): Promise<string>;
}

/** Reflector's SEP-40 asset enum: `Stellar(Address)` or `Other(Symbol)`. Fiat codes use `Other`. */
export function otherAsset(symbol: string): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Other'), xdr.ScVal.scvSymbol(symbol)]);
}

/**
 * Reflector prices an asset in its base asset (check `base()`; the FX feed is quoted in USD).
 * A price of BRL in USD inverts to BRL per 1 USD. Pure, so it is unit-tested.
 */
export function invertPrice(price: bigint, decimals: number, outDecimals = 6): string {
  if (price <= 0n) throw new RangeError('Price must be positive');
  const scaled = 10n ** BigInt(decimals + outDecimals) / price;
  const digits = scaled.toString().padStart(outDecimals + 1, '0');
  return `${digits.slice(0, -outDecimals)}.${digits.slice(-outDecimals)}`;
}

export class ReflectorClient implements FxSource {
  private readonly server: rpc.Server;
  private readonly contract: Contract;
  private decimalsCache?: number;

  constructor(private readonly config: ReflectorConfig) {
    this.server = new rpc.Server(config.rpcUrl);
    this.contract = new Contract(config.contractId);
  }

  async decimals(): Promise<number> {
    this.decimalsCache ??= Number(await this.read('decimals'));
    return this.decimalsCache;
  }

  async base(): Promise<unknown> {
    return this.read('base');
  }

  /** Latest price of a fiat code in the oracle's base asset, or null if the feed has none. */
  async lastPrice(symbol: string): Promise<PriceData | null> {
    const value = (await this.read('lastprice', otherAsset(symbol))) as PriceData | undefined | null;
    return value ?? null;
  }

  /** Units of `currency` per 1 USD. USDC is treated as 1 USD for the spread comparison. */
  async usdRate(currency: string): Promise<string> {
    const [price, decimals] = await Promise.all([this.lastPrice(currency), this.decimals()]);
    if (!price) throw new Error(`Reflector has no price for ${currency}`);
    return invertPrice(price.price, decimals);
  }

  private async read(method: string, ...args: xdr.ScVal[]): Promise<unknown> {
    const tx = new TransactionBuilder(new Account(this.config.sourceAccount, '0'), {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();
    const result = await this.server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(result) || !result.result) {
      throw new Error(`Reflector ${method} simulation failed`);
    }
    return scValToNative(result.result.retval);
  }
}
