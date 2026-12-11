import { useEffect, useState } from 'react';
import type { PayoutState } from '@bridgekey/core';
import { getPayout, type Payout } from '../api.ts';
import { money, time } from '../format.ts';

const DONE: readonly PayoutState[] = ['COMPLETED', 'POLICY_REFUSED', 'QUOTE_EXPIRED', 'CRYPTO_NOT_RECEIVED', 'REFUNDED', 'KYC_REJECTED'];

const PROBLEMS: Partial<Record<PayoutState, string>> = {
  POLICY_REFUSED: 'Your wallet refused this payment, so nothing was sent.',
  QUOTE_EXPIRED: 'The approval ran out before the payment went out. Nothing was sent.',
  CRYPTO_NOT_RECEIVED: 'The provider has not received the USDC. Keep this receipt and contact support.',
  PAYOUT_FAILED: 'The payout failed. Your USDC is on its way back to your wallet.',
  REFUND_PENDING: 'The payout failed. Your USDC is on its way back to your wallet.',
  REFUNDED: 'The payout failed and your USDC is back in your wallet.',
  KYC_REJECTED: 'The provider could not verify your identity, so nothing was sent.',
};

interface Props {
  initial: Payout;
  providerName: string;
  payeeLabel: string;
  sandbox: boolean;
  onDone: () => void;
}

export function Tracker({ initial, providerName, payeeLabel, sandbox, onDone }: Props) {
  const [payout, setPayout] = useState(initial);
  const [offline, setOffline] = useState(false);
  const state = payout.status.state;

  useEffect(() => {
    if (DONE.includes(state)) return;
    let delay = 1000;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const poll = async () => {
      try {
        const next = await getPayout(payout.id);
        if (stopped) return;
        setOffline(false);
        delay = 1000;
        setPayout(next);
        if (DONE.includes(next.status.state)) return;
      } catch {
        setOffline(true);
        delay = Math.min(delay * 2, 10_000);
      }
      if (!stopped) timer = setTimeout(poll, delay);
    };
    timer = setTimeout(poll, delay);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // Poll from the moment the payout id is known until it settles.
  }, [payout.id, DONE.includes(state)]);

  const reachedAt = (s: PayoutState) => payout.history.find((h) => h.state === s)?.updatedAt;
  const steps: Array<{ state: PayoutState; label: string }> = [
    { state: 'ALLOWANCE_ACTIVE', label: 'Approved' },
    { state: 'CRYPTO_SENT', label: 'USDC sent from your wallet' },
    { state: 'CRYPTO_RECEIVED', label: `${providerName} received it` },
    { state: 'FIAT_PAYOUT_PENDING', label: `Paying out to ${payeeLabel}` },
    { state: 'COMPLETED', label: 'Paid' },
  ];
  const problem = PROBLEMS[state];
  const current = problem ? -1 : steps.findIndex((s) => !reachedAt(s.state));
  const amount = money(payout.quote.netPayout, payout.quote.outputCurrency);

  return (
    <section className="slip tracker" aria-labelledby="tracker-title">
      <div className="slip-part">
        <p className="label" id="tracker-title">{state === 'COMPLETED' ? 'Delivered' : problem ? 'Stopped' : 'On its way'}</p>
        <p className="amount">{amount}</p>
        <p className="meta">to {payeeLabel}</p>
        {state === 'COMPLETED' && <div className="stamp" aria-hidden>Paid</div>}
      </div>

      <div className="slip-part">
        {problem ? (
          <p className="problem" role="alert">{problem}</p>
        ) : (
          <ol className="steps" aria-live="polite">
            {steps.map((step, i) => {
              const at = reachedAt(step.state);
              const status = at ? 'done' : i === current ? 'now' : 'next';
              return (
                <li key={step.state} className={status} aria-current={status === 'now' ? 'step' : undefined}>
                  <span className="dot" aria-hidden />
                  <span className="step-label">{step.label}</span>
                  {at && <time dateTime={at}>{time(at)}</time>}
                </li>
              );
            })}
          </ol>
        )}
        {offline && <p className="hint">Reconnecting…</p>}
      </div>

      <div className="slip-part receipt">
        <dl>
          <div>
            <dt>Payment ID</dt>
            <dd>{payout.id.slice(0, 8)}</dd>
          </div>
          {payout.txHash && (
            <div>
              <dt>{sandbox ? 'Test transaction' : 'Stellar transaction'}</dt>
              <dd>{payout.txHash.length > 16 ? `${payout.txHash.slice(0, 8)}…${payout.txHash.slice(-6)}` : payout.txHash}</dd>
            </div>
          )}
        </dl>
        {DONE.includes(state) && (
          <button className="secondary" onClick={onDone}>Cash out again</button>
        )}
      </div>
    </section>
  );
}
