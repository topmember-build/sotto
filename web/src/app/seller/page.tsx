'use client';

import Link from 'next/link';

import { ConnectGate } from '@/components/ConnectGate';
import { RfqCard } from '@/components/RfqCard';
import { Note, Spinner } from '@/components/ui';
import { useRfqList } from '@/lib/hooks';
import { FUNDING } from '@/lib/rfq';
import { useNow, useWallet } from '@/lib/wallet';

export default function SellerPage() {
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="page-hero">
        <div className="eyebrow">Seller console</div>
        <h1 className="page-title">
          Bid sealed. <em>Get paid on-chain.</em>
        </h1>
        <p className="lead">
          Funded RFQs appear here the moment the KMS attests the buyer&apos;s budget. Open one, encrypt your price and
          delivery time in your browser, and submit. Nobody sees your numbers: not the buyer, not competing sellers,
          not the platform. If you win, escrow pays you in the same transaction that reveals the result.
        </p>
      </div>

      <ConnectGate what="bid on RFQs">
        <SellerConsole />
      </ConnectGate>
    </div>
  );
}

function SellerConsole() {
  const { account } = useWallet();
  const { data, loading, error } = useRfqList(8000);
  const now = useNow(2000);

  const funded = data.filter((r) => r.funding === FUNDING.Funded);
  const hasWinner = (r: (typeof data)[number]) =>
    Boolean(r.revealed && r.winner && r.winner !== '0x0000000000000000000000000000000000000000');
  const open = funded.filter((r) => !r.closed && now < Number(r.deadline));
  const closing = funded.filter((r) => !r.revealed && (r.closed || (now >= Number(r.deadline) && r.bidCount > 0)));
  const settled = data.filter((r) => r.revealed && hasWinner(r));
  const dead = data.filter(
    (r) =>
      r.funding === FUNDING.Unfunded ||
      (r.revealed && !hasWinner(r)) ||
      (r.funding === FUNDING.Funded && !r.closed && now >= Number(r.deadline) && r.bidCount === 0),
  );

  return (
    <div className="stack" style={{ gap: 20 }}>
      {error ? <Note tone="err">{error}</Note> : null}

      <div className="section-head" style={{ marginTop: 6 }}>
        <div>
          <div className="kicker">01 / Live lots</div>
          <h2>Open for sealed bids</h2>
          <p className="section-note">
            Funded, before the deadline. Open one to read the terms and submit your bid.
          </p>
        </div>
        <span className="pill tone-green">{open.length} open</span>
      </div>

      {loading && !data.length ? (
        <div className="empty row" style={{ justifyContent: 'center' }}>
          <Spinner /> Reading RFQs from BSC testnet…
        </div>
      ) : open.length === 0 ? (
        <div className="empty">
          No RFQ is open for bids right now. A buyer can post one in about a minute from the{' '}
          <Link href="/buyer" className="link-seal">
            buyer console
          </Link>
          .
        </div>
      ) : (
        <div className="grid">
          {open.map((r) => (
            <div key={r.id} className="stack-sm">
              <RfqCard rfq={r} you={account} />
              <Link className="btn btn-primary btn-sm" href={`/rfq/${r.id}`} style={{ alignSelf: 'flex-start' }}>
                Open &amp; bid <span className="btn-arrow" aria-hidden="true">→</span>
              </Link>
            </div>
          ))}
        </div>
      )}

      {closing.length > 0 ? (
        <>
          <div className="section-head">
            <div>
              <div className="kicker">02 / On the clock</div>
              <h2>Deadline reached: close and reveal</h2>
              <p className="section-note">
                Anyone can push these forward. <span className="mono">close()</span> scores under FHE, then{' '}
                <span className="mono">finalizeReveal()</span> names the winner and settles escrow.
              </p>
            </div>
          </div>
          <div className="grid">
            {closing.map((r) => (
              <div key={r.id} className="stack-sm">
                <RfqCard rfq={r} you={account} />
                <Link className="btn btn-sm" href={`/rfq/${r.id}`} style={{ alignSelf: 'flex-start' }}>
                  {r.closed ? 'Reveal winner →' : 'Close & score →'}
                </Link>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {settled.length > 0 ? (
        <>
          <div className="section-head">
            <div>
              <div className="kicker">03 / Closed lots</div>
              <h2>Settled</h2>
              <p className="section-note">
                Winner paid from escrow, every losing bid still sealed. Open one to see who won and what your wallet is
                allowed to decrypt.
              </p>
            </div>
          </div>
          <div className="grid">
            {settled.map((r) => (
              <RfqCard key={r.id} rfq={r} you={account} />
            ))}
          </div>
        </>
      ) : null}

      {dead.length > 0 ? (
        <>
          <div className="section-head">
            <div>
              <div className="kicker">04 / No sale</div>
              <h2>Closed without a sale</h2>
              <p className="section-note">
                Unfunded RFQs never opened. Empty and no-winner RFQs refund the buyer in full.
              </p>
            </div>
          </div>
          <div className="grid">
            {dead.map((r) => (
              <RfqCard key={r.id} rfq={r} you={account} />
            ))}
          </div>
        </>
      ) : null}

      <Note tone="info">
        <strong>How bidding works:</strong> price is in whole cUSDC (e.g. 40,000) and delivery in whole days. Your
        score is <span className="mono">wPrice × price + wSpeed × days</span>, computed under FHE against the
        buyer&apos;s encrypted weights. A bid above the buyer&apos;s budget is gated out without revealing which limit
        you crossed. You can&apos;t edit or withdraw a bid, and only one bid per wallet is accepted.
      </Note>
    </div>
  );
}
