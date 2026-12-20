import Link from 'next/link';

import { LiveRfqs } from '@/components/LiveRfqs';
import { Card } from '@/components/ui';
import { EXPLORER, OWNER, SOTTO_ESCROW, SOTTO_RFQ } from '@/lib/chain';
import { shortAddr } from '@/lib/format';

function Y({ children = '✓' }: { children?: string }) {
  return <span className="yes">{children}</span>;
}

function N() {
  return <span className="no">✗</span>;
}

export default function HomePage() {
  return (
    <div className="stack" style={{ gap: 0 }}>
      {/* ── hero ─────────────────────────────────────────────────────── */}
      <section className="hero">
        <div className="eyebrow">BNB Privacy Hackathon · live on BSC testnet</div>
        <h1>
          Name your price.
          <br />
          Not your limit.
        </h1>
        <p className="lead">
          Sotto is sealed-bid procurement for B2B deals. A buyer posts an encrypted budget and encrypted scoring
          weights; sellers submit encrypted bids. FHEVM scores every bid on-chain, picks the winner and settles from
          escrow — without revealing a single losing bid, the budget, or the winning amount to the public.
        </p>
        <div className="hero-ctas">
          <Link className="btn btn-primary" href="/buyer">
            Post a funded RFQ →
          </Link>
          <Link className="btn" href="/seller">
            Bid as a seller
          </Link>
          <Link className="btn btn-ghost" href="/observer">
            Watch the public ledger
          </Link>
        </div>
        <div className="hero-note">
          <a href={`${EXPLORER}/address/${SOTTO_RFQ}`} target="_blank" rel="noreferrer">
            SottoRFQ <span className="mono">{shortAddr(SOTTO_RFQ)}</span> ↗
          </a>
          <span>·</span>
          <a href={`${EXPLORER}/address/${SOTTO_ESCROW}`} target="_blank" rel="noreferrer">
            SottoEscrow <span className="mono">{shortAddr(SOTTO_ESCROW)}</span> ↗
          </a>
          <span>·</span>
          <span>
            owner <span className="mono">{shortAddr(OWNER)}</span> — with zero access to funds or numbers
          </span>
        </div>
      </section>

      {/* ── three consoles ───────────────────────────────────────────── */}
      <section className="section-head" style={{ marginTop: 44 }}>
        <div>
          <h2>Three consoles, one protocol</h2>
          <div className="card-sub">
            No accounts, no database, no custodian. Every screen reads the chain node directly — there is no backend
            logic to trust.
          </div>
        </div>
      </section>
      <div className="grid">
        <Link className="card role-card" href="/buyer">
          <div className="role-icon">◇</div>
          <h3>Buyer</h3>
          <p style={{ marginTop: 8 }}>
            Mint and shield test USDC, approve the escrow, then post a job with an encrypted budget and encrypted
            weights. Prove you can pay with one KMS-attested bit — without revealing how much you hold.
          </p>
          <div className="role-arrow">Post a funded RFQ →</div>
        </Link>
        <Link className="card role-card" href="/seller">
          <div className="role-icon">◆</div>
          <h3>Seller</h3>
          <p style={{ marginTop: 8 }}>
            Browse funded RFQs and submit an encrypted price and delivery time. Your bid is sealed in your browser.
            Only you can read it — unless you win, in which case the buyer and you can decrypt the winning amount.
          </p>
          <div className="role-arrow">Seal a bid →</div>
        </Link>
        <Link className="card role-card" href="/observer">
          <div className="role-icon">◎</div>
          <h3>Observer</h3>
          <p style={{ marginTop: 8 }}>
            See exactly what the public sees: ciphertext handles, a funding bit and — after the reveal — a winner.
            Try to decrypt what you are not entitled to and watch the ACL refuse you.
          </p>
          <div className="role-arrow">Open the ledger →</div>
        </Link>
      </div>

      {/* ── live ─────────────────────────────────────────────────────── */}
      <section style={{ marginTop: 54 }}>
        <LiveRfqs />
      </section>

      {/* ── matrix ───────────────────────────────────────────────────── */}
      <section className="section-head" style={{ marginTop: 58 }}>
        <div>
          <h2>Who learns what</h2>
          <div className="card-sub">
            Enforced by the FHEVM ACL on every ciphertext handle. Not a policy — a permission check the relayer
            cannot skip.
          </div>
        </div>
      </section>
      <Card>
        <div style={{ overflowX: 'auto' }}>
          <table className="matrix">
            <thead>
              <tr>
                <th>Value</th>
                <th>Buyer</th>
                <th>Winning seller</th>
                <th>Losing seller</th>
                <th>Platform owner</th>
                <th>Public</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Budget (max you&apos;ll pay)</td>
                <td>
                  <Y>✓ private</Y>
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N /> ciphertext only
                </td>
              </tr>
              <tr>
                <td>Scoring weights</td>
                <td>
                  <Y>✓ private</Y>
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N /> ciphertext only
                </td>
              </tr>
              <tr>
                <td>Each seller&apos;s own bid</td>
                <td>
                  <N />
                </td>
                <td>
                  <Y>✓ own</Y>
                </td>
                <td>
                  <Y>✓ own</Y>
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N /> ciphertext only
                </td>
              </tr>
              <tr>
                <td>Losing bids</td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N /> sealed forever
                </td>
              </tr>
              <tr>
                <td>Winning amount</td>
                <td>
                  <Y>✓ after reveal</Y>
                </td>
                <td>
                  <Y>✓ after reveal</Y>
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
                <td>
                  <N />
                </td>
              </tr>
              <tr>
                <td>Proof of funds (one bit)</td>
                <td>
                  <Y>✓</Y>
                </td>
                <td>
                  <Y>✓</Y>
                </td>
                <td>
                  <Y>✓</Y>
                </td>
                <td>
                  <Y>✓</Y>
                </td>
                <td>
                  <Y>✓ public</Y>
                </td>
              </tr>
              <tr>
                <td>Winner</td>
                <td>
                  <Y>✓</Y>
                </td>
                <td>
                  <Y>✓</Y>
                </td>
                <td>
                  <Y>✓</Y>
                </td>
                <td>
                  <Y>✓</Y>
                </td>
                <td>
                  <Y>✓ public after reveal</Y>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="hint" style={{ marginTop: 12 }}>
          The escrow contract is allowed on the budget ciphertext (it holds it) and, at reveal, on the winning amount
          (it pays it out). It never decrypts anything. The platform owner can only call permissionless functions —
          like anyone else.
        </div>
      </Card>

      {/* ── how it works ─────────────────────────────────────────────── */}
      <section className="section-head" style={{ marginTop: 58 }}>
        <div>
          <h2>How a deal runs</h2>
          <div className="card-sub">Four steps. Two public bits. Zero plaintext numbers.</div>
        </div>
      </section>
      <div className="steps">
        <div className="step">
          <div className="step-num">1</div>
          <h3>Fund &amp; seal</h3>
          <p>
            The buyer shields cUSDC and posts <span className="mono">createRfq</span> with encrypted budget and
            weights. The budget ciphertext is pulled into escrow. The KMS attests one bit — <em>funded</em> — and
            bidding opens only if it is true.
          </p>
        </div>
        <div className="step">
          <div className="step-num">2</div>
          <h3>Bid sealed</h3>
          <p>
            Sellers encrypt price and delivery days in the browser and call <span className="mono">submitBid</span>.
            The chain stores two ciphertext handles per bid. One bid per wallet, capped at six — the FHEVM HCU
            ceiling.
          </p>
        </div>
        <div className="step">
          <div className="step-num">3</div>
          <h3>Score under FHE</h3>
          <p>
            After the deadline anyone calls <span className="mono">close()</span>. FHEVM computes{' '}
            <span className="mono">wPrice × price + wSpeed × days</span> for every bid, gates out bids above the
            encrypted budget and selects the minimum with <span className="mono">FHE.select</span>.
          </p>
        </div>
        <div className="step">
          <div className="step-num">4</div>
          <h3>Reveal &amp; settle</h3>
          <p>
            The KMS signs the winner index; <span className="mono">finalizeReveal</span> verifies it on-chain, pays
            the winner from escrow and refunds the buyer&apos;s encrypted change (<span className="mono">budget − price</span>)
            in the same transaction. Losing bids stay sealed forever.
          </p>
        </div>
      </div>

      {/* ── guarantees ───────────────────────────────────────────────── */}
      <section className="section-head" style={{ marginTop: 58 }}>
        <div>
          <h2>Three guarantees</h2>
        </div>
      </section>
      <div className="grid">
        <Card>
          <div className="role-icon">⌘</div>
          <h3>Proof of funds, not proof of balance</h3>
          <p className="muted" style={{ marginTop: 8, fontSize: 13.5 }}>
            The escrow holds the exact ciphertext the auction compares against. If the buyer was short, ERC-7984&apos;s
            safe-math moves 0, the funding bit proves <em>unfunded</em>, and the RFQ never opens. No partial deposits,
            no balance revealed.
          </p>
        </Card>
        <Card>
          <div className="role-icon">◈</div>
          <h3>The operator is blind</h3>
          <p className="muted" style={{ marginTop: 8, fontSize: 13.5 }}>
            The deployer can call <span className="mono">close()</span> and <span className="mono">finalizeReveal()</span>{' '}
            like anyone else — and can decrypt nothing. Budget, weights, losing bids and the winning amount are
            denied to the owner by the ACL, on-chain and at the relayer.
          </p>
        </Card>
        <Card>
          <div className="role-icon">◎</div>
          <h3>Two public bits, nothing more</h3>
          <p className="muted" style={{ marginTop: 8, fontSize: 13.5 }}>
            A funding bit before bidding, a winner index after reveal. Everything else remains a ciphertext handle.
            In a confidential swap the trade prints; in Sotto the deal never prints.
          </p>
        </Card>
      </div>

      {/* ── closing ──────────────────────────────────────────────────── */}
      <div className="closing">
        <div>
          <h2>Try it on BSC testnet</h2>
          <div className="muted" style={{ marginTop: 6 }}>
            Test USDC has an open faucet. Bring a wallet — buyer and seller each take about a minute.
          </div>
        </div>
        <div className="row">
          <Link className="btn btn-primary" href="/buyer">
            Post a funded RFQ
          </Link>
          <Link className="btn" href="/seller">
            Bid on one
          </Link>
        </div>
      </div>
    </div>
  );
}
