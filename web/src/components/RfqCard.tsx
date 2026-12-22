'use client';

import Link from 'next/link';

import { fmtCountdown, fmtDate, shortAddr } from '@/lib/format';
import { FUNDING, type RfqView } from '@/lib/rfq';
import { useNow } from '@/lib/wallet';
import { PhasePill } from './PhasePill';
import { Sealed } from './ui';

export function RfqCard({ rfq, you }: { rfq: RfqView; you?: string }) {
  const now = useNow();
  const isOpen = rfq.funding === FUNDING.Funded && !rfq.closed && now < Number(rfq.deadline);
  const isEnded = rfq.funding === FUNDING.Funded && !rfq.closed && now >= Number(rfq.deadline);
  const hasWinner = Boolean(rfq.revealed && rfq.winner && rfq.winner !== '0x0000000000000000000000000000000000000000');

  return (
    <Link href={`/rfq/${rfq.id}`} className="lot">
      <div className="lot-top">
        <span className="lot-kicker">RFQ</span>
        <PhasePill rfq={rfq} />
      </div>

      <div className="lot-id">#{String(rfq.id).padStart(2, '0')}</div>
      <div className="lot-buyer">
        buyer <span className="mono">{shortAddr(rfq.buyer)}</span>
      </div>

      <div className="lot-rule" />

      <div className="lot-meta">
        <span>
          bids <b>{rfq.bidCount}</b>/6
        </span>
        <span>
          {isOpen ? (
            <>closes in {fmtCountdown(rfq.deadline, now)}</>
          ) : isEnded ? (
            <>deadline passed {fmtDate(rfq.deadline)}</>
          ) : (
            <>{fmtDate(rfq.deadline)}</>
          )}
        </span>
      </div>

      <div className="lot-foot">
        <Sealed handle={rfq.budgetHandle} label="budget" />
        {hasWinner ? (
          <span className="lot-winner">
            <span className="muted">winner</span> <span className="mono">{shortAddr(rfq.winner)}</span>
            {you && rfq.winner.toLowerCase() === you.toLowerCase() ? (
              <span className="pill tone-mint" style={{ marginLeft: 6 }}>
                you won
              </span>
            ) : null}
          </span>
        ) : rfq.revealed ? (
          <span className="lot-open">no winner, refunded</span>
        ) : (
          <span className="lot-open">
            open lot <span aria-hidden="true">→</span>
          </span>
        )}
      </div>
    </Link>
  );
}
