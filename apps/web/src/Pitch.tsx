import { useEffect, useState } from 'react';

const slides = [
  {
    kicker: 'BridgeKey',
    title: 'Cash out USDC. Get local money.',
    body: 'One screen. Best provider you can actually use.',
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
    body: 'Quotes load as you type. One approval. Track to delivery.',
    visual: (
      <div className="flow">
        <div className="flow-step"><b>1</b><span>Find eligible providers</span></div>
        <div className="flow-step"><b>2</b><span>Rank by net payout</span></div>
        <div className="flow-step"><b>3</b><span>Approve once</span></div>
        <div className="flow-step"><b>4</b><span>Track payout</span></div>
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
    title: 'Money arrives. You can see it.',
    body: 'Every step is visible. Problems are visible too.',
    visual: <img className="shot" src="/screens/paid.png" alt="Tracker showing paid status" />,
  },
  {
    kicker: 'Technical details',
    title: 'Built on Stellar + policy wallet',
    body: 'The agent runs the flow. Code + wallet enforce the rules.',
    visual: (
      <ul className="tech-list">
        <li><b>Agent (MCP):</b> runs in an MCP host (Claude/Codex) via BridgeKey tools: find_providers → get_quotes → request_approval → check_status.</li>
        <li><b>Where it acts:</b> calls the BridgeKey API; the API picks eligible providers, computes net payout, creates the order, and tracks status.</li>
        <li><b>Core (deterministic):</b> eligibility + quote math (fees/spread/net) in code, not the model.</li>
        <li><b>On-chain guard:</b> Soroban policy wallet pays only the approved recipient/amount/expiry (limits enforced on-chain).</li>
        <li><b>Approval:</b> ML-DSA-65 (post-quantum) allowance signed on device.</li>
        <li><b>Rails:</b> Stellar Testnet USDC + pluggable providers (Gaian / SEP-24-38 / sandbox).</li>
      </ul>
    ),
  },
  {
    kicker: 'Build Your Bridge',
    title: 'BridgeKey',
    body: 'Stellar Testnet MVP · not audited · not financial advice.',
    visual: <a className="primary pitch-cta" href="/">Open the app</a>,
  },
];

export function Pitch() {
  const [i, setI] = useState(0);
  const total = slides.length;
  const go = (n: number) => setI((n + total) % total);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(i + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [i]);

  const s = slides[i]!;
  return (
    <div className="pitch">
      <header className="top pitch-top">
        <a className="wordmark pitch-home" href="/">BridgeKey</a>
        <div className="pitch-top-right">
          <span className="pitch-count">{i + 1} / {total}</span>
          <a className="chip pitch-open" href="/">Open app</a>
        </div>
      </header>

      <main className="pitch-stage" aria-live="polite">
        <section className="slide" key={i}>
          <div className="pitch-copy">
            <p className="pitch-kicker">{s.kicker}</p>
            <h1 className="pitch-title">{s.title}</h1>
            <p className="pitch-body">{s.body}</p>
          </div>
          <div className="pitch-visual">{s.visual}</div>
        </section>
      </main>

      <footer className="pitch-nav">
        <button className="chip pitch-nav-btn" onClick={() => go(i - 1)} aria-label="Previous slide">←</button>
        <div className="pitch-dots" aria-label="Slide position">
          {slides.map((_, n) => (
            <button key={n} className={`dot-btn ${n === i ? 'is-on' : ''}`} aria-label={`Slide ${n + 1}`} aria-current={n === i} onClick={() => setI(n)} />
          ))}
        </div>
        <button className="chip pitch-nav-btn" onClick={() => go(i + 1)} aria-label="Next slide">→</button>
      </footer>
      <p className="pitch-hint">Use ← → keys</p>
    </div>
  );
}
