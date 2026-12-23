import Link from 'next/link';
import type { CSSProperties } from 'react';

import { HeroEnvelope } from '@/components/HeroEnvelope';
import { LiveRfqs } from '@/components/LiveRfqs';
import { Reveal } from '@/components/Reveal';
import { WaxSeal } from '@/components/Seal';
import { Ticker } from '@/components/Ticker';
import { Card } from '@/components/ui';
import { EXPLORER, OWNER, SOTTO_ESCROW, SOTTO_RFQ } from '@/lib/chain';
import { shortAddr } from '@/lib/format';

function Yes({ children = '✓' }: { children?: string }) {
  return <span className="verdict verdict-yes">{children}</span>;
}

function No({ note }: { note?: string }) {
  return (
    <span className="verdict verdict-no">
      <span aria-hidden="true">✗</span>
      {note ? <span className="verdict-note">{note}</span> : null}
    </span>
  );
}

function DoorIcon({ name }: { name: 'buyer' | 'seller' | 'observer' }) {
  if (name === 'buyer') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="3.5" y="4" width="17" height="16" rx="2" />
        <circle cx="12" cy="12" r="3.6" />
        <path d="M12 8.4V6.2M12 17.8v-2.2M8.4 12H6.2M17.8 12h-2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (name === 'seller') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="3" y="5.5" width="18" height="13" rx="1.6" />
        <path d="M3.6 6.6 12 13l8.4-6.4" strokeLinejoin="round" />
        <circle cx="12" cy="13" r="1.7" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M2.5 12s3.6-6.4 9.5-6.4S21.5 12 21.5 12s-3.6 6.4-9.5 6.4S2.5 12 2.5 12Z" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}

const DOORS = [
  {
    href: '/buyer',
    num: '01',
    icon: 'buyer' as const,
    title: 'Buyer',
    copy: 'Mint test USDC, shield it into cUSDCMock, then post a job with an encrypted budget and encrypted scoring weights. One KMS-attested bit proves you can pay without showing how much you hold.',
    cta: 'Post a funded RFQ',
  },
  {
    href: '/seller',
    num: '02',
    icon: 'seller' as const,
    title: 'Seller',
    copy: 'Browse funded RFQs and submit an encrypted price and delivery time. Your bid is sealed in your browser before it leaves the device. Only you can read it, unless you win.',
    cta: 'Seal a bid',
  },
  {
    href: '/observer',
    num: '03',
    icon: 'observer' as const,
    title: 'Observer',
    copy: 'See exactly what the public sees: ciphertext handles, a funding bit and, after the reveal, a winner. Open any RFQ and try to decrypt what you are not entitled to: the relayer answers NOT_ENTITLED.',
    cta: 'Open the ledger',
  },
];

export default function HomePage() {
  return (
    <div className="home">
      {/* ── hero ─────────────────────────────────────────────────────── */}
      <section className="hero hero-split">
        <div className="hero-copy">
          <div className="eyebrow rise" style={{ '--d': '0ms' } as CSSProperties}>
            Sealed-bid procurement · BNB Smart Chain testnet
          </div>
          <h1 className="hero-title">
            <span className="rise" style={{ '--d': '60ms' } as CSSProperties}>
              Name your price.
            </span>
            <span className="hero-title-em rise" style={{ '--d': '140ms' } as CSSProperties}>
              Not your <em>limit.</em>
            </span>
          </h1>
          <p className="lead rise" style={{ '--d': '230ms' } as CSSProperties}>
            Sotto is a confidential RFQ protocol for B2B deals. The buyer escrows an encrypted budget and encrypted
            scoring weights. Sellers submit encrypted bids. FHEVM ranks every bid on-chain and pays the winner from
            escrow. Losing bids never decrypt, and the operator cannot read a single number.
          </p>
          <div className="hero-ctas rise" style={{ '--d': '310ms' } as CSSProperties}>
            <Link className="btn btn-primary" href="/buyer">
              Post a sealed RFQ <span className="btn-arrow" aria-hidden="true">→</span>
            </Link>
            <Link className="btn" href="/seller">
              Bid on one
            </Link>
            <Link className="btn btn-ghost" href="/observer">
              Read the public ledger
            </Link>
          </div>
          <div className="hero-chain rise" style={{ '--d': '390ms' } as CSSProperties}>
            <a className="chain-link" href={`${EXPLORER}/address/${SOTTO_RFQ}`} target="_blank" rel="noreferrer">
              SottoRFQ <span className="mono">{shortAddr(SOTTO_RFQ)}</span> <span aria-hidden="true">↗</span>
            </a>
            <a className="chain-link" href={`${EXPLORER}/address/${SOTTO_ESCROW}`} target="_blank" rel="noreferrer">
              SottoEscrow <span className="mono">{shortAddr(SOTTO_ESCROW)}</span> <span aria-hidden="true">↗</span>
            </a>
            <span className="chain-note">
              Operator <span className="mono">{shortAddr(OWNER)}</span> has zero access to funds or numbers.
            </span>
          </div>
        </div>
        <div className="hero-art rise" style={{ '--d': '220ms' } as CSSProperties}>
          <HeroEnvelope />
        </div>
      </section>

      <Ticker />

      {/* ── Leak Lens ────────────────────────────────────────────────── */}
      <Reveal>
        <section className="band">
          <Card className="flat">
            <div className="row" style={{ justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <div className="kicker">Leak Lens</div>
                <div className="card-title">A public auction leaks 9 of 9 secret values. Sotto leaks 0 of 9.</div>
                <div className="card-sub">
                  The same three-bid auction on a plaintext baseline and on Sotto, reconstructed from public data
                  alone.
                </div>
              </div>
              <Link className="btn btn-primary" href="/leak">
                See the comparison <span className="btn-arrow" aria-hidden="true">→</span>
              </Link>
            </div>
          </Card>
        </section>
      </Reveal>

      {/* ── three doors ──────────────────────────────────────────────── */}
      <section className="band">
        <div className="section-head">
          <div>
            <div className="kicker">01 / Sides of the table</div>
            <h2>One protocol. Three seats.</h2>
          </div>
          <p className="section-note">
            No accounts, no database, no custodian. Every number on screen is read from SottoRFQ through a stateless,
            read-only RPC passthrough. There is no backend to trust.
          </p>
        </div>
        <div className="grid doors-grid">
          {DOORS.map((d) => (
            <Link className="door" href={d.href} key={d.href}>
              <div className="door-top">
                <span className="door-icon">
                  <DoorIcon name={d.icon} />
                </span>
                <span className="door-num">{d.num}</span>
              </div>
              <h3 className="door-title">{d.title}</h3>
              <p className="door-copy">{d.copy}</p>
              <span className="door-cta">
                {d.cta} <span className="btn-arrow" aria-hidden="true">→</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* ── live ─────────────────────────────────────────────────────── */}
      <section className="band live-section">
        <LiveRfqs />
      </section>

      {/* ── who learns what ──────────────────────────────────────────── */}
      <Reveal>
        <section className="band">
          <div className="section-head">
            <div>
              <div className="kicker">02 / The permission table</div>
              <h2>Who learns what</h2>
            </div>
            <p className="section-note">
              Enforced by the FHEVM ACL on every ciphertext handle. Not a policy. A permission check the relayer cannot
              skip.
            </p>
          </div>
          <Card className="matrix-card">
            <div className="matrix-scroll">
              <table className="matrix">
                <thead>
                  <tr>
                    <th>Value</th>
                    <th>Buyer</th>
                    <th>Winning seller</th>
                    <th>Losing seller</th>
                    <th>Operator</th>
                    <th>Public</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Budget (max you&apos;ll pay)</td>
                    <td>
                      <Yes>✓ private</Yes>
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No note="ciphertext only" />
                    </td>
                  </tr>
                  <tr>
                    <td>Scoring weights</td>
                    <td>
                      <Yes>✓ private</Yes>
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No note="ciphertext only" />
                    </td>
                  </tr>
                  <tr>
                    <td>Each seller&apos;s own bid</td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <Yes>✓ own</Yes>
                    </td>
                    <td>
                      <Yes>✓ own</Yes>
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No note="ciphertext only" />
                    </td>
                  </tr>
                  <tr>
                    <td>Losing bids</td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No note="sealed forever" />
                    </td>
                  </tr>
                  <tr>
                    <td>Winning amount</td>
                    <td>
                      <Yes>✓ after reveal</Yes>
                    </td>
                    <td>
                      <Yes>✓ after reveal</Yes>
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                    <td>
                      <No />
                    </td>
                  </tr>
                  <tr>
                    <td>Proof of funds (one bit)</td>
                    <td>
                      <Yes />
                    </td>
                    <td>
                      <Yes />
                    </td>
                    <td>
                      <Yes />
                    </td>
                    <td>
                      <Yes />
                    </td>
                    <td>
                      <Yes>✓ public</Yes>
                    </td>
                  </tr>
                  <tr>
                    <td>Winner</td>
                    <td>
                      <Yes />
                    </td>
                    <td>
                      <Yes />
                    </td>
                    <td>
                      <Yes />
                    </td>
                    <td>
                      <Yes />
                    </td>
                    <td>
                      <Yes>✓ public after reveal</Yes>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="matrix-foot">
              <span className="matrix-foot-code">escrow.sol</span>
              The escrow contract is allowed on the budget ciphertext (it holds it) and, at reveal, on the winning
              amount (it pays it out). It never decrypts anything. The platform owner can only call permissionless
              functions, like anyone else.
            </div>
          </Card>
        </section>
      </Reveal>

      {/* ── how it runs ──────────────────────────────────────────────── */}
      <Reveal>
        <section className="band">
          <div className="section-head">
            <div>
              <div className="kicker">03 / The mechanics</div>
              <h2>How a sealed deal runs</h2>
            </div>
            <p className="section-note">Four steps. Two public values. Zero plaintext numbers.</p>
          </div>
          <div className="steps">
            <div className="step">
              <div className="step-num">01</div>
              <h3>Fund and seal</h3>
              <p>
                The buyer shields cUSDC and calls <span className="inline-code">createRfq</span> with an encrypted
                budget and encrypted weights. The budget ciphertext is pulled into escrow. The KMS attests one bit,{' '}
                <em>funded</em>, and bidding opens only if it is true.
              </p>
            </div>
            <div className="step">
              <div className="step-num">02</div>
              <h3>Seal a bid</h3>
              <p>
                Sellers encrypt price and delivery days in the browser and call{' '}
                <span className="inline-code">submitBid</span>. The chain stores two ciphertext handles per bid. One
                bid per wallet, capped at six by the FHEVM HCU ceiling.
              </p>
            </div>
            <div className="step">
              <div className="step-num">03</div>
              <h3>Score under FHE</h3>
              <p>
                After the deadline anyone calls <span className="inline-code">close()</span>. FHEVM computes{' '}
                <span className="inline-code inline-code-wrap">wPrice × price + wSpeed × days</span> for every bid, gates out bids above
                the encrypted budget and picks the minimum with <span className="inline-code">FHE.select</span>.
              </p>
            </div>
            <div className="step">
              <div className="step-num">04</div>
              <h3>Reveal and settle</h3>
              <p>
                The KMS signs the winner index. <span className="inline-code">finalizeReveal</span> verifies the
                signature on-chain, pays the winner from escrow and refunds the buyer&apos;s encrypted change in the
                same transaction. Losing bids stay sealed forever.
              </p>
            </div>
          </div>
        </section>
      </Reveal>

      {/* ── creed ────────────────────────────────────────────────────── */}
      <Reveal>
        <section className="creed">
          <div className="creed-index">// The difference</div>
          <p className="creed-line">In a confidential swap, the trade prints.</p>
          <p className="creed-line creed-line-hot">
            In Sotto, <span>the deal never prints.</span>
          </p>
        </section>
      </Reveal>

      {/* ── guarantees ───────────────────────────────────────────────── */}
      <Reveal>
        <section className="grid guarantees">
          <Card className="g-card">
            <div className="g-label">01 / Proof of funds</div>
            <h3>Proof of funds, not proof of balance</h3>
            <p>
              The escrow holds the exact ciphertext the auction compares against. If the buyer was short, ERC-7984
              safe-math moves 0, the funding bit proves <em>unfunded</em>, and the RFQ never opens. No partial
              deposits. No balance revealed.
            </p>
          </Card>
          <Card className="g-card">
            <div className="g-label">02 / Blind operator</div>
            <h3>The operator is blind</h3>
            <p>
              The deployer can call <span className="inline-code">close()</span> and{' '}
              <span className="inline-code">finalizeReveal()</span> like anyone else, and can decrypt nothing. Budget,
              weights, losing bids and the winning amount are denied to the owner by the ACL, on-chain and at the
              relayer.
            </p>
          </Card>
          <Card className="g-card">
            <div className="g-label">03 / Public transcript</div>
            <h3>Two public values, nothing more</h3>
            <p>
              A funding bit before bidding. A winner index after reveal. Everything else stays a ciphertext handle.
              Six bids fit in one transaction under the FHEVM HCU ceiling, so a full auction still closes on-chain.
            </p>
          </Card>
        </section>
      </Reveal>

      {/* ── closing ──────────────────────────────────────────────────── */}
      <Reveal>
        <section className="closing">
          <div className="closing-seal" aria-hidden="true">
            <WaxSeal size={128} spin />
          </div>
          <div className="closing-copy">
            <div className="kicker">Live on BSC testnet</div>
            <h2 className="closing-title">Run a sealed deal.</h2>
            <p className="muted">Test USDC has an open faucet. Buyer and seller each take about a minute.</p>
          </div>
          <div className="row closing-actions">
            <Link className="btn btn-primary" href="/buyer">
              Post a funded RFQ <span className="btn-arrow" aria-hidden="true">→</span>
            </Link>
            <Link className="btn" href="/seller">
              Bid on one
            </Link>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
