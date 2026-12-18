import { useState, type FormEvent } from 'react';
import { currencyDecimals, formatAmount, parseAmount, USDC_DECIMALS } from '@bridgekey/core';
import './guide.css';

const links = {
  wallet: 'https://lobstr.co/',
  coverage: 'https://lobstr.freshdesk.com/support/solutions/articles/151000001598-moneygram-partnership-what-countries-are-supported-for-cash-in-and-cash-out-',
  withdrawal: 'https://lobstr.freshdesk.com/support/solutions/articles/151000108277-how-to-complete-a-cash-out-transaction-via-moneygram-step-by-step-guide-',
  deposit: 'https://lobstr.freshdesk.com/support/solutions/articles/151000043494-how-can-i-deposit-usd-with-lobstr-',
  locations: 'https://www.moneygram.com/locations/ph/en',
  pickup: 'https://www.moneygram.com/blog/how-to-collect-a-moneygram-transfer-in-the-philippines',
};

const walletOptions = [
  { value: 'lobstr', label: 'In LOBSTR on Stellar' },
  { value: 'stellar', label: 'In another wallet on Stellar' },
  { value: 'other', label: 'On another network or unsure' },
] as const;

const phpDecimals = currencyDecimals('PHP');
const usdcScale = 10n ** BigInt(USDC_DECIMALS);

export function PhilippinesCashOutRoute() {
  return (
    <div className="guide-route">
      <h2>Your cash-out route</h2>
      <dl>
        <div><dt>From</dt><dd>USDC <span>Stellar mainnet · via LOBSTR</span></dd></div>
        <div><dt>To</dt><dd>Philippine pesos <span>Cash pickup · via MoneyGram</span></dd></div>
      </dl>
      <a href={links.coverage}>Check LOBSTR’s country coverage <span aria-hidden="true">↗</span></a>
    </div>
  );
}

export function CashOutGuide() {
  const [walletLocation, setWalletLocation] = useState<(typeof walletOptions)[number]['value']>();

  return (
    <div className="guide">
      <a className="guide-skip" href="#main">Skip to guide</a>
      <header className="guide-header">
        <a className="guide-brand" href="/">BridgeKey</a>
        <nav aria-label="Guide sections">
          <a href="#steps">How to cash out</a>
          <a href="#receipt">Receipt calculator</a>
        </nav>
      </header>

      <main id="main">
        <section className="guide-hero" aria-labelledby="guide-title">
          <div className="guide-intro">
            <p className="guide-kicker">Cash-out guide · Philippines</p>
            <h1 id="guide-title">Turn Stellar USDC into cash.</h1>
            <p>Use LOBSTR to withdraw USDC and pick up Philippine pesos at a participating MoneyGram location.</p>
            <a className="guide-button" href="#prepare">Check what you need <span aria-hidden="true">↓</span></a>
          </div>

          <PhilippinesCashOutRoute />
        </section>

        <div className="guide-instructions" id="prepare">
          <section className="guide-card guide-prep" aria-labelledby="prepare-title">
            <h2 id="prepare-title">Before you start</h2>
            <fieldset>
              <legend>Where is your USDC?</legend>
              {walletOptions.map(({ value, label }) => (
                <label className="guide-option" key={value}>
                  <input
                    type="radio"
                    name="wallet-location"
                    value={value}
                    checked={walletLocation === value}
                    onChange={() => setWalletLocation(value)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <div className="guide-wallet-advice" aria-live="polite">
              {walletLocation === 'lobstr' && <p>Select the Circle-issued <strong>USDC</strong> asset in LOBSTR to start the withdrawal.</p>}
              {walletLocation === 'stellar' && <p>Add the Circle USDC trustline in LOBSTR before receiving USDC. Follow <a href={links.deposit}>LOBSTR’s deposit guide</a> to confirm your receiving details and the Stellar network.</p>}
              {walletLocation === 'other' && <p>This route requires Circle USDC on Stellar. Check the network in your current wallet. If it shows another network, use that wallet’s official guidance before moving funds.</p>}
            </div>
            <p className="guide-id">Have a valid government-issued photo ID and use the name shown on it for the withdrawal.</p>
          </section>

          <section className="guide-card guide-steps" id="steps" aria-labelledby="steps-title">
            <h2 id="steps-title">How to cash out</h2>
            <ol>
              <li>
                <h3>Start in LOBSTR</h3>
                <p>Open Circle USDC, choose <strong>Withdraw USDC</strong>, then <strong>MoneyGram</strong>. Select the Philippines, your province and the amount.</p>
              </li>
              <li>
                <h3>Review and confirm</h3>
                <p>Check that the payout is in PHP and review the amount, fees and exchange rate shown by MoneyGram. Complete the identity steps there, save the reference number and return to LOBSTR to confirm the withdrawal.</p>
              </li>
              <li>
                <h3>Pick up your pesos</h3>
                <p>Once LOBSTR shows your cash is ready, use the location finder in the withdrawal flow. Bring your photo ID and reference number to a participating location and keep the receipt.</p>
              </li>
            </ol>
            <div className="guide-actions">
              <a className="guide-button" href={links.wallet}>Open LOBSTR <span aria-hidden="true">↗</span></a>
              <a href={links.locations}>Find pickup locations <span aria-hidden="true">↗</span></a>
            </div>
          </section>
        </div>

        <ReceiptCalculator />
      </main>

      <footer className="guide-footer">
        <nav aria-label="Official references">
          <a href={links.withdrawal}>LOBSTR withdrawal instructions</a>
          <a href={links.pickup}>MoneyGram pickup requirements</a>
        </nav>
        <a href="/sandbox">Sandbox prototype</a>
      </footer>
    </div>
  );
}

function ReceiptCalculator() {
  const [result, setResult] = useState<{ rate: string } | { error: string } | null>(null);

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);

    try {
      const usdc = parseAmount(String(data.get('usdc')), USDC_DECIMALS);
      const pesos = parseAmount(String(data.get('pesos')), phpDecimals);
      if (usdc <= 0n || pesos <= 0n) throw new RangeError('Expected positive amounts');

      const roundedRate = (pesos * usdcScale + usdc / 2n) / usdc;
      setResult({ rate: formatAmount(roundedRate, phpDecimals) });
    } catch {
      setResult({ error: 'Enter positive amounts using a decimal point, up to 7 decimal places for USDC and 2 for PHP.' });
    }
  }

  return (
    <section className="guide-card guide-receipt" id="receipt" aria-labelledby="receipt-title">
      <div>
        <h2 id="receipt-title">What did you actually get?</h2>
        <p>After pickup, use the amounts from your wallet and receipt to calculate how many pesos you got per USDC. Your entries stay in this tab.</p>
      </div>
      <form onSubmit={calculate} onChange={() => setResult(null)}>
        <div className="guide-amounts">
          <label>Total debited (USDC)<input name="usdc" type="text" inputMode="decimal" autoComplete="off" required /></label>
          <label>Cash received (PHP)<input name="pesos" type="text" inputMode="decimal" autoComplete="off" required /></label>
        </div>
        <button className="guide-button guide-button-outline" type="submit">Calculate effective rate</button>
        <div className="guide-result" aria-live="polite" aria-atomic="true">
          {result && ('rate' in result ? <p><strong>{result.rate} PHP</strong> per USDC</p> : <p className="guide-error">{result.error}</p>)}
        </div>
      </form>
    </section>
  );
}
