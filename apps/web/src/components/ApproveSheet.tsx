import { currencyDecimals, formatAmount, USDC_DECIMALS } from '@bridgekey/core';
import type { Allowance } from '@bridgekey/pq/lite';
import type { CashoutResponse, QuoteOption } from '../api.ts';
import { money, time, usdc } from '../format.ts';
import { Sheet } from './Sheet.tsx';

export type ApproveState =
  | { step: 'preparing'; option: QuoteOption }
  | { step: 'ready' | 'signing'; option: QuoteOption; response: CashoutResponse; allowance: Allowance; message: Uint8Array }
  | { step: 'rate-moved'; option: QuoteOption; previous: QuoteOption }
  | { step: 'error'; option: QuoteOption; message: string };

interface Props {
  state: ApproveState | null;
  payeeLabel: string;
  onApprove: () => void;
  onAcceptNewRate: (option: QuoteOption) => void;
  onClose: () => void;
}

export function ApproveSheet({ state, payeeLabel, onApprove, onAcceptNewRate, onClose }: Props) {
  return (
    <Sheet open={state !== null} onClose={() => state?.step !== 'signing' && onClose()} labelledBy="approve-title">
      {state && <Body state={state} payeeLabel={payeeLabel} onApprove={onApprove} onAcceptNewRate={onAcceptNewRate} onClose={onClose} />}
    </Sheet>
  );
}

function Body({ state, payeeLabel, onApprove, onAcceptNewRate, onClose }: Props & { state: ApproveState }) {
  const quote = state.option.quote;

  if (state.step === 'rate-moved') {
    const was = money(state.previous.quote.netPayout, quote.outputCurrency);
    const now = money(quote.netPayout, quote.outputCurrency);
    return (
      <>
        <h2 id="approve-title">The rate changed</h2>
        <p className="lead">You would now get <strong>{now}</strong> instead of {was}. Nothing has been sent.</p>
        <button className="primary" onClick={() => onAcceptNewRate(state.option)}>Cash out {now}</button>
        <button className="quiet" onClick={onClose}>Cancel</button>
      </>
    );
  }

  if (state.step === 'error') {
    return (
      <>
        <h2 id="approve-title">This cash-out did not start</h2>
        <p className="lead">{state.message}</p>
        <p className="hint">Nothing was signed and nothing was sent.</p>
        <button className="primary" onClick={onClose}>Back</button>
      </>
    );
  }

  const ready = state.step === 'ready' || state.step === 'signing';
  const allowance = ready ? state.allowance : undefined;
  const currency = quote.outputCurrency;
  const send = allowance ? formatAmount(allowance.maxAmount, USDC_DECIMALS) : quote.inputAmount;
  const atLeast = allowance ? money(formatAmount(allowance.minNetPayout, currencyDecimals(currency)), currency) : undefined;
  const expected = ready ? state.response.approval.summary.receive : quote.netPayout;
  const ends = allowance ? time(new Date(Number(allowance.expiresAt) * 1000).toISOString()) : undefined;

  return (
    <>
      <h2 id="approve-title">Approve this cash-out</h2>
      <dl className="terms" aria-busy={!ready}>
        <div>
          <dt>You send</dt>
          <dd className="big">{usdc(send)}</dd>
        </div>
        <div>
          <dt>You get at least</dt>
          <dd className="big">{atLeast ?? <span className="placeholder">{money(expected, currency)}</span>}</dd>
          <dd className="sub">Expected {money(expected, currency)}</dd>
        </div>
        <div>
          <dt>Paid by</dt>
          <dd>{state.option.providerName}</dd>
        </div>
        <div>
          <dt>To</dt>
          <dd>{payeeLabel}</dd>
        </div>
        <div>
          <dt>Approval</dt>
          <dd>{ends ? `Works once, ends at ${ends}` : <span className="placeholder">Works once</span>}</dd>
        </div>
      </dl>

      <p className="pq-note">
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
          <path d="M10 1.5 3 4.2v5.3c0 4.3 3 7.7 7 9 4-1.3 7-4.7 7-9V4.2L10 1.5Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="m6.8 10 2.2 2.2 4.2-4.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Signed on this device with a quantum-safe key. Your wallet pays only these terms.
      </p>
      {quote.sandbox && <p className="hint">Test money: after you approve, you’ll send the test USDC from your wallet to the provider.</p>}

      <button className="primary" disabled={state.step !== 'ready'} onClick={onApprove}>
        {state.step === 'preparing' ? 'Getting your order ready…' : state.step === 'signing' ? 'Approving…' : 'Approve'}
      </button>
      <button className="quiet" disabled={state.step === 'signing'} onClick={onClose}>Cancel</button>
    </>
  );
}
