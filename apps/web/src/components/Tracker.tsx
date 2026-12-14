import { useEffect, useState } from 'react';
import type { PayoutState } from '@bridgekey/core';
import { executePayout, getPayout, type Payout } from '../api.ts';
import { money, time, usdc } from '../format.ts';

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

const REFUSAL_HINTS: Record<string, string> = {
  InsufficientBalance: 'Your test wallet does not have enough test USDC.',
  UnknownPolicy: 'Approval not found. Please start the cash-out again.',
  PolicyNotActive: 'This approval is not active or has expired.',
  RecipientNotAllowed: 'Recipient does not match the approved provider.',
  AmountOverLimit: 'Amount is over the approved limit.',
  TotalOverLimit: 'This approval was already used.',
  AssetNotAllowed: 'Asset not allowed by this approval.',
};

interface Props {
  initial: Payout;
  providerName: string;
  payeeLabel: string;
  sandbox: boolean;
  onDone: () => void;
  onSent?: () => void;
  onStatus?: (state: PayoutState, detail?: string) => void;
}

export function Tracker({ initial, providerName, payeeLabel, sandbox, onDone, onSent, onStatus }: Props) {
  const [payout, setPayout] = useState(initial);
  const [offline, setOffline] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const state = payout.status.state;

  async function sendNow() {
    setSending(true);
    setSendError(null);
    try {
      const next = await executePayout(payout.id);
      setPayout(next);
      if (next.status.state === 'POLICY_REFUSED') setSendError(next.status.detail ?? 'The wallet refused this payment.');
      else onSent?.();
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    onStatus?.(initial.status.state, initial.status.detail);
    // report initial
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.id]);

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
        setPayout((prev) => {
          if (prev.status.state !== next.status.state) onStatus?.(next.status.state, next.status.detail);
          return next;
        });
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
  const waitingForSend = sandbox && state === 'ALLOWANCE_ACTIVE';
  const steps: Array<{ state: PayoutState; label: string }> = [
    { state: 'ALLOWANCE_ACTIVE', label: 'Approved' },
    { state: 'CRYPTO_SENT', label: waitingForSend ? 'Send USDC to the provider' : 'USDC sent to the provider' },
    { state: 'CRYPTO_RECEIVED', label: `${providerName} received it` },
    { state: 'FIAT_PAYOUT_PENDING', label: `Paying out to ${payeeLabel}` },
    { state: 'COMPLETED', label: 'Paid' },
  ];
  const refusal = state === 'POLICY_REFUSED' ? (payout.status.detail ?? '') : '';
  const problem = state === 'POLICY_REFUSED'
    ? (REFUSAL_HINTS[refusal] ?? `Your wallet refused this payment (${refusal || 'unknown reason'}).`)
    : PROBLEMS[state];
  const current = problem ? -1 : steps.findIndex((s) => !reachedAt(s.state));
  const amount = money(payout.quote.netPayout, payout.quote.outputCurrency);

  return (
    <section className="slip tracker" aria-labelledby="tracker-title">
      <div className="slip-part">
        <p className="label" id="tracker-title">{state === 'COMPLETED' ? 'Delivered' : problem ? 'Stopped' : waitingForSend ? 'Action needed' : 'On its way'}</p>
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
        {state === 'ALLOWANCE_ACTIVE' && payout.deposit && (
          <div className="send-box">
            <p className="hint"><b>Agent request:</b> Send <b>{usdc(payout.deposit.amount)}</b> to this provider deposit address.</p>
            <dl className="send-details">
              <div><dt>From</dt><dd>{sandbox ? 'Your test wallet' : 'Your Stellar wallet'}</dd></div>
              <div>
                <dt>To</dt>
                <dd className="mono">
                  {payout.deposit.address}{' '}
                  <button className="link" onClick={async () => { await navigator.clipboard.writeText(payout.deposit!.address); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </dd>
              </div>
              <div><dt>Amount</dt><dd>{usdc(payout.deposit.amount)}</dd></div>
              <div><dt>Network</dt><dd>Stellar {sandbox ? '(sandbox)' : 'Testnet'}</dd></div>
              {payout.deposit.memo && <div><dt>Memo</dt><dd className="mono">{payout.deposit.memo}</dd></div>}
            </dl>
            {sandbox ? (
              <>
                <button className="primary" disabled={sending} onClick={sendNow}>{sending ? 'Sending…' : `I sent it (simulate)`}</button>
                <p className="hint">Sandbox: this button simulates the wallet transfer to the address above.</p>
              </>
            ) : (
              <p className="hint">Send USDC on Stellar Testnet to the address above from your wallet, then the agent/provider status will update.</p>
            )}
            {sendError && <p className="hint error" role="alert">{sendError}</p>}
          </div>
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
