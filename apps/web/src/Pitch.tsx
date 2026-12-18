import { useCallback, useEffect, useState } from 'react';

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
    kicker: 'Dev agent flow',
    title: 'See the agent work.',
    body: 'Every MCP tool call streams live into the app. No black box, just a visible trail from quote to payout.',
    visual: (
      <div className="pitch-flow">
        <ol className="flow-log">
          <li className="flow-log-item ok">
            <div className="flow-log-top"><span className="flow-log-label">find_providers</span><time>3 eligible</time></div>
            <div className="flow-log-detail">Stellar USDC → BRL by Pix</div>
          </li>
          <li className="flow-log-item ok">
            <div className="flow-log-top"><span className="flow-log-label">get_quotes</span><time>0.7s</time></div>
            <div className="flow-log-detail">ranked by net payout, not headline rate</div>
          </li>
          <li className="flow-log-item">
            <div className="flow-log-top"><span className="flow-log-label">request_approval</span><time>pending</time></div>
            <div className="flow-log-detail">provider · max amount · minimum net · expiry</div>
          </li>
          <li className="flow-log-item ok">
            <div className="flow-log-top"><span className="flow-log-label">allowance_active</span><time>ok</time></div>
            <div className="flow-log-detail">ML-DSA-65 allowance verified, payment released</div>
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
    title: 'Money arrives. You can see it.',
    body: 'Every step is visible. Problems are visible too.',
    visual: <img className="shot" src="/screens/paid.png" alt="Tracker showing paid status" />,
  },
  {
    kicker: 'Technical details',
    title: 'Built on Stellar + policy wallet',
    body: 'Agent tools, deterministic quotes, on-chain limits — on infrastructure that costs nothing to run.',
    visual: (
      <ul className="tech-list">
        <li><b>Agent (MCP):</b> runs in Claude/Codex via find_providers → get_quotes → request_approval → check_status; every call is streamed live to the app's dev panel.</li>
        <li><b>Where it acts:</b> a BridgeKey API on a Cloudflare Worker picks eligible providers, computes net payout, creates the order and tracks status.</li>
        <li><b>Core (deterministic):</b> eligibility + quote math (fees/spread/net) in code, not the model.</li>
        <li><b>On-chain guard:</b> Soroban policy wallet pays only the approved recipient/amount/expiry.</li>
        <li><b>Approval:</b> ML-DSA-65 (post-quantum) allowance signed on device.</li>
        <li><b>Rails:</b> Stellar Testnet USDC + pluggable providers (Gaian / SEP-24-38 / sandbox).</li>
        <li><b>Free to run:</b> Workers Free (app + API + Durable Object), public Testnet RPC/Horizon + Friendbot, and Reflector Pulse FX. The live demo runs in sandbox mode with test money so the full flow is clickable.</li>
      </ul>
    ),
  },
  {
    kicker: 'Build Your Bridge',
    title: 'BridgeKey',
    body: 'Free-to-run Stellar Testnet MVP · sandbox demo with test money · not audited · not financial advice.',
    visual: <a className="primary pitch-cta" href="/">Open the app</a>,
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
