import { useEffect, useMemo, useState } from 'react';
import { parseAmount, USDC_DECIMALS } from '@bridgekey/core';
import { allowanceFromJson, allowanceMessageLite, bytesToHex, hexToBytes, sameBytes } from '@bridgekey/pq/lite';
import { ApiError, approve, cashout, getConfig, getEvents, getQuotes, getWalletBalance, type Config, type Payout, type QuoteOption, type QuotesResponse, type WalletBalance } from './api.ts';
import { ApproveSheet, type ApproveState } from './components/ApproveSheet.tsx';
import { ProfileSheet } from './components/ProfileSheet.tsx';
import { Tracker } from './components/Tracker.tsx';
import { cleanAmount, mask, money, spreadWords, usdc, validAmount } from './format.ts';
import { ensureKey, signMessage } from './keys.ts';
import {
  countryName,
  destinationFor,
  isKeyRegistered,
  loadAmount,
  loadPayee,
  loadProfile,
  markKeyRegistered,
  methodFor,
  sandboxWallet,
  saveAmount,
  savePayee,
  saveProfile,
  toQuoteRequest,
  type Profile,
} from './profile.ts';

type Phase = { kind: 'edit' } | { kind: 'track'; payout: Payout; providerName: string; payeeLabel: string };
type FlowEvent = { at: string; label: string; detail?: string; tone?: 'ok' | 'warn' | 'err' };

export function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const [profileOpen, setProfileOpen] = useState(false);
  const [amount, setAmount] = useState(loadAmount);
  const [quotes, setQuotes] = useState<QuotesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [chosenProvider, setChosenProvider] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [payee, setPayee] = useState(() => loadPayee(profile));
  const [editingPayee, setEditingPayee] = useState(() => !loadPayee(profile));
  const [approval, setApproval] = useState<ApproveState | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'edit' });
  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [flow, setFlow] = useState<FlowEvent[]>([{ at: new Date().toISOString(), label: 'Agent ready', detail: 'Waiting for user input' }]);
  const log = (label: string, detail?: string, tone?: FlowEvent['tone']) =>
    setFlow((f) => [...f.slice(-40), { at: new Date().toISOString(), label, ...(detail ? { detail } : {}), ...(tone ? { tone } : {}) }]);

  const destination = destinationFor(profile.country);
  const method = methodFor(profile);
  const wallet = useMemo(sandboxWallet, []);

  const refreshBalance = () => {
    if (!config?.sandbox) return;
    void getWalletBalance(wallet).then(setBalance).catch(() => undefined);
  };

  // What the app needs from the server, and the quantum-safe key made in the background.
  useEffect(() => {
    getConfig().then(setConfig, (e: Error) => setConfigError(e.message));
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1200));
    idle(() => void ensureKey().catch(() => undefined));
  }, []);

  useEffect(() => {
    if (config?.sandbox) refreshBalance();
  }, [config?.sandbox, wallet]);

  // Real agent/API events (from MCP agent or API). Poll so the panel shows real operations.
  useEffect(() => {
    let after = 0;
    let dead = false;
    const pull = async () => {
      try {
        const res = await getEvents(after);
        if (dead) return;
        after = res.next;
        if (res.events.length) setFlow((f) => [...f, ...res.events.map((e) => ({ at: e.at, label: `${e.source}:${e.label}`, detail: e.detail, tone: e.tone }))].slice(-80));
      } catch { /* ignore */ }
    };
    void pull();
    const t = setInterval(pull, 1500);
    return () => { dead = true; clearInterval(t); };
  }, []);

  // Quotes load as you type: 300 ms after the last keystroke, cancelling the previous request.
  const request = useMemo(() => (validAmount(amount) ? toQuoteRequest(profile, amount) : null), [profile, amount]);
  useEffect(() => {
    if (!request) {
      setQuotes(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    log('get_quotes', `${amount} USDC → ${request.destination.country} (${request.destination.method})`);
    const timer = window.setTimeout(() => {
      getQuotes(request, controller.signal)
        .then((result) => {
          setQuotes(result);
          setQuoteError(null);
          const best = result.live[0];
          log('quotes_ready', best ? `${result.live.length} live, best ${best.providerName} ${best.quote.netPayout} ${best.quote.outputCurrency}` : 'no live quotes', best ? 'ok' : 'warn');
        })
        .catch((error: Error) => {
          if (error.name !== 'AbortError') { setQuoteError(error.message); log('quotes_error', error.message, 'err'); }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  const live = quotes?.live ?? [];
  const selected = live.find((o) => o.quote.providerId === chosenProvider) ?? live[0];
  const others = live.filter((o) => o !== selected);
  const moreCount = others.length + (quotes?.indicative.length ?? 0);
  const fresh = selected !== undefined && selected.quote.inputAmount === amount && !loading;
  const payeeValue = payee.trim();
  const payeeLabel = `${method.fieldLabel} ${mask(payeeValue)}`;
  const canCashOut = fresh && payeeValue.length >= 4 && config !== null && config.walletMode !== 'none';

  function changeProfile(next: Profile) {
    setProfile(next);
    saveProfile(next);
    setProfileOpen(false);
    const saved = loadPayee(next);
    setPayee(saved);
    setEditingPayee(!saved);
    setChosenProvider(null);
  }

  async function startCashout(option: QuoteOption) {
    savePayee(profile, payeeValue);
    saveAmount(amount);
    setEditingPayee(false);
    log('request_approval', `${option.providerName}, ${option.quote.inputAmount} USDC, ref ${option.ref.slice(0, 8)}`);
    setApproval({ step: 'preparing', option });
    try {
      const response = await cashout({
        quoteRef: option.ref,
        wallet,
        beneficiary: { [method.field]: payeeValue },
        idempotencyKey: crypto.randomUUID(),
      });
      // What you see is what you sign: rebuild the message from the terms shown and compare.
      const allowance = allowanceFromJson(response.approval.allowance);
      const message = allowanceMessageLite(allowance);
      const intact =
        sameBytes(message, hexToBytes(response.approval.messageHex)) &&
        allowance.wallet === wallet &&
        allowance.maxAmount === parseAmount(option.quote.inputAmount, USDC_DECIMALS) &&
        allowance.payoutCurrency === option.quote.outputCurrency;
      if (!intact) {
        log('approval_blocked', 'terms mismatch', 'err');
        setApproval({ step: 'error', option, message: 'The terms from the server do not match this cash-out, so this device will not sign them.' });
        return;
      }
      setApproval({ step: 'ready', option, response, allowance, message });
      log('awaiting_user_approval', `payout ${response.payout.id.slice(0, 8)} · ${option.providerName} · receive ${option.quote.netPayout} ${option.quote.outputCurrency}`, 'ok');
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && typeof error.body.quoteRef === 'string') {
        const moved: QuoteOption = { ref: error.body.quoteRef, providerName: option.providerName, quote: error.body.quote as QuoteOption['quote'] };
        log('rate_moved', `new net ${moved.quote.netPayout}`, 'warn');
        setApproval({ step: 'rate-moved', option: moved, previous: option });
        return;
      }
      const msg = error instanceof Error ? error.message : String(error);
      log('cashout_error', msg, 'err');
      setApproval({ step: 'error', option, message: msg });
    }
  }

  async function confirm() {
    if (!approval || approval.step !== 'ready') return;
    const ready = approval;
    log('user_approved', 'signing ML-DSA-65 allowance');
    setApproval({ ...ready, step: 'signing' });
    try {
      const { signature, publicKey } = await signMessage(ready.message);
      const send = (withKey: boolean) =>
        approve(ready.response.payout.id, { signature: bytesToHex(signature), ...(withKey ? { publicKey: bytesToHex(publicKey) } : {}) });
      let payout: Payout;
      try {
        payout = await send(!isKeyRegistered(wallet));
      } catch (error) {
        if (!(error instanceof ApiError && error.code === 'KeyNotSet')) throw error;
        payout = await send(true);
      }
      markKeyRegistered(wallet);
      setApproval(null);
      setPhase({ kind: 'track', payout, providerName: ready.option.providerName, payeeLabel });
      log('allowance_active', payout.status.state, 'ok');
      refreshBalance();
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log('approve_error', msg, 'err');
      setApproval({ step: 'error', option: ready.option, message: msg });
    }
  }

  const ctaLabel = selected
    ? payeeValue.length < 4
      ? `Add your ${method.fieldLabel} to cash out`
      : `Cash out ${money(selected.quote.netPayout, destination.currency)}`
    : loading
      ? 'Finding the best rate…'
      : quotes && validAmount(amount)
        ? 'No provider can pay you here yet'
        : 'Enter an amount';

  return (
    <div className="app-layout">
      <div className="app">
      <header className="top">
        <span className="wordmark">BridgeKey</span>
        <button className="chip" onClick={() => setProfileOpen(true)} aria-label={`Money goes to ${countryName(profile.country)} by ${method.label}. Change`}>
          <span aria-hidden>{destination.flag}</span>
          <span>{countryName(profile.country)}</span>
          <span className="chip-method">{method.label}</span>
        </button>
      </header>

      {config?.sandbox && (
        <div className="wallet-card" aria-label="Your test wallet">
          <div className="wallet-row">
            <span className="label">Your test USDC balance</span>
            <strong className="wallet-balance">{balance ? usdc(balance.balance) : '…'}</strong>
          </div>
          <p className="hint">Sandbox mode: test USDC is in your wallet already. Approving sends it to the provider.</p>
        </div>
      )}
      {configError && <p className="banner" role="alert">{configError}</p>}

      <main>
        {phase.kind === 'track' ? (
          <Tracker
            initial={phase.payout}
            providerName={phase.providerName}
            payeeLabel={phase.payeeLabel}
            sandbox={config?.sandbox ?? false}
            onSent={() => { log('crypto_sent', 'test USDC moved to provider', 'ok'); refreshBalance(); }}
            onStatus={(s, d) => log('status', d ? `${s}: ${d}` : s, s === 'COMPLETED' ? 'ok' : s.includes('FAILED') || s.includes('REFUSED') ? 'err' : undefined)}
            onDone={() => {
              setPhase({ kind: 'edit' });
              refreshBalance();
              log('done', 'ready for next cash-out');
            }}
          />
        ) : (
          <>
            <section className="slip" aria-label="Cash out">
              <div className="slip-part">
                <label className="label" htmlFor="amount">You send</label>
                <div className="amount-input">
                  <input
                    id="amount"
                    inputMode="decimal"
                    autoComplete="off"
                    value={amount}
                    onChange={(e) => setAmount(cleanAmount(e.target.value))}
                    aria-describedby="get-amount"
                  />
                  <span className="unit">USDC</span>
                </div>
              </div>

              <div className="slip-part">
                <p className="label">They get</p>
                <p id="get-amount" className={`amount ${loading ? 'is-loading' : ''}`} aria-live="polite">
                  {selected ? money(selected.quote.netPayout, destination.currency) : '—'}
                </p>
                {selected && (
                  <dl className="facts">
                    <div>
                      <dt>Paid by</dt>
                      <dd>{selected.providerName}</dd>
                    </div>
                    <div>
                      <dt>Arrives</dt>
                      <dd>{selected.quote.estimatedArrival}</dd>
                    </div>
                    <div>
                      <dt>Fee</dt>
                      <dd>{money(selected.quote.totalFees, destination.currency)}</dd>
                    </div>
                    {spreadWords(selected.quote.spreadBps) && (
                      <div>
                        <dt>Rate</dt>
                        <dd>{spreadWords(selected.quote.spreadBps)}</dd>
                      </div>
                    )}
                  </dl>
                )}
                {!selected && !loading && quotes && (
                  <p className="hint">No provider can pay {countryName(profile.country)} by {method.label} for you yet. Try another way to receive it.</p>
                )}
                {quoteError && <p className="hint error" role="alert">{quoteError}</p>}

                {quotes && moreCount + quotes.ineligible.length > 0 && (
                  <button className="disclose" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
                    {showMore ? 'Hide other options' : moreCount > 0 ? `See ${moreCount} more option${moreCount > 1 ? 's' : ''}` : 'Why not other providers?'}
                  </button>
                )}
                {showMore && quotes && (
                  <Options
                    selected={selected}
                    others={others}
                    quotes={quotes}
                    onChoose={(o) => setChosenProvider(o.quote.providerId)}
                  />
                )}
              </div>

              <div className="slip-part">
                {editingPayee ? (
                  <label className="field">
                    <span>{method.fieldLabel}</span>
                    <input
                      value={payee}
                      inputMode={method.inputMode}
                      placeholder={method.placeholder}
                      autoComplete="off"
                      onChange={(e) => setPayee(e.target.value)}
                    />
                  </label>
                ) : (
                  <div className="payee">
                    <span className="label">To</span>
                    <span>{payeeLabel}</span>
                    <button className="link" onClick={() => setEditingPayee(true)}>Change</button>
                  </div>
                )}
              </div>
            </section>

            <button className="primary cta" disabled={!canCashOut} onClick={() => selected && startCashout(selected)}>
              {ctaLabel}
            </button>
            <p className="footnote">
              {config?.sandbox
                ? 'Sandbox: you approve, then your test USDC moves from your wallet to the provider. BridgeKey never holds it.'
                : 'Your USDC goes from your wallet straight to the provider. BridgeKey never holds it.'}
            </p>
          </>
        )}
      </main>

      <ProfileSheet open={profileOpen} profile={profile} onSave={changeProfile} onClose={() => setProfileOpen(false)} />
      <ApproveSheet
        state={approval}
        payeeLabel={payeeLabel}
        onApprove={confirm}
        onAcceptNewRate={startCashout}
        onClose={() => setApproval(null)}
      />
      <p className="footnote"><a className="prototype-guide-link" href="/">Back to the cash-out guide</a></p>
      </div>
      <aside className="agent-panel" aria-label="Agent flow">
        <div className="agent-panel-head">
          <span className="wordmark" style={{ fontSize: 16 }}>Agent flow</span>
          <span className="chip" style={{ fontSize: 12 }}>dev</span>
        </div>
        <p className="hint" style={{ marginTop: 0 }}>What the agent is doing (live).</p>
        <ol className="flow-log">
          {[...flow].reverse().map((e, i) => (
            <li key={i} className={`flow-log-item ${e.tone ?? ''}`}>
              <div className="flow-log-top"><span className="flow-log-label">{e.label}</span><time>{new Date(e.at).toLocaleTimeString()}</time></div>
              {e.detail && <div className="flow-log-detail">{e.detail}</div>}
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

function Options({ selected, others, quotes, onChoose }: { selected?: QuoteOption; others: QuoteOption[]; quotes: QuotesResponse; onChoose: (o: QuoteOption) => void }) {
  const currency = (selected ?? others[0] ?? quotes.indicative[0])?.quote.outputCurrency ?? 'USD';
  return (
    <div className="options">
      {(selected || others.length > 0) && (
        <ul>
          {[...(selected ? [selected] : []), ...others].map((o) => (
            <li key={o.ref}>
              <label className="option">
                <input type="radio" name="provider" checked={o === selected} onChange={() => onChoose(o)} />
                <span className="option-name">{o.providerName}</span>
                <span className="option-amount">{money(o.quote.netPayout, currency)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {quotes.indicative.length > 0 && (
        <>
          <p className="options-title">Estimates only. These providers cannot be used from here yet.</p>
          <ul>
            {quotes.indicative.map((o) => (
              <li key={o.ref} className="option is-estimate">
                <span className="option-name">{o.providerName}</span>
                <span className="option-amount">about {money(o.quote.netPayout, currency)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {quotes.ineligible.length > 0 && (
        <>
          <p className="options-title">Not available to you</p>
          <ul>
            {quotes.ineligible.map((r) => (
              <li key={r.providerId} className="option is-out">
                <span className="option-reason">{r.reasons[0]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
