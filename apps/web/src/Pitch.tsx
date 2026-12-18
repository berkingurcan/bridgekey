import { useCallback, useEffect, useState } from 'react';

const slides = [
  {
    kicker: 'BridgeKey',
    title: 'Cash out USDC. Get local money.',
    body: 'An AI-assisted cash-out prototype for Stellar USDC. The demo uses test funds.',
    visual: <img className="shot" src="/screens/cash-out.png" alt="Cash out screen showing a quote" />,
  },
  {
    kicker: 'The problem',
    title: 'Off-ramps are messy.',
    body: 'Different countries, methods, networks, KYC rules, and real net payout.',
    visual: (
      <div className="pill-grid">
        <span className="pill">Wrong network</span>
        <span className="pill">Not eligible</span>
        <span className="pill">Hidden spread</span>
        <span className="pill">Manual steps</span>
      </div>
    ),
  },
  {
    kicker: 'How it works',
    title: 'Pick. Approve. Paid.',
    body: 'Say “Cash out 100 USDC to Pix” to the AI assistant. The demo uses test funds.',
    visual: (
      <ol className="flow" role="list">
        <li className="flow-step">
          <span className="flow-step-number" aria-hidden="true">1</span>
          <div><strong>Pick · AI assistant</strong><p>Finds eligible providers and recommends the quote with the best net payout.</p></div>
        </li>
        <li className="flow-step">
          <span className="flow-step-number" aria-hidden="true">2</span>
          <div><strong>Approve · You</strong><p>Review and approve the amount, recipient, and payment terms.</p></div>
        </li>
        <li className="flow-step">
          <span className="flow-step-number" aria-hidden="true">3</span>
          <div><strong>Paid · Payout provider</strong><p>The provider handles delivery. The AI assistant checks and reports its status.</p></div>
        </li>
      </ol>
    ),
  },
  {
    kicker: 'Dev agent flow',
    title: 'See the agent work.',
    body: 'This example shows the tool sequence. Open Agent activity in the app to see events from the running API and MCP tools.',
    visual: (
      <div className="pitch-flow">
        <ol className="flow-log">
          <li className="flow-log-item ok">
            <div className="flow-log-top"><span className="flow-log-label">find_providers</span><span>filtered</span></div>
            <div className="flow-log-detail">Stellar USDC → BRL by Pix</div>
          </li>
          <li className="flow-log-item ok">
            <div className="flow-log-top"><span className="flow-log-label">get_quotes</span><span>ranked</span></div>
            <div className="flow-log-detail">quotes compared by net payout</div>
          </li>
          <li className="flow-log-item">
            <div className="flow-log-top"><span className="flow-log-label">request_approval</span><time>pending</time></div>
            <div className="flow-log-detail">provider · max amount · minimum net · expiry</div>
          </li>
          <li className="flow-log-item ok">
            <div className="flow-log-top"><span className="flow-log-label">allowance_active</span><time>ok</time></div>
            <div className="flow-log-detail">ML-DSA-65 allowance verified. Waiting for the wallet transfer.</div>
          </li>
          <li className="flow-log-item ok">
            <div className="flow-log-top"><span className="flow-log-label">check_status</span><time>COMPLETED</time></div>
            <div className="flow-log-detail">tracked all the way to the payout</div>
          </li>
        </ol>
      </div>
    ),
  },
  {
    kicker: 'Trust',
    title: 'You set the limits.',
    body: 'The agent proposes. The wallet only pays what you approved.',
    visual: <img className="shot" src="/screens/approve.png" alt="Approval screen showing limits" />,
  },
  {
    kicker: 'Result',
    title: 'Follow the payout to Paid.',
    body: 'The sandbox tracker shows the simulated transfer and the provider’s status updates.',
    visual: <img className="shot" src="/screens/paid.png" alt="Tracker showing a completed simulated payout" />,
  },
  {
    kicker: 'Technical details',
    title: 'Built on Stellar + policy wallet',
    body: 'The browser demo uses a sandbox wallet. The Soroban allowance verifier is deployed separately on Stellar Testnet.',
    visual: (
      <ul className="tech-list">
        <li><b>Agent tools</b> call BridgeKey to check eligibility, compare quotes, prepare approvals, and check status.</li>
        <li><b>Quote engine</b> calculates fees and net payout with deterministic code.</li>
        <li><b>Approval</b> uses an ML-DSA-65 signature on the terms shown to the user.</li>
        <li><b>Testnet contract</b> verifies the signature and checks payment limits before granting a policy.</li>
      </ul>
    ),
  },
  {
    kicker: 'Build Your Bridge',
    title: 'BridgeKey',
    body: 'Payments & Remittances track. Try an end-to-end payout with test funds.',
    visual: <a className="primary pitch-cta" href="/">Try the sandbox</a>,
  },
];

export function Pitch() {
  const [i, setI] = useState(0);
  const total = slides.length;
  const move = useCallback((offset: number) => setI((current) => (current + offset + total) % total), [total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight' || (e.key === ' ' && e.target === document.body)) { e.preventDefault(); move(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move]);

  const s = slides[i]!;
  return (
    <div className="pitch">
      <header className="top pitch-top">
        <a className="wordmark brand" href="/"><span className="brand-mark" aria-hidden="true" />BridgeKey</a>
        <div className="pitch-top-right">
          <span className="pitch-count">{i + 1} / {total}</span>
          <a className="chip" href="/">Open app</a>
        </div>
      </header>

      <main className="pitch-stage" aria-live="polite">
        <section className={i === 0 ? 'slide pitch-cover' : 'slide'} key={i}>
          <div className="pitch-copy">
            <p className="pitch-kicker">{s.kicker}</p>
            <h1 className="pitch-title">{s.title}</h1>
            <p className="pitch-body">{s.body}</p>
          </div>
          <div className="pitch-visual">{s.visual}</div>
        </section>
      </main>

      <footer className="pitch-nav">
        <button className="chip pitch-nav-btn" onClick={() => move(-1)} aria-label="Previous slide">←</button>
        <div className="pitch-dots" role="group" aria-label="Slide position">
          {slides.map((_, n) => (
            <button key={n} className={`dot-btn ${n === i ? 'is-on' : ''}`} aria-label={`Slide ${n + 1}`} aria-current={n === i ? 'step' : undefined} onClick={() => setI(n)} />
          ))}
        </div>
        <button className="chip pitch-nav-btn" onClick={() => move(1)} aria-label="Next slide">→</button>
      </footer>
      <p className="pitch-hint">Use ← → keys</p>
    </div>
  );
}
