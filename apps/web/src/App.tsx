import { useEffect, useMemo, useRef, useState } from 'react';
import { parseAmount, USDC_DECIMALS, type QuoteRequest } from '@bridgekey/core';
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
type QuoteResult = { request: QuoteRequest; data: QuotesResponse } | { request: QuoteRequest; error: string };

export function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const [profileOpen, setProfileOpen] = useState(false);
  const [amount, setAmount] = useState(loadAmount);
  const [quoteResult, setQuoteResult] = useState<QuoteResult | null>(null);
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [chosenProvider, setChosenProvider] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [payee, setPayee] = useState(() => loadPayee(profile));
  const [editingPayee, setEditingPayee] = useState(() => !loadPayee(profile));
  const [approval, setApproval] = useState<ApproveState | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'edit' });
  const workspace = useRef<HTMLElement>(null);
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

  useEffect(() => {
    if (phase.kind === 'track') workspace.current?.focus();
  }, [phase.kind]);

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
  const request = useMemo(() => (validAmount(amount) ? toQuoteRequest(profile, amount) : null), [profile, amount, quoteAttempt]);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    log('get_quotes', `${request.inputAmount} USDC → ${request.destination.country} (${request.destination.method})`);
    const timer = window.setTimeout(() => {
      getQuotes(request, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          setQuoteResult({ request, data: result });
          const best = result.live[0];
          log('quotes_ready', best ? `${result.live.length} live, best ${best.providerName} ${best.quote.netPayout} ${best.quote.outputCurrency}` : 'no live quotes', best ? 'ok' : 'warn');
        })
        .catch((error: Error) => {
          if (controller.signal.aborted) return;
          setQuoteResult({ request, error: error.message });
          log('quotes_error', error.message, 'err');
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  const currentQuote = quoteResult?.request === request ? quoteResult : null;
  const quotes = currentQuote && 'data' in currentQuote ? currentQuote.data : null;
  const quoteError = currentQuote && 'error' in currentQuote ? currentQuote.error : null;
  const loading = request !== null && currentQuote === null;
  const live = quotes?.live ?? [];
  const selected = live.find((o) => o.quote.providerId === chosenProvider) ?? live[0];
  const others = live.filter((o) => o !== selected);
  const moreCount = others.length + (quotes?.indicative.length ?? 0);
  const payeeValue = payee.trim();
  const payeeLabel = `${method.fieldLabel} ${mask(payeeValue)}`;
  const canCashOut = selected?.quote.inputAmount === amount && payeeValue.length >= 4 && config !== null && config.walletMode !== 'none';

  function changeProfile(next: Profile) {
    setProfile(next);
    saveProfile(next);
    setProfileOpen(false);
    const saved = loadPayee(next);
    setPayee(saved);
    setEditingPayee(!saved);
    setChosenProvider(null);
    setShowMore(false);
  }

  async function startCashout(option: QuoteOption) {
    savePayee(profile, payeeValue);
    saveAmount(amount);
    setEditingPayee(false);
    log('request_approval', `${option.providerName}, ${option.quote.inputAmount} USDC, ref ${option.ref.slice(0, 8)}`);
    const pending: ApproveState = { step: 'preparing', option };
    setApproval(pending);
    const showApproval = (next: ApproveState) => setApproval((current) => current === pending ? next : current);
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
        showApproval({ step: 'error', option, message: 'The terms from the server do not match this cash-out, so this device will not sign them.' });
        return;
      }
      showApproval({ step: 'ready', option, response, allowance, message });
      log('awaiting_user_approval', `payout ${response.payout.id.slice(0, 8)} · ${option.providerName} · receive ${option.quote.netPayout} ${option.quote.outputCurrency}`, 'ok');
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && typeof error.body.quoteRef === 'string') {
        const moved: QuoteOption = { ref: error.body.quoteRef, providerName: option.providerName, quote: error.body.quote as QuoteOption['quote'] };
        log('rate_moved', `new net ${moved.quote.netPayout}`, 'warn');
        showApproval({ step: 'rate-moved', option: moved, previous: option });
        return;
      }
      const msg = error instanceof Error ? error.message : String(error);
      log('cashout_error', msg, 'err');
      showApproval({ step: 'error', option, message: msg });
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

  const ctaLabel = loading ? 'Finding a quote…' : 'Review payout';
  const modeLabel = config?.sandbox ? 'Sandbox' : config?.walletMode === 'testnet' ? 'Testnet' : null;
  const spread = spreadWords(selected?.quote.spreadBps);
  const canRetryQuote = quoteError !== null || (!selected && (quotes?.failures.length ?? 0) > 0);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#cash-out">Skip to payout</a>
      <header className="site-header">
        <a className="wordmark brand" href="/"><span className="brand-mark" aria-hidden="true" />BridgeKey</a>
        <nav className="site-nav" aria-label="Main navigation">
          <a href="#cash-out" className="nav-cash-out">Cash out</a>
          <a href="/pitch">Pitch <span aria-hidden="true">↗</span></a>
          {modeLabel && <span className="mode-tag">{modeLabel}</span>}
        </nav>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <img className="hero-art" src="/coastal-dusk.webp" alt="" fetchPriority="high" />
        <div className="hero-copy">
          <h1 id="hero-title">Cash out.<span> Stay in control.</span></h1>
          <p>Compare Stellar USDC payouts and review the estimated amount, fees and destination before you approve.</p>
        </div>
      </section>

      <div className="workspace">
        <main id="cash-out" ref={workspace} tabIndex={-1}>
          {configError && <p className="banner" role="alert">{configError}</p>}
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
            <section className="slip cashout-panel" aria-labelledby="quote-title">
              <div className="panel-head">
                <h2 id="quote-title">Payout quote</h2>
                <button className="chip destination" onClick={() => setProfileOpen(true)} aria-label={`Money goes to ${countryName(profile.country)} by ${method.label}. Change`}>
                  <span aria-hidden="true">{destination.flag}</span>
                  <span>{countryName(profile.country)}</span>
                  <span className="chip-method">{method.label}</span>
                  <span className="chevron" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={(event) => {
                event.preventDefault();
                if (canCashOut && selected && !approval) void startCashout(selected);
              }}>
                <div className="exchange">
                  <div className="exchange-side">
                    <label className="label" htmlFor="amount">You send</label>
                    <div className="exchange-value">
                      <input
                        id="amount"
                        inputMode="decimal"
                        autoComplete="off"
                        value={amount}
                        onChange={(e) => setAmount(cleanAmount(e.target.value))}
                      />
                      <span className="unit">USDC</span>
                    </div>
                  </div>
                  <span className="exchange-arrow" aria-hidden="true">→</span>
                  <div className="exchange-side exchange-receive">
                    <p className="label">Recipient gets</p>
                    <div className="exchange-value">
                      <p className="amount" aria-live="polite" aria-busy={loading}>
                        {selected ? money(selected.quote.netPayout, selected.quote.outputCurrency) : '—'}
                      </p>
                      <span className="unit">{destination.currency}</span>
                    </div>
                  </div>
                </div>

                <div className="quote-details">
                  {selected && (
                    <dl className="facts">
                      <div><dt>Provider</dt><dd>{selected.providerName}</dd></div>
                      <div><dt>Estimated arrival</dt><dd>{selected.quote.estimatedArrival}</dd></div>
                      <div><dt>Fee</dt><dd>{money(selected.quote.totalFees, selected.quote.outputCurrency)}</dd></div>
                      {spread && <div><dt>Rate vs. market</dt><dd>{spread}</dd></div>}
                    </dl>
                  )}
                  {loading && <p className="hint" role="status">Checking payout options…</p>}
                  {quotes && !selected && (
                    <p className="hint" role="status">
                      {quotes.failures.length > 0 ? 'A provider couldn’t return a quote.' : `No payout quote is available for ${countryName(profile.country)} by ${method.label}.`}
                    </p>
                  )}
                  {!request && <p className="hint">Enter a USDC amount greater than zero to get a quote.</p>}
                  {quoteError && <p className="hint error" role="alert">{quoteError}</p>}
                  {canRetryQuote && <button type="button" className="disclose" onClick={() => setQuoteAttempt((attempt) => attempt + 1)}>Try again</button>}

                  {quotes && moreCount + quotes.ineligible.length > 0 && (
                    <button type="button" className="disclose" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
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

                <div className="beneficiary">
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
                      <button type="button" className="link" onClick={() => setEditingPayee(true)}>Change</button>
                    </div>
                  )}
                </div>
                <button className="primary cta" type="submit" disabled={!canCashOut}>
                  {ctaLabel} <span aria-hidden="true">→</span>
                </button>
                {selected && payeeValue.length < 4 && <p className="footnote">Add your {method.fieldLabel} to review this payout.</p>}
              </form>
            </section>
          )}
        </main>

        <aside className="sidebar" aria-label="Wallet and activity">
          {config?.sandbox && (
            <section className="wallet-card" aria-labelledby="wallet-title">
              <h2 id="wallet-title">Test wallet</h2>
              <p className="wallet-balance">{balance ? usdc(balance.balance) : '—'}</p>
              <p className="hint">This is a sandbox balance. Payouts here use test funds.</p>
            </section>
          )}
          {phase.kind === 'edit' && (
            <section className="process-card" aria-labelledby="process-title">
              <h2 id="process-title">What happens next</h2>
              <ol>
                <li>Check the amount and destination.</li>
                <li>Approve the exact payment terms.</li>
                <li>Track the payout to completion.</li>
              </ol>
            </section>
          )}
          <details className="agent-panel">
            <summary>Agent activity <span className="chevron" aria-hidden="true" /></summary>
            <ol className="flow-log">
              {[...flow].reverse().map((e, i) => (
                <li key={`${e.at}-${i}`} className={`flow-log-item ${e.tone ?? ''}`}>
                  <div className="flow-log-top"><span className="flow-log-label">{e.label}</span><time dateTime={e.at}>{new Date(e.at).toLocaleTimeString()}</time></div>
                  {e.detail && <div className="flow-log-detail">{e.detail}</div>}
                </li>
              ))}
            </ol>
          </details>
        </aside>
      </div>

      <ProfileSheet open={profileOpen} profile={profile} onSave={changeProfile} onClose={() => setProfileOpen(false)} />
      <ApproveSheet
        state={approval}
        payeeLabel={payeeLabel}
        onApprove={confirm}
        onAcceptNewRate={startCashout}
        onClose={() => setApproval(null)}
      />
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
